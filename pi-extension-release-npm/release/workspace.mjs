import { chmod, copyFile, cp, lstat, mkdir, readFile, readdir, readlink, realpath, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { constants } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { BaselineShard, ENTRY_KIND } from './workspace-scanner.mjs';

const SCANNER_WORKER_URL = new URL('./workspace-scanner.mjs', import.meta.url);
const WORKER_THRESHOLD = 4000;
const WORKER_COUNT = 4;

/** Remove only owned scratch entries; retry restrictive directory modes without following links. */
export async function removeOwnedTree(root) {
  try { await rm(root, { recursive: true, force: true }); return; }
  catch (error) { if (!['EACCES', 'EPERM', 'ENOTEMPTY'].includes(error.code)) throw error; }
  async function reopen(directory) {
    let info;
    try { info = await lstat(directory); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    if (!info.isDirectory()) return;
    try { await chmod(directory, info.mode | 0o700); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const entry of entries) {
      if (entry.isDirectory()) await reopen(path.join(directory, entry.name));
    }
  }
  await reopen(root);
  await rm(root, { recursive: true, force: true });
}

async function optionalRead(file) {
  try { return await readFile(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function optionalLstat(file) {
  try { return await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

// A copied linked-worktree .git file would still direct hooks into live Git
// metadata. Materialize its common repository and private index/HEAD instead.
export async function isolateGit(source, destination, filter) {
  const sourceGit = path.join(source, '.git');
  let info;
  try { info = await lstat(sourceGit); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const destinationGit = path.join(destination, '.git');
  if (info.isFile()) {
    const match = /^gitdir:\s*(.+)\s*$/.exec(await readFile(sourceGit, 'utf8'));
    if (!match) throw new Error('Cannot isolate unrecognized Git metadata pointer');
    const privateGit = path.resolve(source, match[1].trim());
    const commonPointer = await optionalRead(path.join(privateGit, 'commondir'));
    const commonGit = commonPointer ? path.resolve(privateGit, commonPointer.trim()) : privateGit;
    await rm(destinationGit, { recursive: true, force: true });
    await cp(commonGit, destinationGit, {
      recursive: true, dereference: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE,
      filter: file => filter(file) && file !== path.join(commonGit, 'worktrees'),
    });
    if (commonGit !== privateGit) {
      for (const file of ['HEAD', 'index', 'config.worktree']) {
        if (await optionalRead(path.join(privateGit, file)) !== null) await cp(path.join(privateGit, file), path.join(destinationGit, file), { mode: constants.COPYFILE_FICLONE });
      }
    }
    for (const file of ['gitdir', 'commondir']) await rm(path.join(destinationGit, file), { force: true });
  }
  for (const filename of ['config', 'config.worktree']) {
    const config = await optionalRead(path.join(destinationGit, filename));
    if (config === null) continue;
    await writeFile(path.join(destinationGit, filename), `${config}\n[core]\n\tbare = false\n\tworktree = ${JSON.stringify(destination)}\n`);
  }
}

const contains = (root, file) => {
  const relative = path.relative(root, file);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
};

function currentUmask() {
  return process.platform === 'win32' ? 0 : process.umask();
}

async function copyEntries(source, destination, filter) {
  const queue = [[source, destination]], active = new Set(), links = [], directories = [];
  let next = 0;
  const umask = currentUmask();
  const defaultDirMode = 0o777 & ~umask;
  let entryCount = 0;
  async function copy(original, copied) {
    if (!await filter(original, copied)) return;
    const info = await lstat(original);
    entryCount++;
    if (info.isDirectory()) {
      await mkdir(copied, { recursive: true });
      const mode = info.mode & 0o7777;
      if (process.platform === 'win32' || (mode & 0o7000) || mode !== defaultDirMode) {
        directories.push([copied, mode]);
      }
      for (const entry of await readdir(original, { withFileTypes: true })) {
        queue.push([path.join(original, entry.name), path.join(copied, entry.name)]);
      }
    } else if (info.isFile()) {
      if (original === source) await mkdir(path.dirname(copied), { recursive: true });
      await copyFile(original, copied, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
      const mode = info.mode & 0o7777;
      if (process.platform === 'win32' || (mode & 0o7000) || (mode & umask)) {
        await chmod(copied, mode);
      }
      await utimes(copied, info.atime, info.mtime);
    } else if (info.isSymbolicLink()) {
      const raw = await readlink(original);
      await symlink(raw, copied, process.platform === 'win32' ? 'junction' : undefined);
      links.push([original, copied, raw]);
    } else {
      await cp(original, copied, { verbatimSymlinks: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
    }
  }
  try {
    while (next < queue.length || active.size) {
      while (next < queue.length && active.size < 16) {
        const entry = queue[next]; queue[next++] = undefined;
        const task = copy(...entry).finally(() => active.delete(task));
        active.add(task);
      }
      if (active.size) await Promise.race(active);
    }
  } catch (error) {
    // Cleanup must not race with copies that were already in flight.
    await Promise.allSettled(active);
    throw error;
  }
  return { links, directories, entryCount };
}

// Keep symlinks as symlinks so npm's packlist sees the original file types.
// External targets live in a separate temporary snapshot, away from package files.
export async function snapshot(source, destination, { filter, externalRoot }, mappings = new Map(), meta = null) {
  mappings.set(source, destination);
  const { links, directories, entryCount } = await copyEntries(source, destination, filter);
  if (meta) meta.entryCount = (meta.entryCount ?? 0) + entryCount;
  for (const [original, copied, raw] of links) {
    const target = path.resolve(path.dirname(original), raw);
    const mapping = [...mappings].find(([root]) => contains(root, target));
    let replacement;
    if (mapping) replacement = path.join(mapping[1], path.relative(mapping[0], target));
    else {
      await mkdir(externalRoot, { recursive: true });
      replacement = path.join(externalRoot, String(mappings.size));
      let canonical;
      try { canonical = await realpath(target); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (canonical) {
        const known = [...mappings].find(([root]) => contains(root, canonical));
        if (known) replacement = path.join(known[1], path.relative(known[0], canonical));
        else await snapshot(canonical, replacement, { filter, externalRoot }, mappings, meta);
      }
    }
    await rm(copied);
    await symlink(replacement, copied, process.platform === 'win32' ? 'junction' : undefined);
    if (meta) meta.links.push({ copied, replacement });
  }
  for (const [directory, mode] of directories.reverse()) await chmod(directory, mode);
}

class ScannerPool {
  #workers = [];
  #nextId = 1;
  #pending = new Map();

  #ensureWorkers() {
    if (this.#workers.length) return;
    const scriptPath = fileURLToPath(SCANNER_WORKER_URL);
    for (let i = 0; i < WORKER_COUNT; i++) {
      const worker = new Worker(scriptPath);
      worker.unref();
      worker.on('message', message => {
        const waiter = this.#pending.get(message.id);
        if (!waiter) return;
        this.#pending.delete(message.id);
        if (message.ok) waiter.resolve(message.result);
        else {
          const error = new Error(message.error);
          if (message.code) error.code = message.code;
          waiter.reject(error);
        }
      });
      worker.on('error', error => {
        for (const [id, waiter] of this.#pending) {
          if (waiter.worker === worker) {
            this.#pending.delete(id);
            waiter.reject(error);
          }
        }
      });
      this.#workers.push(worker);
    }
  }

  #call(workerIndex, payload) {
    this.#ensureWorkers();
    const worker = this.#workers[workerIndex];
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { worker, resolve, reject });
      worker.postMessage({ id, ...payload });
    });
  }

  get size() { return WORKER_COUNT; }

  capture(workerIndex, treeId, root, topNames) {
    return this.#call(workerIndex, { op: 'capture', treeId, root, topNames });
  }

  diff(workerIndex, treeId, root) {
    return this.#call(workerIndex, { op: 'diff', treeId, root });
  }

  update(workerIndex, treeId, root, relPaths) {
    return this.#call(workerIndex, { op: 'update', treeId, root, relPaths });
  }

  drop(treeId) {
    if (!this.#workers.length) return Promise.resolve();
    return Promise.all(this.#workers.map((_, i) => this.#call(i, { op: 'drop', treeId }).catch(() => {})));
  }

  async close() {
    const workers = this.#workers.splice(0);
    for (const waiter of this.#pending.values()) waiter.reject(new Error('Scanner pool closed'));
    this.#pending.clear();
    await Promise.allSettled(workers.map(worker => worker.terminate()));
  }
}

function relToOs(rel) {
  return path.sep === '/' ? rel : rel.split('/').join(path.sep);
}

function osToRel(rel) {
  return path.sep === '/' ? rel : rel.split(path.sep).join('/');
}

function topNameOf(rel) {
  const slash = rel.indexOf('/');
  return slash < 0 ? rel : rel.slice(0, slash);
}

function addParent(set, rel) {
  const slash = rel.lastIndexOf('/');
  if (slash > 0) set.add(rel.slice(0, slash));
}

async function copyRestoredFile(sourceFile, targetFile, umask) {
  const info = await lstat(sourceFile);
  await copyFile(sourceFile, targetFile, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL);
  const mode = info.mode & 0o7777;
  if ((mode & 0o7000) || (mode & umask)) await chmod(targetFile, mode);
  await utimes(targetFile, info.atime, info.mtime);
}

/**
 * Reuses one isolated working copy per context across serialized full-context jobs.
 * Between jobs, it verifies every entry's (kind, ino, size, mode, ctimeNs, mtimeNs)
 * against the clean post-snapshot baseline, restores only mutated/deleted/added
 * entries from the immutable context snapshot, relocates symlinks, and updates Git config.
 */
export class WorkspaceRecycler {
  #scratchRoot;
  #workerThreshold;
  #parked = new Map();
  #pool = new ScannerPool();
  #localShard = new BaselineShard();
  #nextTreeId = 1;
  #nextParkId = 1;

  constructor(scratchRoot, { workerThreshold = WORKER_THRESHOLD } = {}) {
    this.#scratchRoot = scratchRoot;
    this.#workerThreshold = workerThreshold;
  }

  async #captureTree(treeId, root, useWorkers) {
    const topNames = (await readdir(root)).sort();
    const rootInfo = await lstat(root);
    const rootMode = rootInfo.mode & 0o7777;
    if (!useWorkers || topNames.length < 2) {
      const result = this.#localShard.capture(treeId, root, topNames);
      const ownerOf = new Map(topNames.map(name => [name, -1]));
      return { treeId, topNames: new Set(topNames), ownerOf, useWorkers: false, rootMode, ...result };
    }
    const buckets = Array.from({ length: this.#pool.size }, () => []);
    const ownerOf = new Map();
    topNames.forEach((name, index) => {
      const workerIndex = index % this.#pool.size;
      buckets[workerIndex].push(name);
      ownerOf.set(name, workerIndex);
    });
    const results = await Promise.all(buckets.map((names, workerIndex) =>
      names.length ? this.#pool.capture(workerIndex, treeId, root, names) : Promise.resolve({ count: 0, subSecond: false })));
    return {
      treeId,
      topNames: new Set(topNames),
      ownerOf,
      useWorkers: true,
      rootMode,
      count: results.reduce((sum, item) => sum + item.count, 0),
      subSecond: results.some(item => item.subSecond),
    };
  }

  async #diffTree(tree, root) {
    const currentTop = await readdir(root);
    const extraTop = currentTop.filter(name => !tree.topNames.has(name));
    if (!tree.useWorkers) {
      const diff = this.#localShard.diff(tree.treeId, root);
      diff.extra.push(...extraTop);
      return diff;
    }
    const parts = await Promise.all(
      Array.from({ length: this.#pool.size }, (_, workerIndex) => this.#pool.diff(workerIndex, tree.treeId, root)),
    );
    const extra = [...extraTop], changed = [], missing = [], reopened = [];
    for (const part of parts) {
      extra.push(...part.extra);
      changed.push(...part.changed);
      missing.push(...part.missing);
      reopened.push(...part.reopened);
    }
    return { extra, changed, missing, reopened };
  }

  async #updateTree(tree, root, relPaths) {
    if (!relPaths.size) return;
    if (!tree.useWorkers) {
      this.#localShard.update(tree.treeId, root, [...relPaths]);
      return;
    }
    const buckets = Array.from({ length: this.#pool.size }, () => []);
    for (const rel of relPaths) {
      const workerIndex = tree.ownerOf.get(topNameOf(rel));
      if (workerIndex !== undefined && workerIndex >= 0) buckets[workerIndex].push(rel);
    }
    await Promise.all(buckets.map((list, workerIndex) =>
      list.length ? this.#pool.update(workerIndex, tree.treeId, root, list) : Promise.resolve()));
  }

  async #dropTree(tree) {
    if (!tree) return;
    if (tree.useWorkers) await this.#pool.drop(tree.treeId);
    else this.#localShard.drop(tree.treeId);
  }

  #linkTarget(spec, wsDir, extDir) {
    if (spec.targetTree === 'ws') return spec.targetRel ? path.join(wsDir, relToOs(spec.targetRel)) : wsDir;
    if (spec.targetTree === 'ext') return spec.targetRel ? path.join(extDir, relToOs(spec.targetRel)) : extDir;
    return spec.targetLiteral;
  }

  async #resetOneTree({ tree, rootDir, sourceForRel, linkMap, treeKey, wsDir, extDir, signal }) {
    const rootInfo = await lstat(rootDir);
    const rootReopened = (rootInfo.mode & 0o700) !== 0o700;
    if (rootReopened) await chmod(rootDir, rootInfo.mode | 0o700);
    const diff = await this.#diffTree(tree, rootDir);
    signal?.throwIfAborted();
    const umask = currentUmask();
    const reopened = new Map(diff.reopened.map(item => [item.rel, item.mode]));
    const updated = new Set();

    const reopenAncestors = async rel => {
      const segments = rel.split('/');
      let prefix = '';
      for (let i = 0; i < segments.length - 1; i++) {
        prefix = prefix ? `${prefix}/${segments[i]}` : segments[i];
        if (reopened.has(prefix)) continue;
        const abs = path.join(rootDir, relToOs(prefix));
        const info = await optionalLstat(abs);
        if (info?.isDirectory() && (info.mode & 0o700) !== 0o700) {
          const sourceAbs = sourceForRel(prefix);
          const sourceInfo = sourceAbs ? await optionalLstat(sourceAbs) : null;
          reopened.set(prefix, (sourceInfo ?? info).mode & 0o7777);
          await chmod(abs, info.mode | 0o700);
        }
      }
    };

    // 1. Remove extra entries created by the previous job.
    for (const rel of diff.extra) {
      signal?.throwIfAborted();
      await reopenAncestors(rel);
      await removeOwnedTree(path.join(rootDir, relToOs(rel)));
      addParent(updated, rel);
    }

    // 2. Restore changed entries.
    const dirModeRestores = new Map();
    for (const item of diff.changed) {
      signal?.throwIfAborted();
      const abs = path.join(rootDir, relToOs(item.rel));
      if (item.baseKind === ENTRY_KIND.directory && item.curKind === ENTRY_KIND.directory) {
        if (item.curMode !== item.baseMode) dirModeRestores.set(item.rel, item.baseMode);
        updated.add(item.rel);
        continue;
      }
      await reopenAncestors(item.rel);
      await removeOwnedTree(abs);
      if (item.baseKind === ENTRY_KIND.directory) {
        await mkdir(abs, { mode: 0o700 });
        dirModeRestores.set(item.rel, item.baseMode);
      } else if (item.baseKind === ENTRY_KIND.file) {
        await copyRestoredFile(sourceForRel(item.rel), abs, umask);
      } else if (item.baseKind === ENTRY_KIND.link) {
        const spec = linkMap.get(`${treeKey}\0${item.rel}`);
        const target = spec ? this.#linkTarget(spec, wsDir, extDir) : await readlink(sourceForRel(item.rel));
        await symlink(target, abs);
      } else {
        await cp(sourceForRel(item.rel), abs, { verbatimSymlinks: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
      }
      updated.add(item.rel);
      addParent(updated, item.rel);
    }

    // 3. Restore missing entries (directories top-down first, then files/links).
    diff.missing.sort((a, b) => a.rel.split('/').length - b.rel.split('/').length);
    for (const item of diff.missing) {
      signal?.throwIfAborted();
      const abs = path.join(rootDir, relToOs(item.rel));
      await reopenAncestors(item.rel);
      if (item.kind === ENTRY_KIND.directory) {
        await mkdir(abs, { recursive: true, mode: 0o700 });
        dirModeRestores.set(item.rel, item.mode);
      } else if (item.kind === ENTRY_KIND.file) {
        await copyRestoredFile(sourceForRel(item.rel), abs, umask);
      } else if (item.kind === ENTRY_KIND.link) {
        const spec = linkMap.get(`${treeKey}\0${item.rel}`);
        const target = spec ? this.#linkTarget(spec, wsDir, extDir) : await readlink(sourceForRel(item.rel));
        await symlink(target, abs);
      } else {
        await cp(sourceForRel(item.rel), abs, { verbatimSymlinks: true, preserveTimestamps: true, mode: constants.COPYFILE_FICLONE });
      }
      updated.add(item.rel);
      addParent(updated, item.rel);
    }

    // 4. Restore directory modes bottom-up (both reopened and changed/missing dirs).
    for (const [rel, mode] of reopened) {
      if (!dirModeRestores.has(rel)) dirModeRestores.set(rel, mode);
    }
    const sortedDirs = [...dirModeRestores.entries()].sort((a, b) => b[0].split('/').length - a[0].split('/').length);
    for (const [rel, mode] of sortedDirs) {
      await chmod(path.join(rootDir, relToOs(rel)), mode);
      updated.add(rel);
    }
    if (rootReopened || (rootInfo.mode & 0o7777) !== tree.rootMode) {
      await chmod(rootDir, tree.rootMode);
    }
    return updated;
  }

  async acquire({ context, captured, destination, externalRoot, filter, signal }) {
    signal?.throwIfAborted();
    const parked = this.#parked.get(context);
    if (parked) {
      this.#parked.delete(context);
      // Fail fast if shared scratch/context vanished externally (fatal orchestration error).
      await lstat(captured);
      try {
        await rename(parked.parkedWs, destination);
        if (parked.hasExternal) await rename(parked.parkedExt, externalRoot);
        const wsUpdated = await this.#resetOneTree({
          tree: parked.wsTree,
          rootDir: destination,
          sourceForRel: rel => path.join(captured, relToOs(rel)),
          linkMap: parked.linkMap,
          treeKey: 'ws',
          wsDir: destination,
          extDir: externalRoot,
          signal,
        });
        let extUpdated = new Set();
        if (parked.hasExternal && parked.extTree) {
          extUpdated = await this.#resetOneTree({
            tree: parked.extTree,
            rootDir: externalRoot,
            sourceForRel: rel => {
              const slash = rel.indexOf('/');
              const top = slash < 0 ? rel : rel.slice(0, slash);
              const rest = slash < 0 ? '' : rel.slice(slash + 1);
              const base = parked.externalSources.get(top);
              if (!base) return null;
              return rest ? path.join(base, relToOs(rest)) : base;
            },
            linkMap: parked.linkMap,
            treeKey: 'ext',
            wsDir: destination,
            extDir: externalRoot,
            signal,
          });
        }
        // Relocate internal/external symlinks to the new destination/externalRoot paths.
        for (const spec of parked.links) {
          if (spec.targetTree !== 'ws' && spec.targetTree !== 'ext') continue;
          const abs = path.join(spec.tree === 'ws' ? destination : externalRoot, relToOs(spec.rel));
          const expected = this.#linkTarget(spec, destination, externalRoot);
          const current = await readlink(abs).catch(() => null);
          if (current !== expected) {
            await rm(abs, { force: true });
            await symlink(expected, abs);
            if (spec.tree === 'ws') { wsUpdated.add(spec.rel); addParent(wsUpdated, spec.rel); }
            else { extUpdated.add(spec.rel); addParent(extUpdated, spec.rel); }
          }
        }
        // Refresh isolated Git worktree config to point at the new workspace path.
        for (const filename of ['config', 'config.worktree']) {
          const sourceConfig = parked.gitConfigs.get(filename);
          if (sourceConfig === undefined) continue;
          const rel = `.git/${filename}`;
          await writeFile(path.join(destination, '.git', filename), `${sourceConfig}\n[core]\n\tbare = false\n\tworktree = ${JSON.stringify(destination)}\n`);
          wsUpdated.add(rel);
          addParent(wsUpdated, rel);
        }
        await this.#updateTree(parked.wsTree, destination, wsUpdated);
        if (parked.extTree) await this.#updateTree(parked.extTree, externalRoot, extUpdated);
        parked.destination = destination;
        parked.externalRoot = externalRoot;
        parked.parkedWs = null;
        parked.parkedExt = null;
        return parked;
      } catch (error) {
        await this.#dropTree(parked.wsTree);
        await this.#dropTree(parked.extTree);
        await removeOwnedTree(destination).catch(() => {});
        await removeOwnedTree(externalRoot).catch(() => {});
        if (parked.parkedWs) await removeOwnedTree(parked.parkedWs).catch(() => {});
        if (parked.parkedExt) await removeOwnedTree(parked.parkedExt).catch(() => {});
        if (signal?.aborted) throw error;
        // Confirm captured context still exists before falling back to a fresh snapshot.
        await lstat(captured);
      }
    }

    // Fresh snapshot from immutable captured context.
    const mappings = new Map();
    const meta = { links: [], entryCount: 0 };
    await snapshot(captured, destination, { filter, externalRoot }, mappings, meta);
    await isolateGit(captured, destination, filter);
    const hasExternal = Boolean(await optionalLstat(externalRoot));
    const recyclable = process.platform !== 'win32';
    const state = {
      context,
      captured,
      destination,
      externalRoot,
      hasExternal,
      recyclable: false,
      wsTree: null,
      extTree: null,
      links: [],
      linkMap: new Map(),
      externalSources: new Map(),
      gitConfigs: new Map(),
      parkedWs: null,
      parkedExt: null,
    };
    if (!recyclable) return state;

    for (const [srcRoot, dstRoot] of mappings) {
      if (dstRoot !== destination && contains(externalRoot, dstRoot)) {
        const top = osToRel(path.relative(externalRoot, dstRoot));
        if (top && !top.includes('/')) state.externalSources.set(top, srcRoot);
      }
    }
    for (const { copied, replacement } of meta.links) {
      const tree = contains(destination, copied) ? 'ws' : contains(externalRoot, copied) ? 'ext' : null;
      if (!tree) continue;
      const rel = osToRel(path.relative(tree === 'ws' ? destination : externalRoot, copied));
      let spec;
      if (contains(destination, replacement)) {
        spec = { tree, rel, targetTree: 'ws', targetRel: osToRel(path.relative(destination, replacement)) };
      } else if (contains(externalRoot, replacement)) {
        spec = { tree, rel, targetTree: 'ext', targetRel: osToRel(path.relative(externalRoot, replacement)) };
      } else {
        spec = { tree, rel, targetTree: null, targetLiteral: replacement };
      }
      state.links.push(spec);
      state.linkMap.set(`${tree}\0${rel}`, spec);
    }
    for (const filename of ['config', 'config.worktree']) {
      const text = await optionalRead(path.join(captured, '.git', filename));
      if (text !== null) state.gitConfigs.set(filename, text);
    }

    const useWorkers = meta.entryCount >= this.#workerThreshold;
    const wsTreeId = `ws-${this.#nextTreeId++}`;
    state.wsTree = await this.#captureTree(wsTreeId, destination, useWorkers);
    if (hasExternal) {
      const extTreeId = `ext-${this.#nextTreeId++}`;
      state.extTree = await this.#captureTree(extTreeId, externalRoot, useWorkers);
    }
    // Only enable recycling when the filesystem provides sub-second ctimeNs precision.
    state.recyclable = state.wsTree.subSecond || Boolean(state.extTree?.subSecond);
    if (!state.recyclable) {
      await this.#dropTree(state.wsTree);
      await this.#dropTree(state.extTree);
      state.wsTree = null;
      state.extTree = null;
    }
    return state;
  }

  async release(state, { keep = false } = {}) {
    if (!state) return;
    if (keep && state.recyclable && !this.#parked.has(state.context)) {
      if (await optionalLstat(state.destination)) {
        const parkId = this.#nextParkId++;
        const parkedWs = path.join(this.#scratchRoot, `reusable-ws-${parkId}`);
        const parkedExt = path.join(this.#scratchRoot, `reusable-ext-${parkId}`);
        try {
          await rename(state.destination, parkedWs);
          if (state.hasExternal && await optionalLstat(state.externalRoot)) {
            await rename(state.externalRoot, parkedExt);
            state.parkedExt = parkedExt;
          } else {
            state.hasExternal = false;
            state.parkedExt = null;
          }
          state.parkedWs = parkedWs;
          this.#parked.set(state.context, state);
          return;
        } catch {
          await removeOwnedTree(parkedWs).catch(() => {});
          await removeOwnedTree(parkedExt).catch(() => {});
        }
      }
    }
    await this.#dropTree(state.wsTree);
    await this.#dropTree(state.extTree);
    await removeOwnedTree(state.destination);
    if (state.hasExternal) await removeOwnedTree(state.externalRoot);
  }

  async discardAll() {
    const entries = [...this.#parked.values()];
    this.#parked.clear();
    // Delete sequentially to avoid btrfs metadata tree lock contention.
    for (const state of entries) {
      await this.#dropTree(state.wsTree);
      await this.#dropTree(state.extTree);
      if (state.parkedWs) await removeOwnedTree(state.parkedWs);
      if (state.parkedExt) await removeOwnedTree(state.parkedExt);
    }
  }

  async close() {
    try { await this.discardAll(); }
    finally { await this.#pool.close(); }
  }
}
