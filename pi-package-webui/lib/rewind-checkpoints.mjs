import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { chmod, copyFile, lstat, mkdir, readFile, readdir, readlink, realpath, rename, rm, rmdir, symlink, unlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathInside } from "./git-worktrees.mjs";
import { applyMetadata, decodeSnapshotState, encodeSnapshotState, parentFolders, readMetadata, supportsRewindFileMetadata, unsupportedMetadata } from "./rewind-file-metadata.mjs";
import { acquireWorktreeLock, currentProcess, processIsRunning } from "./worktree-lock.mjs";

export const REWIND_CHECKPOINT_ENTRY_TYPE = "webui-rewind-checkpoint";
export const REWIND_CHECKPOINT_VERSION = 2;

const CHECKPOINT_REFS = "refs/worktree/pi-webui/rewind";
const BACKUP_REFS = "refs/worktree/pi-webui/rewind-backup";
const MAX_CHECKPOINTS = 100;
const MAX_BACKUPS = 20;
const MAX_NEW_BYTES = 512 * 1024 * 1024;
const MAX_NEW_FILES = 50_000;
const MAX_IGNORED_LIST_BYTES = 8 * 1024 * 1024;
const MAX_GIT_OUTPUT_BYTES = 128 * 1024 * 1024;
const LEFTOVER_MS = 24 * 60 * 60 * 1000;
// Longer than a restore, the rewind after it and undoing both may take together.
const CAPTURE_LOCK_WAIT_MS = 6 * 60 * 1000;
const RESTORE_LOCK_WAIT_MS = 10_000;
const SESSION_RECORD_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const KILL_GRACE_MS = 2_000;
const OPERATION_MARKERS = ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply"];
const GIT_LOCATION_ENV = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_NAMESPACE", "GIT_PREFIX"];
const OID = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const SNAPSHOT_ID = /^[0-9a-z]{8,12}-[0-9a-f]{8}$/;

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

async function locateWorktree(cwd, signal) {
  if (!supportsRewindFileMetadata()) throw unavailable("File checkpoints require Linux with GNU ls so that access control lists can be detected safely.");
  const located = await runGit(["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"], { cwd, signal, allowFailure: true });
  if (located.exitCode !== 0) throw unavailable("This folder is not inside a Git worktree.", "REWIND_NOT_WORKTREE");
  const [topLevel, gitDirPath, commonDirPath] = located.stdout.toString("utf8").split("\n");
  const [root, gitDir, commonDir] = await Promise.all([realpath(topLevel), realpath(gitDirPath), realpath(commonDirPath)]);
  if (gitDir === commonDir) throw unavailable("Files can only be reverted in a separate Git worktree, not in the project's main folder.", "REWIND_MAIN_WORKTREE");
  return { root, gitDir, commonDir, stateDir: path.join(gitDir, "pi-webui-rewind"), signal };
}

/** Captured working files can contain bytes that are private even within the repository. */
async function assertPrivateObjectStore(commonDir, signal) {
  const objects = await realpath(path.join(commonDir, "objects"));
  const code = "REWIND_SHARED_OBJECT_STORE";
  for (let folder = objects; folder !== path.dirname(folder); folder = path.dirname(folder)) {
    const info = await lstat(folder);
    if (info.uid !== process.geteuid() || (info.mode & 0o077) !== 0 || (info.mode & 0o700) !== 0o700) continue;
    const name = path.basename(folder);
    const metadata = await readMetadata(path.dirname(folder), [name], signal);
    if (unsupportedMetadata(metadata.get(name), { folder: true })) continue;
    const entries = await readdir(objects, { withFileTypes: true });
    if (entries.some((entry) => entry.isSymbolicLink())) {
      throw unavailable("Git stores some objects outside its private object directory. File checkpoints are unavailable.", code);
    }
    return;
  }
  throw unavailable("Git's object store is accessible to other users. File checkpoints require a private repository directory.", code);
}

/** Refuse worktree states an exact snapshot cannot represent. */
async function inspectWorktree(cwd, signal) {
  const worktree = await locateWorktree(cwd, signal);
  const { root, gitDir, commonDir } = worktree;
  await assertPrivateObjectStore(commonDir, signal);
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
  return { ...worktree, head, branch: branch || null, raw };
}

const rawGit = (worktree, args, options = {}) => runGit([...worktree.raw, ...args], { cwd: worktree.root, signal: worktree.signal, ...options });

async function openStateDir(worktree) {
  await mkdir(worktree.stateDir, { recursive: true, mode: 0o700 });
}

/** Remove private files that an interrupted process left behind. */
async function sweepLeftovers({ stateDir }) {
  for (const name of await readdir(stateDir)) {
    if (!/^(?:index|staged|restore)-/.test(name)) continue;
    const target = path.join(stateDir, name);
    const info = await lstatOrNull(target);
    if (info && Date.now() - info.mtimeMs > LEFTOVER_MS) await rm(target, { recursive: true, force: true });
  }
}

/**
 * Write the exact current files into Git's object store through a private
 * index. The user's own index, HEAD and stash are never touched.
 */
async function snapshotFiles(worktree, forcedPaths = []) {
  await openStateDir(worktree);
  // Several processes may take snapshots of one worktree. Each works on its own
  // index, and the last finished one is kept as a cache of file hashes.
  const cache = path.join(worktree.stateDir, "index");
  const indexFile = path.join(worktree.stateDir, `index-${randomUUID()}`);
  try {
    const cached = await lstatOrNull(cache);
    if (cached) {
      await copyFile(cache, indexFile).catch((error) => { if (error.code !== "ENOENT") throw error; });
      // Git re-reads files changed in the same second as the index. A newer
      // time on the copy would make it miss such a change.
      const seconds = Math.floor(cached.mtimeMs / 1000);
      await utimes(indexFile, seconds, seconds).catch((error) => { if (error.code !== "ENOENT") throw error; });
    }
    const snapshot = await snapshotInto(worktree, { GIT_INDEX_FILE: indexFile }, forcedPaths);
    await rename(indexFile, cache);
    return snapshot;
  } finally {
    await Promise.all([indexFile, `${indexFile}.lock`].map((file) => rm(file, { force: true })));
  }
}

async function snapshotInto(worktree, env, forcedPaths) {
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

const isRegularFile = (value) => value.startsWith("100");

/** Add permissions to each file's value, so comparing two snapshots compares them as well. */
function withPermissions(files, permissions) {
  return new Map([...files].map(([file, value]) => [file, isRegularFile(value) ? `${value} ${permissions.get(file) || ""}` : value]));
}

/** Complete a snapshot with what Git trees cannot hold. */
async function addState(worktree, { tree, files }) {
  const regular = [...files].filter(([, value]) => isRegularFile(value)).map(([file]) => file);
  const read = (paths) => readMetadata(worktree.root, paths, worktree.signal).catch((error) => {
    throw worktree.signal.aborted ? unavailable("Saving or checking files took too long.", "REWIND_TIMEOUT") : error;
  });
  const permissions = await read(regular);
  if (permissions.size !== regular.length) throw unavailable("Files changed while they were being saved. Try again.");
  const folders = await read(parentFolders(files.keys()));
  return { tree, files: withPermissions(files, permissions), permissions, folders, state: encodeSnapshotState({ head: worktree.head, branch: worktree.branch, files: permissions, folders }) };
}

async function snapshotStagedTree(worktree) {
  await openStateDir(worktree);
  // write-tree may rewrite its index file, so give it a copy of the user's.
  const copy = path.join(worktree.stateDir, `staged-${randomUUID()}`);
  try {
    await copyFile(path.join(worktree.gitDir, "index"), copy);
    const env = { GIT_INDEX_FILE: copy };
    const index = await rawGit(worktree, ["ls-files", "--cached", "-z"], { env });
    const tree = textOf(await rawGit(worktree, ["write-tree"], { env }));
    const indexed = new Set(pathList(index.stdout));
    const saved = await readTree(worktree, tree);
    if (saved.size !== indexed.size || [...indexed].some((file) => !saved.has(file))) {
      throw unavailable("Git has intent-to-add entries that cannot be restored. Finish staging them or remove them from the index first.", "REWIND_UNSUPPORTED_INDEX");
    }
    return tree;
  } finally {
    await rm(copy, { force: true });
  }
}

async function pruneRefs(worktree, prefix, keep) {
  const refs = textOf(await rawGit(worktree, ["for-each-ref", "--format=%(refname)", prefix])).split("\n").filter(Boolean).sort();
  const expired = refs.slice(0, Math.max(0, refs.length - keep));
  if (expired.length) await rawGit(worktree, ["update-ref", "--stdin"], { input: expired.map((ref) => `delete ${ref}\n`).join("") });
}

async function saveSnapshotRef(worktree, prefix, keep, { snapshot, stagedTree, ignored }) {
  const store = async (input) => textOf(await rawGit(worktree, ["hash-object", "-w", "--stdin"], { input }));
  const [ignoredBlob, stateBlob] = [await store(ignored), await store(snapshot.state)];
  const root = textOf(await rawGit(worktree, ["mktree"], { input: `100644 blob ${ignoredBlob}\tignored\n040000 tree ${stagedTree}\tstaged\n100644 blob ${stateBlob}\tstate\n040000 tree ${snapshot.tree}\tworktree\n` }));
  // Names start with the time, so sorting them by name also sorts them by age.
  const id = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
  const ref = `${prefix}/${id}`;
  await rawGit(worktree, ["update-ref", ref, root, ""]);
  await pruneRefs(worktree, prefix, keep);
  return { id, ref, root };
}

const lockWorktree = (worktree, waitMs) => acquireWorktreeLock(worktree.stateDir, {
  waitMs,
  busy: (file) => unavailable(`Files in this worktree are being saved or reverted by another process. If none is running, delete ${file}.`, "REWIND_BUSY"),
});

const sessionRecordName = (sessionId) => `${createHash("sha256").update(sessionId).digest("hex").slice(0, 32)}.json`;

async function writeSessionRecord(directory, record) {
  const target = path.join(directory, sessionRecordName(record.sessionId));
  const temporary = `${target}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(record), { mode: 0o600 });
  await rename(temporary, target);
}

async function readSessionRecords(directory) {
  const names = await readdir(directory).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw unavailable("The list of sessions that use this worktree could not be read.", "REWIND_SHARED_WORKTREE");
  });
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
  await writeSessionRecord(directory, { sessionId, ...await currentProcess(), startedAt: own?.startedAt ?? now, endedAt: open ? null : now });
  return true;
}

async function settleEndedSessions(directory, sessionId, now) {
  for (const record of await readSessionRecords(directory)) {
    if (!record.sessionId || record.sessionId === sessionId) continue;
    if (record.endedAt === null && (record.pid === process.pid || !await processIsRunning(record))) await writeSessionRecord(directory, { ...record, endedAt: now });
    else if (record.endedAt !== null && now - record.endedAt > SESSION_RECORD_RETENTION_MS) await rm(path.join(directory, sessionRecordName(record.sessionId)), { force: true });
  }
}

async function assertNoOtherSession(worktree, sessionId, since) {
  for (const record of await readSessionRecords(path.join(worktree.stateDir, "sessions"))) {
    if (record.sessionId === sessionId || (typeof record.endedAt === "number" && record.endedAt < since)) continue;
    throw unavailable("Another session has used this worktree since the message was sent, so its files cannot be reverted safely.", "REWIND_SHARED_WORKTREE");
  }
}

async function assertNoOpenSession(worktree) {
  for (const record of await readSessionRecords(path.join(worktree.stateDir, "sessions"))) {
    if (record.endedAt === null && await processIsRunning(record)) throw unavailable("A session is still open in this worktree. Close every Pi session that uses it, then try again.", "REWIND_SHARED_WORKTREE");
  }
}

async function listIgnored(worktree) {
  const ignored = (await rawGit(worktree, ["ls-files", "-o", "-i", "--exclude-standard", "--directory", "-z"])).stdout;
  if (ignored.length > MAX_IGNORED_LIST_BYTES) throw unavailable("This worktree has too many ignored files for a file checkpoint.", "REWIND_TOO_LARGE");
  return ignored;
}

/**
 * Save the worktree's exact files, permissions and staged state.
 * @returns a small JSON record that belongs in the session, before the user message.
 * @throws {RewindUnavailableError} when this worktree cannot be checkpointed.
 */
export async function captureRewindCheckpoint({ cwd, sessionId, timeoutMs = 15_000, lockWaitMs = CAPTURE_LOCK_WAIT_MS }) {
  const located = await locateWorktree(cwd, AbortSignal.timeout(timeoutMs));
  // Waiting for a restore in another process also keeps this session's prompt
  // from changing files while that restore writes them.
  const release = await lockWorktree(located, lockWaitMs);
  try {
    const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
    await sweepLeftovers(worktree);
    await recordSessionPresence({ cwd, sessionId, open: true });
    const snapshot = await addState(worktree, await snapshotFiles(worktree));
    const stagedTree = await snapshotStagedTree(worktree);
    const saved = await saveSnapshotRef(worktree, CHECKPOINT_REFS, MAX_CHECKPOINTS, { snapshot, stagedTree, ignored: await listIgnored(worktree) });
    const createdAt = Date.now();
    await settleEndedSessions(path.join(worktree.stateDir, "sessions"), sessionId, createdAt - 1);
    return {
      version: REWIND_CHECKPOINT_VERSION, id: saved.id, root: saved.root, sessionId, createdAt,
      head: worktree.head, branch: worktree.branch, worktreePath: worktree.root, gitDir: worktree.gitDir,
    };
  } finally {
    await release();
  }
}

/** Return the worktree root, or throw the reason why its files cannot be reverted. */
export async function requireRewindableWorktree(cwd, { timeoutMs = 10_000 } = {}) {
  return (await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs))).root;
}

export function isRewindCheckpoint(value) {
  return value?.version === REWIND_CHECKPOINT_VERSION && SNAPSHOT_ID.test(value.id) && OID.test(value.root) && OID.test(value.head)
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

async function listFilesBelow(root, relative, folders) {
  const found = [];
  folders.push(relative);
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const child = `${relative}/${entry.name}`;
    if (entry.isDirectory()) found.push(...await listFilesBelow(root, child, folders));
    else found.push(child);
  }
  return found;
}

/** Refuse a restore that would have to replace something the snapshot does not hold. */
async function assertRestorable(worktree, writes, removes, currentFolders) {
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
    const replacedFolders = [];
    const kept = (await listFilesBelow(worktree.root, target, replacedFolders)).find((item) => !removed.has(item));
    if (kept) throw unavailable(`An ignored file is in the way of ${target}. Move ${kept} and try again.`);
    for (const folder of replacedFolders) {
      const reason = unsupportedMetadata(currentFolders.get(folder), { folder: true });
      if (reason) throw unavailable(`${folder} has ${reason}, which a file restore cannot keep. Files cannot be reverted.`, "REWIND_UNSUPPORTED_PERMISSIONS");
    }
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

async function resolveCheckpoint(worktree, { checkpoint, sessionId }) {
  if (!isRewindCheckpoint(checkpoint)) throw unavailable("The saved file checkpoint is not in a format this version understands.", "REWIND_CHECKPOINT_INVALID");
  if (checkpoint.sessionId !== sessionId) throw unavailable("The file checkpoint before this message belongs to another session.", "REWIND_CHECKPOINT_INVALID");
  if (checkpoint.worktreePath !== worktree.root || checkpoint.gitDir !== worktree.gitDir) throw unavailable("The file checkpoint before this message belongs to another worktree.", "REWIND_CHECKPOINT_INVALID");
  if (checkpoint.head !== worktree.head || (checkpoint.branch || null) !== worktree.branch) throw unavailable("The branch or its commits changed after this message. Rewinding never undoes commits, so files cannot be reverted.", "REWIND_HEAD_CHANGED");
  const saved = textOf(await rawGit(worktree, ["rev-parse", "--verify", "-q", `${CHECKPOINT_REFS}/${checkpoint.id}`], { allowFailure: true }));
  if (saved !== checkpoint.root) throw unavailable("The file checkpoint before this message has expired.", "REWIND_CHECKPOINT_EXPIRED");
  return checkpoint.root;
}

/** Load a saved snapshot: its files with permissions, folders, staged tree and what was ignored. */
async function loadSnapshot(worktree, root) {
  const [tree, stagedTree, ignored, stateText] = await Promise.all([
    rawGit(worktree, ["rev-parse", "--verify", `${root}:worktree`]).then(textOf),
    rawGit(worktree, ["rev-parse", "--verify", `${root}:staged`]).then(textOf),
    rawGit(worktree, ["cat-file", "blob", `${root}:ignored`]).then((result) => ignoredMatcher(pathList(result.stdout))),
    rawGit(worktree, ["cat-file", "blob", `${root}:state`]).then((result) => result.stdout.toString("utf8")),
  ]);
  const files = await readTree(worktree, tree);
  const state = decodeSnapshotState(stateText, [...files].filter(([, value]) => isRegularFile(value)).map(([file]) => file));
  if (!state) throw unavailable("The saved files are not in a format this version understands.", "REWIND_CHECKPOINT_INVALID");
  return { tree, stagedTree, ignored, head: state.head, branch: state.branch, files: withPermissions(files, state.files), permissions: state.files, folders: state.folders };
}

/** Existing folders whose permissions differ from `wanted`, with what they are now. */
async function changedFolders(worktree, wanted) {
  const actual = await readMetadata(worktree.root, [...wanted.keys()], worktree.signal);
  const folders = [];
  for (const [folder, now] of actual) {
    if (now !== wanted.get(folder) && (await lstatOrNull(path.join(worktree.root, folder)))?.isDirectory()) folders.push({ folder, now });
  }
  return folders;
}

/** Refuse a restore that would change a file or folder it could not also put back exactly. */
async function assertPermissionsRestorable(worktree, { target, current, writes, removes, folders }) {
  const refuse = (item, reason) => { throw unavailable(`${item} has ${reason}, which a file restore cannot keep. Files cannot be reverted.`, "REWIND_UNSUPPORTED_PERMISSIONS"); };
  for (const file of [...writes, ...removes]) {
    for (const value of [target.permissions.get(file), current.permissions.get(file)]) {
      const reason = value && unsupportedMetadata(value);
      if (reason) refuse(file, reason);
    }
    const info = current.permissions.has(file) && await lstatOrNull(path.join(worktree.root, file));
    if (info && info.nlink > 1) refuse(file, "another hard link");
  }
  for (const { folder, now } of folders) {
    const reason = unsupportedMetadata(now, { folder: true }) || unsupportedMetadata(target.folders.get(folder), { folder: true });
    if (reason) refuse(folder, reason);
  }
  for (const folder of parentFolders(writes)) {
    if ((await lstatOrNull(path.join(worktree.root, folder)))?.isDirectory()) continue;
    const reason = unsupportedMetadata(target.folders.get(folder), { folder: true });
    if (reason) refuse(folder, reason);
  }
}

/** Files of a saved tree that Git ignores by now. */
async function ignoredFilesOf(worktree, tree) {
  const env = { GIT_INDEX_FILE: path.join(worktree.stateDir, `index-${randomUUID()}`) };
  try {
    await rawGit(worktree, ["read-tree", tree], { env });
    return pathList((await rawGit(worktree, ["ls-files", "-c", "-i", "--exclude-standard", "-z"], { env })).stdout);
  } finally {
    await rm(env.GIT_INDEX_FILE, { force: true });
  }
}

/** Work out what putting the worktree back to `root` changes. `source` names that snapshot in the token. */
async function planRestore(worktree, { root, source }) {
  const target = await loadSnapshot(worktree, root);
  let found = await snapshotFiles(worktree);
  // A checkpointed file that has become ignored is invisible to a plain
  // snapshot. Include it, or its current content would be lost without a backup.
  const hidden = await existingFiles(worktree, [...target.files.keys()].filter((file) => !found.files.has(file)));
  if (hidden.length) found = await snapshotFiles(worktree, hidden);
  const current = await addState(worktree, found);
  const stagedTree = await snapshotStagedTree(worktree);

  const writes = [...target.files.keys()].filter((file) => current.files.get(file) !== target.files.get(file));
  const added = [...current.files.keys()].filter((file) => !target.files.has(file));
  const kept = added.filter(target.ignored);
  const keptSet = new Set(kept);
  const removes = added.filter((file) => !keptSet.has(file));
  const folders = await changedFolders(worktree, target.folders);
  await assertRestorable(worktree, writes, removes, current.folders);
  await assertPermissionsRestorable(worktree, { target, current, writes, removes, folders });
  const staged = pathList((await rawGit(worktree, ["diff-tree", "-r", "--no-renames", "--name-only", "-z", stagedTree, target.stagedTree])).stdout);
  const token = createHash("sha256").update(JSON.stringify([source, worktree.head, worktree.branch, current.tree, current.state, folders, stagedTree])).digest("hex");
  return { target, current, hidden, stagedTree, writes, removes, kept, folders, staged, token };
}

async function describePlan(worktree, plan) {
  const ignored = new Set([...await ignoredFilesOf(worktree, plan.target.tree), ...await ignoredFilesOf(worktree, plan.current.tree)]);
  return {
    token: plan.token, restored: plan.writes, deleted: plan.removes, kept: plan.kept, staged: plan.staged,
    folders: plan.folders.map(({ folder }) => folder),
    ignored: [...plan.writes, ...plan.removes].filter((file) => ignored.has(file)),
  };
}

async function assertRealParents(worktree, relative) {
  const parts = relative.split("/");
  for (let depth = 1; depth < parts.length; depth += 1) {
    const info = await lstatOrNull(path.join(worktree.root, ...parts.slice(0, depth)));
    if (info && !info.isDirectory()) throw new Error(`${parts.slice(0, depth).join("/")} changed while files were being restored`);
  }
}

/** Remove a folder that holds nothing but empty folders. Fails when it holds anything else. */
async function removeEmptyFolder(folder) {
  for (const entry of await readdir(folder)) await removeEmptyFolder(path.join(folder, entry));
  await rmdir(folder);
}

/** Move a prepared file into place, so that its name never leads to partial content or wider access. */
async function placeFile(prepared, target, permissions) {
  const info = await lstat(prepared);
  if (!info.isSymbolicLink()) await applyMetadata(prepared, permissions);
  if ((await lstatOrNull(target))?.isDirectory()) await removeEmptyFolder(target);
  try {
    await rename(prepared, target);
    return;
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
  }
  const sibling = path.join(path.dirname(target), `.pi-webui-${randomUUID()}`);
  try {
    if (info.isSymbolicLink()) await symlink(await readlink(prepared), sibling);
    else {
      await chmod(prepared, 0o600);
      await copyFile(prepared, sibling);
      await applyMetadata(sibling, permissions);
    }
    await rename(sibling, target);
  } finally {
    await rm(sibling, { force: true });
  }
}

async function writeFiles(worktree, { tree, writes, permissions }) {
  const staging = path.join(worktree.stateDir, `restore-${randomUUID()}`);
  try {
    await mkdir(staging, { mode: 0o700 });
    const env = { GIT_INDEX_FILE: path.join(staging, "index") };
    const files = path.join(staging, "files");
    await rawGit(worktree, ["read-tree", tree], { env });
    await rawGit(worktree, ["checkout-index", `--prefix=${files}/`, "-z", "--stdin"], { env, input: nulJoin(writes) });
    for (const relative of writes) {
      await assertRealParents(worktree, relative);
      await placeFile(path.join(files, relative), path.join(worktree.root, relative), permissions.get(relative));
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

/**
 * Change exactly the listed files and folders, then the staged state.
 * `foldersNow` holds the permissions of folders that deletions may empty.
 */
async function applyFiles(worktree, { snapshot, writes, removes, stagedTree, folders, foldersNow }) {
  const at = (relative) => path.join(worktree.root, relative);
  const setFolder = (folder) => applyMetadata(at(folder), snapshot.folders.get(folder));
  // Keep current contents private until removals and replacements finish.
  for (const { folder } of folders) await chmod(at(folder), 0o700);
  for (const relative of removes) {
    await assertRealParents(worktree, relative);
    if (!await lstatOrNull(at(relative))) continue;
    await unlink(at(relative));
    for (let parent = path.posix.dirname(relative); parent !== "."; parent = path.posix.dirname(parent)) {
      if (foldersNow.has(parent) && unsupportedMetadata(foldersNow.get(parent), { folder: true })) break;
      if (!await rmdir(at(parent)).then(() => true, () => false)) break;
    }
  }
  const created = [];
  for (const folder of parentFolders(writes).sort((left, right) => left.split("/").length - right.split("/").length)) {
    await assertRealParents(worktree, folder);
    if (await lstatOrNull(at(folder))) continue;
    await mkdir(at(folder), { mode: 0o700 });
    created.push(folder);
  }
  if (writes.length) await writeFiles(worktree, { tree: snapshot.tree, writes, permissions: snapshot.permissions });
  const finalFolders = [...created, ...folders.map(({ folder }) => folder)];
  finalFolders.sort((left, right) => right.split("/").length - left.split("/").length);
  for (const folder of finalFolders) if (snapshot.folders.has(folder) && (await lstatOrNull(at(folder)))?.isDirectory()) await setFolder(folder);

  if (await snapshotStagedTree(worktree) !== stagedTree) await rawGit(worktree, ["read-tree", stagedTree]);
  // Uses the user's own Git settings on purpose: this only refreshes file times.
  await runGit(["-c", "core.hooksPath=/dev/null", "update-index", "-q", "--refresh"], { cwd: worktree.root, signal: worktree.signal, allowFailure: true });
}

async function verifyFiles(worktree, { files: expected, folders }, forcedPaths, stagedTree) {
  const { files } = await addState(worktree, await snapshotFiles(worktree, forcedPaths));
  const differs = files.size !== expected.size || [...expected].some(([file, value]) => files.get(file) !== value);
  if (differs || (await changedFolders(worktree, folders)).length || await snapshotStagedTree(worktree) !== stagedTree) throw new Error("The restored files do not match the checkpoint");
}

async function assertSameHead(worktree) {
  const now = await inspectWorktree(worktree.root, worktree.signal);
  if (now.head !== worktree.head || now.branch !== worktree.branch) throw unavailable("The branch or its commits changed while files were being reverted.", "REWIND_HEAD_CHANGED");
}

/** Describe what a restore would change, without changing any project file. */
export async function previewRewindFiles({ cwd, checkpoint, sessionId, timeoutMs = 30_000 }) {
  const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
  const root = await resolveCheckpoint(worktree, { checkpoint, sessionId });
  await assertNoOtherSession(worktree, sessionId, checkpoint.createdAt);
  return describePlan(worktree, await planRestore(worktree, { root, source: checkpoint.id }));
}

/**
 * Put the worktree back to a snapshot while holding its lock.
 *
 * The current state is saved to a backup ref first. If any step fails, that
 * state is put back before the error is thrown.
 */
async function restoreSnapshot(worktree, { root, source, token, timeoutMs, assertExclusive }) {
  const plan = await planRestore(worktree, { root, source });
  if (plan.token !== token) throw unavailable("Files in this worktree changed after the list was shown. Nothing was reverted; check the list again.", "REWIND_FILES_CHANGED");
  const backup = await saveSnapshotRef(worktree, BACKUP_REFS, MAX_BACKUPS, { snapshot: plan.current, stagedTree: plan.stagedTree, ignored: await listIgnored(worktree) });
  const foldersBefore = new Map([...plan.current.folders, ...plan.folders.map(({ folder, now }) => [folder, now])]);
  const before = { ...plan.current, folders: foldersBefore };

  const rollback = async () => {
    const current = { ...worktree, signal: AbortSignal.timeout(timeoutMs) };
    try {
      // Touch only what really changed, so a file that could not be written
      // in the first place does not make putting the others back fail too.
      const touched = [...plan.writes, ...plan.removes];
      const { files } = await addState(current, await snapshotFiles(current, await existingFiles(worktree, [...touched, ...plan.hidden, ...plan.kept])));
      const changed = touched.filter((file) => files.get(file) !== before.files.get(file));
      const foreign = changed.find((file) => files.has(file) && files.get(file) !== plan.target.files.get(file));
      if (foreign) throw new Error(`${foreign} was changed by something else in the meantime`);
      await applyFiles(current, {
        snapshot: before,
        writes: changed.filter((file) => before.files.has(file)),
        removes: changed.filter((file) => !before.files.has(file)),
        stagedTree: plan.stagedTree,
        folders: await changedFolders(current, foldersBefore),
        foldersNow: plan.target.folders,
      });
      await verifyFiles(current, before, plan.hidden, plan.stagedTree);
    } catch (error) {
      throw Object.assign(new Error(`The files could not be put back completely (${error.message}). The state before the restore is saved as ${backup.id}.`), { code: "REWIND_ROLLBACK_FAILED", backupRef: backup.id });
    }
  };

  await assertExclusive();
  try {
    await applyFiles(worktree, { snapshot: plan.target, writes: plan.writes, removes: plan.removes, stagedTree: plan.target.stagedTree, folders: plan.folders, foldersNow: plan.current.folders });
    const expected = new Map(plan.target.files);
    for (const file of plan.kept) expected.set(file, plan.current.files.get(file));
    await verifyFiles(worktree, { files: expected, folders: plan.target.folders }, [...plan.hidden, ...plan.kept], plan.target.stagedTree);
    await assertSameHead(worktree);
    await assertExclusive();
  } catch (error) {
    await rollback();
    throw new Error(`Files could not be reverted, so they were put back as they were: ${error.message}`, { cause: error });
  }
  return { backupRef: backup.id, restored: plan.writes.length, deleted: plan.removes.length, kept: plan.kept, staged: plan.staged.length, rollback };
}

/**
 * Put the worktree's files and staged state back to a checkpoint.
 *
 * On success the worktree stays locked against other processes, so that the
 * caller can finish its own step or call `rollback`. It must call `release`.
 */
export async function restoreRewindFiles({ cwd, checkpoint, sessionId, token, timeoutMs = 120_000 }) {
  const signal = AbortSignal.timeout(timeoutMs);
  const release = await lockWorktree(await locateWorktree(cwd, signal), RESTORE_LOCK_WAIT_MS);
  try {
    const worktree = await inspectWorktree(cwd, signal);
    const root = await resolveCheckpoint(worktree, { checkpoint, sessionId });
    const assertExclusive = () => assertNoOtherSession(worktree, sessionId, checkpoint.createdAt);
    await assertExclusive();
    return { ...await restoreSnapshot(worktree, { root, source: checkpoint.id, token, timeoutMs, assertExclusive }), release };
  } catch (error) {
    await release();
    throw error;
  }
}

/** The states saved before each restore in this worktree, newest first. */
export async function listRewindBackups({ cwd, timeoutMs = 10_000 }) {
  const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
  const names = textOf(await rawGit(worktree, ["for-each-ref", "--format=%(refname:lstrip=4)", BACKUP_REFS])).split("\n").filter((name) => SNAPSHOT_ID.test(name));
  return names.sort().reverse().map((name) => ({ name, savedAt: Number.parseInt(name.split("-")[0], 36) }));
}

async function resolveBackup(worktree, name) {
  const root = SNAPSHOT_ID.test(name) ? textOf(await rawGit(worktree, ["rev-parse", "--verify", "-q", `${BACKUP_REFS}/${name}`], { allowFailure: true })) : "";
  if (!root) throw unavailable(`This worktree has no saved state named ${name}.`);
  const { head, branch } = await loadSnapshot(worktree, root);
  if (head !== worktree.head || branch !== worktree.branch) throw unavailable(`This state was saved on ${branch ? branch.replace("refs/heads/", "branch ") : "a detached HEAD"} at commit ${head.slice(0, 12)}, but the worktree is somewhere else now. Go back to that commit first.`, "REWIND_HEAD_CHANGED");
  return root;
}

export async function previewRewindBackup({ cwd, name, timeoutMs = 30_000 }) {
  const worktree = await inspectWorktree(cwd, AbortSignal.timeout(timeoutMs));
  await assertNoOpenSession(worktree);
  return describePlan(worktree, await planRestore(worktree, { root: await resolveBackup(worktree, name), source: name }));
}

/** Put a saved state back. Saves the current one first, exactly like a rewind does. */
export async function restoreRewindBackup({ cwd, name, token, timeoutMs = 120_000 }) {
  const signal = AbortSignal.timeout(timeoutMs);
  const release = await lockWorktree(await locateWorktree(cwd, signal), RESTORE_LOCK_WAIT_MS);
  try {
    const worktree = await inspectWorktree(cwd, signal);
    const assertExclusive = () => assertNoOpenSession(worktree);
    await assertExclusive();
    return await restoreSnapshot(worktree, { root: await resolveBackup(worktree, name), source: name, token, timeoutMs, assertExclusive });
  } finally {
    await release();
  }
}

/** Whether two working folders share any files, including one inside the other. */
export async function foldersOverlap(left, right) {
  const [a, b] = await Promise.all([left, right].map((item) => realpath(item).catch(() => path.resolve(item))));
  return pathInside(a, b) || pathInside(b, a);
}
