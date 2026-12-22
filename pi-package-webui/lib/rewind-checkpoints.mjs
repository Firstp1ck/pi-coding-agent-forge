import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, readFile, readdir, realpath, rename, rm, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathInside } from "./git-worktrees.mjs";

export const REWIND_CHECKPOINT_ENTRY_TYPE = "webui-rewind-checkpoint";
export const REWIND_CHECKPOINT_VERSION = 1;

const CHECKPOINT_REFS = "refs/worktree/pi-webui/rewind";
const BACKUP_REFS = "refs/worktree/pi-webui/rewind-backup";
const MAX_CHECKPOINTS = 100;
const MAX_BACKUPS = 20;
const MAX_NEW_BYTES = 512 * 1024 * 1024;
const MAX_NEW_FILES = 50_000;
const MAX_IGNORED_LIST_BYTES = 8 * 1024 * 1024;
const MAX_GIT_OUTPUT_BYTES = 128 * 1024 * 1024;
const STALE_LOCK_MS = 10 * 60 * 1000;
const SESSION_RECORD_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const KILL_GRACE_MS = 2_000;
const OPERATION_MARKERS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply"];
const GIT_LOCATION_ENV = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_PREFIX"];
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const CHECKPOINT_ID = /^[0-9a-z]{8,12}-[0-9a-f]{8}$/;

/** The worktree cannot be checkpointed or restored safely. The message is shown to the user. */
export class RewindUnavailableError extends Error {
  constructor(message, code = "REWIND_FILES_UNAVAILABLE") {
    super(message);
    this.code = code;
  }
}

const unavailable = (message, code) => new RewindUnavailableError(message, code);

function gitEnvironment(extra) {
  const env = { ...process.env, LC_ALL: "C", GIT_ATTR_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0", GIT_LITERAL_PATHSPECS: "1", ...extra };
  for (const name of GIT_LOCATION_ENV) if (!extra || !(name in extra)) delete env[name];
  return env;
}

function runGit(args, { cwd, env, input, signal, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(unavailable("Saving or checking files took too long.", "REWIND_TIMEOUT"));
    const child = spawn("git", args, { cwd, env: gitEnvironment(env), stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    const chunks = [];
    let bytes = 0;
    let stderr = "";
    let failure = null;
    let killTimer = null;
    // SIGTERM first: Git removes its own lock files on SIGTERM but not on SIGKILL.
    const stop = (error) => {
      failure ||= error;
      child.kill("SIGTERM");
      killTimer ||= setTimeout(() => child.kill("SIGKILL"), KILL_GRACE_MS);
    };
    const onAbort = () => stop(unavailable("Saving or checking files took too long.", "REWIND_TIMEOUT"));
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_GIT_OUTPUT_BYTES) stop(unavailable("This worktree has too many files for a file checkpoint."));
      else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-8_000); });
    child.stdin.on("error", () => {});
    child.on("error", (error) => { failure ||= unavailable(`Git could not be started: ${error.message}`); });
    child.on("close", (exitCode) => {
      clearTimeout(killTimer);
      signal?.removeEventListener("abort", onAbort);
      if (failure) return reject(failure);
      const stdout = Buffer.concat(chunks);
      if (exitCode !== 0 && !allowFailure) return reject(new Error(stderr.trim() || `git ${args.find((arg) => !arg.startsWith("-"))} failed with exit code ${exitCode}`));
      resolve({ stdout, stderr, exitCode });
    });
    child.stdin.end(input ?? "");
  });
}

const textOf = (result) => result.stdout.toString("utf8").trim();

function decodePath(buffer) {
  const text = buffer.toString("utf8");
  if (!Buffer.from(text, "utf8").equals(buffer)) throw unavailable("This worktree has file names that are not valid UTF-8.");
  return text;
}

function splitNul(buffer) {
  const items = [];
  let start = 0;
  while (start < buffer.length) {
    const end = buffer.indexOf(0, start);
    const stop = end === -1 ? buffer.length : end;
    if (stop > start) items.push(buffer.subarray(start, stop));
    start = stop + 1;
  }
  return items;
}

const pathList = (buffer) => splitNul(buffer).map(decodePath);
const nulJoin = (paths) => Buffer.from(paths.map((item) => `${item}\0`).join(""), "utf8");
const lstatOrNull = (target) => lstat(target).catch((error) => {
  if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
  throw error;
});

/**
 * Resolve the linked worktree that contains `cwd` and refuse every state a
 * byte-exact snapshot cannot represent.
 */
async function inspectWorktree(cwd, signal) {
  if (process.platform === "win32") throw unavailable("File checkpoints are not available on Windows.");
  const located = await runGit(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"], { cwd, signal, allowFailure: true });
  if (located.exitCode !== 0) throw unavailable("This folder is not inside a Git worktree.", "REWIND_NOT_WORKTREE");
  const [topLevel, gitDirPath, commonDirPath] = located.stdout.toString("utf8").split("\n");
  const [root, gitDir, commonDir] = await Promise.all([realpath(topLevel), realpath(gitDirPath), realpath(commonDirPath)]);
  if (gitDir === commonDir) throw unavailable("Files can only be reverted in a separate Git worktree, not in the project's main folder.", "REWIND_MAIN_WORKTREE");

  const version = textOf(await runGit(["version"], { cwd: root, signal })).match(/(\d+)\.(\d+)/);
  if (!version || Number(version[1]) < 2 || (Number(version[1]) === 2 && Number(version[2]) < 41)) throw unavailable("File checkpoints need Git 2.41 or newer.");

  const [emptyTree, head, branch, sparse, attributes, indexEntries] = await Promise.all([
    runGit(["hash-object", "-t", "tree", "--stdin"], { cwd: root, signal }).then(textOf),
    runGit(["rev-parse", "--verify", "-q", "HEAD"], { cwd: root, signal, allowFailure: true }).then(textOf),
    runGit(["symbolic-ref", "-q", "HEAD"], { cwd: root, signal, allowFailure: true }).then(textOf),
    runGit(["config", "--type=bool", "--get", "core.sparseCheckout"], { cwd: root, signal, allowFailure: true }).then(textOf),
    readFile(path.join(commonDir, "info", "attributes"), "utf8").catch(() => ""),
    runGit(["ls-files", "-s", "-v", "-z"], { cwd: root, signal }).then((result) => splitNul(result.stdout)),
  ]);
  if (!head) throw unavailable("This worktree has no commit yet.");
  if (sparse === "true") throw unavailable("File checkpoints do not support sparse checkouts.");
  if (attributes.split("\n").some((line) => line.trim() && !line.trim().startsWith("#"))) throw unavailable("File checkpoints do not support repositories with private Git attributes.");
  for (const entry of indexEntries) {
    const [flag, mode, , stage] = entry.subarray(0, entry.indexOf(9)).toString("latin1").split(" ");
    if (mode === "160000") throw unavailable("File checkpoints do not support submodules.");
    if (stage !== "0") throw unavailable("This worktree has unresolved merge conflicts.");
    if (flag !== "H") throw unavailable("This worktree has files that Git was told to skip.");
  }
  for (const marker of OPERATION_MARKERS) {
    if (await lstatOrNull(path.join(gitDir, marker))) throw unavailable("A Git merge, rebase or similar operation is in progress in this worktree.");
  }
  if (await lstatOrNull(path.join(gitDir, "index.lock"))) throw unavailable("Another Git command is using this worktree.");

  // Snapshots must hold the exact bytes on disk, so line-ending conversion,
  // clean/smudge filters and repository hooks are all switched off.
  const raw = [`--attr-source=${emptyTree}`];
  for (const setting of ["core.autocrlf=false", "core.safecrlf=false", "core.attributesFile=/dev/null", "core.fileMode=true", "core.symlinks=true", "core.fsmonitor=false", "core.untrackedCache=false", "core.splitIndex=false", "core.hooksPath=/dev/null", "advice.addEmbeddedRepo=false"]) raw.push("-c", setting);
  return { root, gitDir, commonDir, head, branch: branch || null, raw, stateDir: path.join(gitDir, "pi-webui-rewind"), signal };
}

const rawGit = (worktree, args, options = {}) => runGit([...worktree.raw, ...args], { cwd: worktree.root, signal: worktree.signal, ...options });

async function clearStaleLock(lockFile) {
  const info = await lstatOrNull(lockFile);
  if (info && Date.now() - info.mtimeMs > STALE_LOCK_MS) await rm(lockFile, { force: true });
}

/**
 * Write the exact current files into Git's object store through a private
 * index. The user's own index, HEAD and stash are never touched.
 */
async function snapshotFiles(worktree, forcedPaths = []) {
  const { stateDir } = worktree;
  await mkdir(stateDir, { recursive: true, mode: 0o700 });
  const indexFile = path.join(stateDir, "index");
  await clearStaleLock(`${indexFile}.lock`);
  const env = { GIT_INDEX_FILE: indexFile };

  const candidates = pathList((await rawGit(worktree, ["ls-files", "-o", "-m", "--exclude-standard", "-z"], { env })).stdout);
  if (candidates.some((item) => item.endsWith("/"))) throw unavailable("File checkpoints do not support a Git repository inside this worktree.");
  if (candidates.length > MAX_NEW_FILES) throw unavailable("Too many files changed for a file checkpoint.", "REWIND_TOO_LARGE");
  let bytes = 0;
  for (const item of candidates) {
    bytes += (await lstatOrNull(path.join(worktree.root, item)))?.size || 0;
    if (bytes > MAX_NEW_BYTES) throw unavailable("The changed files are too large for a file checkpoint.", "REWIND_TOO_LARGE");
  }

  await rawGit(worktree, ["add", "-A", "--", "."], { env });
  const listIgnoredTracked = async (extraEnv) => pathList((await rawGit(worktree, ["ls-files", "-c", "-i", "--exclude-standard", "-z"], extraEnv ? { env: extraEnv } : {})).stdout);
  const wanted = new Set([...await listIgnoredTracked(), ...forcedPaths]);
  // The private index survives between snapshots as a hash cache. Drop ignored
  // paths left over from earlier ones so a snapshot never depends on history.
  const leftovers = (await listIgnoredTracked(env)).filter((item) => !wanted.has(item));
  if (leftovers.length) await rawGit(worktree, ["update-index", "-z", "--force-remove", "--stdin"], { env, input: nulJoin(leftovers) });
  if (wanted.size) await rawGit(worktree, ["update-index", "--add", "--remove", "--replace", "-z", "--stdin"], { env, input: nulJoin([...wanted]) });

  const tree = textOf(await rawGit(worktree, ["write-tree"], { env }));
  return { tree, files: await readTree(worktree, tree) };
}

async function readTree(worktree, tree) {
  const files = new Map();
  for (const record of splitNul((await rawGit(worktree, ["ls-tree", "-r", "-z", tree])).stdout)) {
    const tab = record.indexOf(9);
    const [mode, , oid] = record.subarray(0, tab).toString("latin1").split(" ");
    if (mode === "160000") throw unavailable("File checkpoints do not support a Git repository inside this worktree.");
    files.set(decodePath(record.subarray(tab + 1)), `${mode} ${oid}`);
  }
  return files;
}

async function snapshotStagedTree(worktree) {
  await mkdir(worktree.stateDir, { recursive: true, mode: 0o700 });
  // write-tree may rewrite its index file, so give it a copy of the user's.
  const copy = path.join(worktree.stateDir, `staged-${randomUUID()}`);
  try {
    await copyFile(path.join(worktree.gitDir, "index"), copy);
    return textOf(await rawGit(worktree, ["write-tree"], { env: { GIT_INDEX_FILE: copy } }));
  } finally {
    await rm(copy, { force: true });
  }
}

async function pruneRefs(worktree, prefix, keep) {
  const refs = textOf(await rawGit(worktree, ["for-each-ref", "--format=%(refname)", prefix])).split("\n").filter(Boolean).sort();
  const expired = refs.slice(0, Math.max(0, refs.length - keep));
  if (expired.length) await rawGit(worktree, ["update-ref", "--stdin"], { input: expired.map((ref) => `delete ${ref}\n`).join("") });
}

async function saveSnapshotRef(worktree, prefix, keep, { tree, stagedTree, ignored = Buffer.alloc(0) }) {
  const ignoredBlob = textOf(await rawGit(worktree, ["hash-object", "-w", "--stdin"], { input: ignored }));
  const root = textOf(await rawGit(worktree, ["mktree"], { input: `100644 blob ${ignoredBlob}\tignored\n040000 tree ${stagedTree}\tstaged\n040000 tree ${tree}\tworktree\n` }));
  // Names start with the time, so sorting them by name also sorts them by age.
  const id = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const ref = `${prefix}/${id}`;
  await rawGit(worktree, ["update-ref", ref, root, ""]);
  await pruneRefs(worktree, prefix, keep);
  return { id, ref, root };
}

const worktreeQueues = new Map();
/** Snapshots of one worktree share a private index, so they run one at a time. */
async function exclusively(key, task) {
  const previous = worktreeQueues.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  worktreeQueues.set(key, current);
  try {
    return await current;
  } finally {
    if (worktreeQueues.get(key) === current) worktreeQueues.delete(key);
  }
}

function pidIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

const sessionRecordName = (sessionId) => `${createHash("sha256").update(sessionId).digest("hex").slice(0, 32)}.json`;

async function writeSessionRecord(directory, record) {
  const target = path.join(directory, sessionRecordName(record.sessionId));
  const temporary = `${target}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
  await rename(temporary, target);
}

async function readSessionRecords(directory) {
  const names = await readdir(directory).catch(() => []);
  const records = [];
  for (const name of names.filter((item) => item.endsWith(".json"))) {
    try {
      const record = JSON.parse(await readFile(path.join(directory, name), "utf8"));
      if (typeof record?.sessionId !== "string") throw new Error("missing session");
      records.push(record);
    } catch {
      // An unreadable record may belong to another session, so it counts as one.
      records.push({ sessionId: "", startedAt: 0, endedAt: null, pid: 0 });
    }
  }
  return records;
}

async function linkedWorktreeGitDir(cwd) {
  const located = await runGit(["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], { cwd, allowFailure: true, signal: AbortSignal.timeout(5_000) });
  if (located.exitCode !== 0) return null;
  const [gitDir, commonDir] = await Promise.all(located.stdout.toString("utf8").trim().split("\n").map((item) => realpath(item)));
  return gitDir === commonDir ? null : gitDir;
}

/**
 * Record that a session has this worktree open, or has closed it. A checkpoint
 * is only trusted while no other session's open period reaches past it.
 */
export async function recordSessionPresence({ cwd, sessionId, open, now = Date.now() }) {
  if (process.platform === "win32" || !sessionId) return false;
  const gitDir = await linkedWorktreeGitDir(cwd);
  if (!gitDir) return false;
  const directory = path.join(gitDir, "pi-webui-rewind", "sessions");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const own = (await readSessionRecords(directory)).find((record) => record.sessionId === sessionId);
  await writeSessionRecord(directory, { sessionId, pid: process.pid, startedAt: own?.startedAt ?? now, endedAt: open ? null : now });
  return true;
}

async function settleEndedSessions(directory, sessionId, now) {
  for (const record of await readSessionRecords(directory)) {
    if (!record.sessionId || record.sessionId === sessionId) continue;
    if (record.endedAt === null && (record.pid === process.pid || !pidIsAlive(record.pid))) await writeSessionRecord(directory, { ...record, endedAt: now });
    else if (record.endedAt !== null && now - record.endedAt > SESSION_RECORD_RETENTION_MS) await rm(path.join(directory, sessionRecordName(record.sessionId)), { force: true });
  }
}

async function assertNoOtherSession(worktree, sessionId, since) {
  for (const record of await readSessionRecords(path.join(worktree.stateDir, "sessions"))) {
    if (record.sessionId === sessionId || (typeof record.endedAt === "number" && record.endedAt < since)) continue;
    throw unavailable("Another session has used this worktree since the message was sent, so its files cannot be reverted safely.", "REWIND_SHARED_WORKTREE");
  }
}

/**
 * Save the worktree's exact files and staged state.
 * @returns a small JSON record that belongs in the session, before the user message.
 * @throws {RewindUnavailableError} when this worktree cannot be checkpointed.
 */
export async function captureRewindCheckpoint({ cwd, sessionId, timeoutMs = 15_000 }) {
  const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
  return exclusively(worktree.gitDir, async () => {
    const { tree } = await snapshotFiles(worktree);
    const stagedTree = await snapshotStagedTree(worktree);
    const ignored = (await rawGit(worktree, ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"])).stdout;
    if (ignored.length > MAX_IGNORED_LIST_BYTES) throw unavailable("This worktree has too many ignored files for a file checkpoint.", "REWIND_TOO_LARGE");
    const saved = await saveSnapshotRef(worktree, CHECKPOINT_REFS, MAX_CHECKPOINTS, { tree, stagedTree, ignored });
    const createdAt = Date.now();
    await settleEndedSessions(path.join(worktree.stateDir, "sessions"), sessionId, createdAt - 1);
    return {
      version: REWIND_CHECKPOINT_VERSION, id: saved.id, root: saved.root, sessionId, createdAt,
      head: worktree.head, branch: worktree.branch, worktreePath: worktree.root, gitDir: worktree.gitDir,
    };
  });
}

/** Return the worktree root, or throw the reason why its files cannot be reverted. */
export async function requireRewindableWorktree(cwd, { timeoutMs = 10_000 } = {}) {
  return (await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs))).root;
}

export function isRewindCheckpoint(value) {
  return value?.version === REWIND_CHECKPOINT_VERSION && CHECKPOINT_ID.test(value.id) && OID.test(value.root) && OID.test(value.head)
    && typeof value.sessionId === "string" && Number.isSafeInteger(value.createdAt) && typeof value.worktreePath === "string" && typeof value.gitDir === "string";
}

function ignoredMatcher(paths) {
  const files = new Set(paths.filter((item) => !item.endsWith("/")));
  const directories = new Set(paths.filter((item) => item.endsWith("/")));
  return (target) => {
    if (files.has(target)) return true;
    for (let slash = target.indexOf("/"); slash !== -1; slash = target.indexOf("/", slash + 1)) if (directories.has(target.slice(0, slash + 1))) return true;
    return false;
  };
}

async function listFilesBelow(root, relative) {
  const found = [];
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) found.push(...await listFilesBelow(root, child));
    else found.push(child);
  }
  return found;
}

/** Refuse a restore that would have to replace something the snapshot does not hold. */
async function assertRestorable(worktree, writes, removes) {
  const removed = new Set(removes);
  const checkedParents = new Set();
  for (const target of writes) {
    const parts = target.split("/");
    for (let depth = 1; depth < parts.length; depth += 1) {
      const parent = parts.slice(0, depth).join("/");
      if (checkedParents.has(parent)) continue;
      const info = await lstatOrNull(path.join(worktree.root, parent));
      if (info && !info.isDirectory() && !removed.has(parent)) throw unavailable(`An ignored file is in the way of ${target}. Move ${parent} and try again.`);
      checkedParents.add(parent);
    }
    const info = await lstatOrNull(path.join(worktree.root, target));
    if (!info?.isDirectory()) continue;
    const kept = (await listFilesBelow(worktree.root, target)).find((item) => !removed.has(item));
    if (kept) throw unavailable(`An ignored file is in the way of ${target}. Move ${kept} and try again.`);
  }
}

async function existingFiles(worktree, candidates) {
  const existing = [];
  for (const file of candidates) {
    const info = await lstatOrNull(path.join(worktree.root, file));
    if (info && !info.isDirectory()) existing.push(file);
  }
  return existing;
}

async function planRestore(worktree, { checkpoint, sessionId }) {
  if (!isRewindCheckpoint(checkpoint)) throw unavailable("The saved file checkpoint is not in a format this version understands.", "REWIND_CHECKPOINT_INVALID");
  if (checkpoint.sessionId !== sessionId) throw unavailable("The file checkpoint before this message belongs to another session.", "REWIND_CHECKPOINT_INVALID");
  if (checkpoint.worktreePath !== worktree.root || checkpoint.gitDir !== worktree.gitDir) throw unavailable("The file checkpoint before this message belongs to another worktree.", "REWIND_CHECKPOINT_INVALID");
  if (checkpoint.head !== worktree.head || (checkpoint.branch || null) !== worktree.branch) throw unavailable("The branch or its commits changed after this message. Rewinding never undoes commits, so files cannot be reverted.", "REWIND_HEAD_CHANGED");
  await assertNoOtherSession(worktree, sessionId, checkpoint.createdAt);
  const saved = textOf(await rawGit(worktree, ["rev-parse", "--verify", "-q", `${CHECKPOINT_REFS}/${checkpoint.id}`], { allowFailure: true }));
  if (saved !== checkpoint.root) throw unavailable("The file checkpoint before this message has expired.", "REWIND_CHECKPOINT_EXPIRED");

  const [targetTree, targetStagedTree, ignoredThen] = await Promise.all([
    rawGit(worktree, ["rev-parse", "--verify", `${checkpoint.root}:worktree`]).then(textOf),
    rawGit(worktree, ["rev-parse", "--verify", `${checkpoint.root}:staged`]).then(textOf),
    rawGit(worktree, ["cat-file", "blob", `${checkpoint.root}:ignored`]).then((result) => ignoredMatcher(pathList(result.stdout))),
  ]);
  const target = await readTree(worktree, targetTree);
  let current = await snapshotFiles(worktree);
  // A checkpointed file that has become ignored is invisible to a plain
  // snapshot. Include it, or its current content would be lost without a backup.
  const hidden = await existingFiles(worktree, [...target.keys()].filter((file) => !current.files.has(file)));
  if (hidden.length) current = await snapshotFiles(worktree, hidden);
  const stagedTree = await snapshotStagedTree(worktree);

  const writes = [...target.keys()].filter((file) => current.files.get(file) !== target.get(file));
  const added = [...current.files.keys()].filter((file) => !target.has(file));
  const kept = added.filter(ignoredThen);
  const keptSet = new Set(kept);
  const removes = added.filter((file) => !keptSet.has(file));
  await assertRestorable(worktree, writes, removes);
  const token = createHash("sha256").update(JSON.stringify([checkpoint.id, worktree.head, worktree.branch, current.tree, stagedTree])).digest("hex");
  return { target, targetTree, targetStagedTree, current, hidden, stagedTree, writes, removes, kept, token };
}

async function assertRealParents(worktree, relative) {
  const parts = relative.split("/");
  for (let depth = 1; depth < parts.length; depth += 1) {
    const info = await lstatOrNull(path.join(worktree.root, ...parts.slice(0, depth)));
    if (info && !info.isDirectory()) throw new Error(`${parts.slice(0, depth).join("/")} changed while files were being restored`);
  }
}

async function applyFiles(worktree, { tree, writes, removes, stagedTree }) {
  for (const relative of removes) {
    await assertRealParents(worktree, relative);
    const absolute = path.join(worktree.root, relative);
    if (!await lstatOrNull(absolute)) continue;
    await unlink(absolute);
    for (let parent = path.dirname(absolute); parent !== worktree.root && pathInside(worktree.root, parent); parent = path.dirname(parent)) {
      if (!await rmdir(parent).then(() => true, () => false)) break;
    }
  }
  if (writes.length) {
    for (const relative of writes) await assertRealParents(worktree, relative);
    const env = { GIT_INDEX_FILE: path.join(worktree.stateDir, `restore-${randomUUID()}`) };
    try {
      await rawGit(worktree, ["read-tree", tree], { env });
      await rawGit(worktree, ["checkout-index", "-f", "-z", "--stdin"], { env, input: nulJoin(writes) });
    } finally {
      await rm(env.GIT_INDEX_FILE, { force: true });
    }
  }
  if (await snapshotStagedTree(worktree) !== stagedTree) await rawGit(worktree, ["read-tree", stagedTree]);
  // Uses the user's own Git settings on purpose: this only refreshes file times.
  await runGit(["-c", "core.hooksPath=/dev/null", "update-index", "-q", "--refresh"], { cwd: worktree.root, signal: worktree.signal, allowFailure: true });
}

async function verifyFiles(worktree, expected, forcedPaths, stagedTree) {
  const { files } = await snapshotFiles(worktree, forcedPaths);
  const differs = files.size !== expected.size || [...expected].some(([file, value]) => files.get(file) !== value);
  if (differs || await snapshotStagedTree(worktree) !== stagedTree) throw new Error("The restored files do not match the checkpoint");
}

/** Describe what a restore would change, without changing any project file. */
export async function previewRewindFiles({ cwd, checkpoint, sessionId, timeoutMs = 30_000 }) {
  const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
  return exclusively(worktree.gitDir, async () => {
    const plan = await planRestore(worktree, { checkpoint, sessionId });
    return {
      token: plan.token,
      restored: plan.writes,
      deleted: plan.removes,
      kept: plan.kept,
      stagedChanged: plan.stagedTree !== plan.targetStagedTree,
    };
  });
}

/**
 * Put the worktree's files and staged state back to a checkpoint.
 *
 * The current state is saved to a backup ref first. If any step fails, that
 * state is put back before the error is thrown. The returned `rollback` does
 * the same later, for a caller whose own next step fails.
 */
export async function restoreRewindFiles({ cwd, checkpoint, sessionId, token, timeoutMs = 120_000 }) {
  const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
  return exclusively(worktree.gitDir, async () => {
    const plan = await planRestore(worktree, { checkpoint, sessionId });
    if (plan.token !== token) throw unavailable("Files in this worktree changed after the list was shown. Nothing was reverted; check the list again.", "REWIND_FILES_CHANGED");
    const backup = await saveSnapshotRef(worktree, BACKUP_REFS, MAX_BACKUPS, { tree: plan.current.tree, stagedTree: plan.stagedTree });

    const rollback = async () => {
      const current = { ...worktree, signal: AbortSignal.timeout(timeoutMs) };
      try {
        // Touch only what really changed, so a file that could not be written
        // in the first place does not make putting the others back fail too.
        const touched = [...plan.writes, ...plan.removes];
        const { files } = await snapshotFiles(current, await existingFiles(worktree, [...touched, ...plan.hidden, ...plan.kept]));
        const changed = touched.filter((file) => files.get(file) !== plan.current.files.get(file));
        await applyFiles(current, {
          tree: plan.current.tree,
          writes: changed.filter((file) => plan.current.files.has(file)),
          removes: changed.filter((file) => !plan.current.files.has(file)),
          stagedTree: plan.stagedTree,
        });
        await verifyFiles(current, plan.current.files, plan.hidden, plan.stagedTree);
      } catch (error) {
        throw Object.assign(new Error(`The files could not be put back completely (${error.message}). The state before the rewind is saved as ${backup.ref}.`), { code: "REWIND_ROLLBACK_FAILED", backupRef: backup.ref });
      }
    };

    try {
      await applyFiles(worktree, { tree: plan.targetTree, writes: plan.writes, removes: plan.removes, stagedTree: plan.targetStagedTree });
      const expected = new Map(plan.target);
      for (const file of plan.kept) expected.set(file, plan.current.files.get(file));
      await verifyFiles(worktree, expected, [...plan.hidden, ...plan.kept], plan.targetStagedTree);
    } catch (error) {
      await rollback();
      throw new Error(`Files could not be reverted, so they were put back as they were: ${error.message}`, { cause: error });
    }
    return {
      backupRef: backup.ref, restored: plan.writes.length, deleted: plan.removes.length, kept: plan.kept,
      rollback: () => exclusively(worktree.gitDir, rollback),
    };
  });
}

/** Whether two working folders share any files, including one inside the other. */
export async function foldersOverlap(left, right) {
  const [a, b] = await Promise.all([left, right].map((item) => realpath(item).catch(() => path.resolve(item))));
  return pathInside(a, b) || pathInside(b, a);
}
