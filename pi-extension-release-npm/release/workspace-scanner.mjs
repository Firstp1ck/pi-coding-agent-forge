import fs from 'node:fs';
import path from 'node:path';
import { isMainThread, parentPort } from 'node:worker_threads';

const KIND_DIR = 1;
const KIND_FILE = 2;
const KIND_LINK = 3;
const KIND_OTHER = 4;

export const ENTRY_KIND = {
  directory: KIND_DIR,
  file: KIND_FILE,
  link: KIND_LINK,
  other: KIND_OTHER,
};

function statKind(info) {
  if (info.isDirectory()) return KIND_DIR;
  if (info.isFile()) return KIND_FILE;
  if (info.isSymbolicLink()) return KIND_LINK;
  return KIND_OTHER;
}

function statRecord(info) {
  return {
    kind: statKind(info),
    ino: info.ino,
    size: info.size,
    mode: Number(info.mode & 0o7777n),
    ctimeNs: info.ctimeNs,
    mtimeNs: info.mtimeNs,
  };
}

function sameStat(a, b) {
  return a.kind === b.kind && a.ino === b.ino && a.size === b.size &&
    a.mode === b.mode && a.ctimeNs === b.ctimeNs && a.mtimeNs === b.mtimeNs;
}

/**
 * In-memory shard holding baseline lstat records for a subset of top-level entries
 * under one or more named roots (`treeId`). Can run either directly in-process or
 * inside a dedicated worker thread to keep large-tree verification off the event loop.
 */
export class BaselineShard {
  #trees = new Map();

  capture(treeId, root, topNames) {
    const entries = new Map();
    const reopened = [];
    let subSecond = false;

    const walk = (absPath, relPath) => {
      let info;
      try { info = fs.lstatSync(absPath, { bigint: true }); }
      catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
      }
      const record = statRecord(info);
      if (!subSecond && (record.ctimeNs % 1_000_000_000n) !== 0n) subSecond = true;
      entries.set(relPath, record);
      if (record.kind === KIND_DIR) {
        let children;
        try { children = fs.readdirSync(absPath); }
        catch (error) {
          if (error.code === 'EACCES' || error.code === 'EPERM') {
            fs.chmodSync(absPath, record.mode | 0o700);
            reopened.push([relPath, record.mode]);
            children = fs.readdirSync(absPath);
          } else throw error;
        }
        for (const name of children) {
          walk(path.join(absPath, name), relPath ? `${relPath}/${name}` : name);
        }
      }
    };

    try {
      for (const name of topNames) {
        walk(path.join(root, name), name);
      }
    } finally {
      for (let i = reopened.length - 1; i >= 0; i--) {
        const [relPath, mode] = reopened[i];
        const absPath = path.join(root, relPath);
        try {
          fs.chmodSync(absPath, mode);
          const refreshed = fs.lstatSync(absPath, { bigint: true });
          entries.set(relPath, statRecord(refreshed));
        } catch { /* Caller will detect mismatch on next scan if mode restore failed. */ }
      }
    }

    this.#trees.set(treeId, { topNames: [...topNames], entries });
    return { count: entries.size, subSecond };
  }

  diff(treeId, root) {
    const tree = this.#trees.get(treeId);
    if (!tree) return { extra: [], changed: [], missing: [], reopened: [] };
    const { topNames, entries } = tree;
    const seen = new Set();
    const extra = [];
    const changed = [];
    const reopened = [];

    const walk = (absPath, relPath) => {
      let info;
      try { info = fs.lstatSync(absPath, { bigint: true }); }
      catch (error) {
        if (error.code === 'ENOENT') return;
        throw error;
      }
      const current = statRecord(info);
      const base = entries.get(relPath);
      if (!base) {
        extra.push(relPath);
        // Deleting an extra directory removes its entire subtree; no need to descend.
        return;
      }
      seen.add(relPath);
      if (!sameStat(base, current)) {
        changed.push({ rel: relPath, baseKind: base.kind, curKind: current.kind, baseMode: base.mode, curMode: current.mode });
        // If kind changed away from directory, caller replaces the whole entry.
        if (base.kind !== KIND_DIR || current.kind !== KIND_DIR) return;
      }
      if (current.kind === KIND_DIR) {
        let children;
        try { children = fs.readdirSync(absPath); }
        catch (error) {
          if (error.code === 'EACCES' || error.code === 'EPERM') {
            fs.chmodSync(absPath, current.mode | 0o700);
            reopened.push({ rel: relPath, mode: base.mode });
            children = fs.readdirSync(absPath);
          } else throw error;
        }
        for (const name of children) {
          walk(path.join(absPath, name), relPath ? `${relPath}/${name}` : name);
        }
      }
    };

    for (const name of topNames) {
      walk(path.join(root, name), name);
    }

    const missing = [];
    for (const [relPath, base] of entries) {
      if (!seen.has(relPath)) missing.push({ rel: relPath, kind: base.kind, mode: base.mode });
    }
    return { extra, changed, missing, reopened };
  }

  update(treeId, root, relPaths) {
    const tree = this.#trees.get(treeId);
    if (!tree) return;
    for (const relPath of relPaths) {
      const absPath = path.join(root, relPath);
      try {
        const info = fs.lstatSync(absPath, { bigint: true });
        tree.entries.set(relPath, statRecord(info));
      } catch (error) {
        if (error.code === 'ENOENT') tree.entries.delete(relPath);
        else throw error;
      }
    }
  }

  drop(treeId) {
    this.#trees.delete(treeId);
  }
}

if (!isMainThread && parentPort) {
  const shard = new BaselineShard();
  parentPort.on('message', message => {
    const { id, op } = message;
    try {
      let result;
      if (op === 'capture') result = shard.capture(message.treeId, message.root, message.topNames);
      else if (op === 'diff') result = shard.diff(message.treeId, message.root);
      else if (op === 'update') { shard.update(message.treeId, message.root, message.relPaths); result = true; }
      else if (op === 'drop') { shard.drop(message.treeId); result = true; }
      else throw new Error(`Unknown scanner op: ${op}`);
      parentPort.postMessage({ id, ok: true, result });
    } catch (error) {
      parentPort.postMessage({ id, ok: false, error: error?.message ?? String(error), code: error?.code });
    }
  });
}
