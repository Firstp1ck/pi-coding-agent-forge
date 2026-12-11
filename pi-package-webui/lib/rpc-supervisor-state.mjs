import { createHash, randomBytes } from "node:crypto";
import { lstat, mkdir, open, readFile, rename, rm, stat, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { RPC_SUPERVISOR_PROTOCOL, sanitizeSupervisorData } from "./rpc-supervisor-protocol.mjs";

const STATE_FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const STARTUP_LOCK_STALE_MS = 30_000;
const SOCKET_DIRECTORY_NAME = "pi-webui-rpc";

/**
 * Largest Unix-domain socket pathname (in UTF-8 bytes, excluding the NUL
 * terminator) that can bind on this platform: `sun_path` is 108 bytes on
 * Linux and 104 bytes on macOS and the BSDs.
 */
export function maxUnixSocketPathBytes(platform = process.platform) {
  return platform === "linux" ? 107 : 103;
}

function scopeDigest(agentDir, port) {
  return createHash("sha256").update(`${path.resolve(agentDir)}\0${port}`).digest("hex");
}

async function secureMkdir(directory) {
  await mkdir(directory, { recursive: true, mode: DIRECTORY_MODE });
  if (process.platform !== "win32") await chmod(directory, DIRECTORY_MODE);
}

function currentUid() {
  return typeof process.getuid === "function" ? process.getuid() : undefined;
}

function socketDirError(directory, reason) {
  return Object.assign(new Error(`Refusing to use RPC supervisor socket directory ${directory}: ${reason}. Remove it or fix its ownership and permissions (owner-only 0700), then start Pi WebUI again.`), {
    code: "RPC_SUPERVISOR_SOCKET_DIR_UNSAFE",
    directory,
  });
}

function privateDirectoryProblem(info, uid) {
  if (info.isSymbolicLink()) return "it is a symbolic link";
  if (!info.isDirectory()) return "it is not a directory";
  if (uid !== undefined && info.uid !== uid) return `it is owned by uid ${info.uid}, not ${uid}`;
  if ((info.mode & 0o077) !== 0) return `its mode ${(info.mode & 0o777).toString(8)} grants group or other access`;
  return null;
}

/**
 * Create (or adopt) an owner-only socket directory below an untrusted parent
 * such as /tmp or $XDG_RUNTIME_DIR without following symlinks or changing the
 * permissions of a directory someone else may have created.
 *
 * @throws {Error} `RPC_SUPERVISOR_SOCKET_DIR_UNSAFE` when the directory is a
 *   symlink, not a directory, foreign-owned, or group/other accessible.
 */
export async function ensurePrivateSocketDir(directory, { uid = currentUid() } = {}) {
  try {
    await mkdir(directory, { mode: DIRECTORY_MODE });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
  }
  const info = await lstat(directory);
  const problem = privateDirectoryProblem(info, uid);
  if (problem) throw socketDirError(directory, problem);
  return directory;
}

async function privateDirectoryAcceptable(directory, uid) {
  const info = await lstat(directory).catch((error) => (error?.code === "ENOENT" ? "missing" : null));
  // A missing parent cannot hold a live socket; connecting reports ENOENT and
  // the normal dead-owner replacement path applies.
  if (info === "missing") return true;
  return !!info && privateDirectoryProblem(info, uid) === null;
}

async function trustedRuntimeParent(directory, uid) {
  if (!directory || !path.isAbsolute(directory)) return false;
  const info = await lstat(directory).catch(() => null);
  return !!info && !info.isSymbolicLink() && info.isDirectory() && (uid === undefined || info.uid === uid);
}

/**
 * Resolve the private runtime files for one agent-dir/port scope.
 *
 * The legacy socket `<root>/<scope24>.sock` is kept whenever it fits the OS
 * `sun_path` limit, so retained supervisors stay adoptable across upgrades.
 * Only an over-long legacy path moves to `$XDG_RUNTIME_DIR/pi-webui-rpc`
 * (when that directory is owned by this user) or `/tmp/pi-webui-rpc-<uid>`.
 * `env`, `platform`, `uid`, and `fallbackTmpRoot` exist for tests.
 */
export async function supervisorPaths({
  agentDir,
  port,
  runtimeDir,
  env = process.env,
  platform = process.platform,
  uid = currentUid(),
  fallbackTmpRoot = "/tmp",
} = {}) {
  if (!agentDir || typeof agentDir !== "string") throw new TypeError("agentDir is required");
  if (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535) throw new TypeError("port must be an integer between 1 and 65535");
  const root = runtimeDir ? path.resolve(runtimeDir) : path.join(path.resolve(agentDir), "webui-rpc-supervisor");
  const scopeId = scopeDigest(agentDir, Number(port));
  const files = {
    root,
    scopeId,
    stateFile: path.join(root, `${scopeId}.json`),
    journalFile: path.join(root, `${scopeId}.journal.jsonl`),
    lockFile: path.join(root, `${scopeId}.start.lock`),
  };
  if (platform === "win32") {
    const socketPath = `\\\\.\\pipe\\pi-webui-rpc-${scopeId}`;
    return { ...files, socketPath, legacySocketPath: socketPath, socketCandidates: [socketPath], socketFallback: false };
  }
  const socketName = `${scopeId.slice(0, 24)}.sock`;
  const maxBytes = maxUnixSocketPathBytes(platform);
  const fits = (candidate) => Buffer.byteLength(candidate) <= maxBytes;
  const legacySocketPath = path.join(root, socketName);
  const xdgRoot = typeof env?.XDG_RUNTIME_DIR === "string" && path.isAbsolute(env.XDG_RUNTIME_DIR) ? env.XDG_RUNTIME_DIR : null;
  const xdgSocketPath = xdgRoot ? path.join(xdgRoot, SOCKET_DIRECTORY_NAME, socketName) : null;
  // The systemd default runtime directory stays a candidate when a later
  // launch lacks XDG_RUNTIME_DIR (for example a non-PAM SSH session).
  const systemdSocketPath = uid !== undefined ? path.join("/run/user", String(uid), SOCKET_DIRECTORY_NAME, socketName) : null;
  const tmpSocketPath = uid !== undefined
    ? path.join(fallbackTmpRoot, `${SOCKET_DIRECTORY_NAME}-${uid}`, socketName)
    : path.join(tmpdir(), SOCKET_DIRECTORY_NAME, socketName);
  const socketCandidates = [...new Set([legacySocketPath, xdgSocketPath, systemdSocketPath, tmpSocketPath].filter((candidate) => candidate && fits(candidate)))];

  let socketPath = null;
  if (fits(legacySocketPath)) socketPath = legacySocketPath;
  else if (xdgSocketPath && fits(xdgSocketPath) && await trustedRuntimeParent(xdgRoot, uid)) socketPath = xdgSocketPath;
  else if (fits(tmpSocketPath)) socketPath = tmpSocketPath;
  if (!socketPath) {
    throw Object.assign(new RangeError(`RPC supervisor socket path exceeds the ${maxBytes}-byte Unix socket limit and no shorter private runtime directory is available`), {
      code: "RPC_SUPERVISOR_SOCKET_PATH_TOO_LONG",
    });
  }
  return { ...files, socketPath, legacySocketPath, socketCandidates, socketFallback: socketPath !== legacySocketPath, uid, platform };
}

export async function ensureSupervisorRuntime(paths) {
  await secureMkdir(paths.root);
  if (process.platform === "win32" || !paths.socketPath) return;
  const socketDirectory = path.dirname(paths.socketPath);
  if (path.resolve(socketDirectory) !== path.resolve(paths.root)) {
    await ensurePrivateSocketDir(socketDirectory, paths.uid === undefined ? {} : { uid: paths.uid });
  }
}

export function newSupervisorToken() {
  return randomBytes(32).toString("base64url");
}

async function isTrustedScopeXdgSocketPath(socketPath, paths, uid) {
  if (!path.isAbsolute(socketPath) || path.normalize(socketPath) !== socketPath) return false;
  const maxBytes = maxUnixSocketPathBytes(paths.platform || process.platform);
  if (Buffer.byteLength(socketPath) > maxBytes) return false;
  const expectedName = `${paths.scopeId.slice(0, 24)}.sock`;
  if (path.basename(socketPath) !== expectedName) return false;
  const parent = path.dirname(socketPath);
  if (path.basename(parent) !== SOCKET_DIRECTORY_NAME) return false;
  const xdgRoot = path.dirname(parent);
  if (!xdgRoot || xdgRoot === parent) return false;
  if (!await trustedRuntimeParent(xdgRoot, uid)) return false;
  const parentInfo = await lstat(parent).catch(() => null);
  if (!parentInfo || privateDirectoryProblem(parentInfo, uid) !== null) return false;
  const sockInfo = await lstat(socketPath).catch((error) => (error?.code === "ENOENT" ? "missing" : null));
  if (sockInfo === "missing") return true;
  if (!sockInfo || sockInfo.isSymbolicLink() || !sockInfo.isSocket()) return false;
  if (uid !== undefined && sockInfo.uid !== uid) return false;
  return true;
}

async function socketPathProblem(socketPath, paths) {
  if (typeof socketPath !== "string" || !socketPath) return "socketPath is missing";
  const candidates = Array.isArray(paths.socketCandidates) ? paths.socketCandidates : [];
  const uid = paths.uid === undefined ? currentUid() : paths.uid;
  const isKnownCandidate = socketPath === paths.socketPath || candidates.includes(socketPath);
  if (!isKnownCandidate) {
    if (process.platform === "win32" || socketPath.startsWith("\\\\.\\pipe\\")) {
      return `socketPath ${socketPath} is not a known location for this scope`;
    }
    // Preserve continuity when a retained supervisor was created under a
    // different user-owned XDG_RUNTIME_DIR, while still enforcing scope-bound
    // naming, length limits, and owner-only 0700 directory checks.
    if (await isTrustedScopeXdgSocketPath(socketPath, paths, uid)) return null;
    return `socketPath ${socketPath} is not a known location for this scope`;
  }
  if (process.platform === "win32" || socketPath.startsWith("\\\\.\\pipe\\")) return null;
  const parent = path.dirname(socketPath);
  if (path.resolve(parent) === path.resolve(paths.root)) return null;
  // Re-check shared-tmp fallbacks on every read: after a reboot another user
  // could recreate the directory and impersonate the recorded supervisor.
  return await privateDirectoryAcceptable(parent, uid) ? null : `socket directory ${parent} is not private to this user`;
}

async function stateProblem(value, paths) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "state is not an object";
  if (value.scopeId !== paths.scopeId) return "scopeId does not match this WebUI scope";
  if (!value.token || typeof value.token !== "string" || !value.instanceId || typeof value.instanceId !== "string") return "token or instanceId is missing";
  if (!Number.isInteger(value.pid) || value.pid < 1) return "pid is invalid";
  if (!value.version || !Number.isInteger(value.version.major) || !Number.isInteger(value.version.minor)) return "protocol version is invalid";
  return socketPathProblem(value.socketPath, paths);
}

function stateFileError(code, paths, detail, cause) {
  return Object.assign(new Error(`RPC supervisor state ${paths.stateFile} is ${code === "RPC_SUPERVISOR_STATE_CORRUPT" ? "corrupt" : "unreadable"} (${detail}). Pi WebUI will not replace a supervisor it cannot identify: stop any running pi-webui-rpc-supervisor for this scope, then remove that file and start again.`), {
    code,
    stateFile: paths.stateFile,
    ...(cause ? { cause } : {}),
  });
}

/**
 * Classify the persisted supervisor descriptor without collapsing failures.
 *
 * @returns {Promise<{ status: "missing"|"valid"|"corrupt"|"unreadable", state: object|null, error: Error|null }>}
 *   Callers that start, replace, or unlink must treat `corrupt` and
 *   `unreadable` as an unidentified owner and fail closed.
 */
export async function inspectSupervisorState(paths) {
  let text;
  try {
    text = await readFile(paths.stateFile, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") return { status: "missing", state: null, error: null };
    return { status: "unreadable", state: null, error: stateFileError("RPC_SUPERVISOR_STATE_UNREADABLE", paths, error?.code || error?.message || "read failed", error) };
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { status: "corrupt", state: null, error: stateFileError("RPC_SUPERVISOR_STATE_CORRUPT", paths, "invalid JSON", error) };
  }
  let problem;
  try {
    problem = await stateProblem(value, paths);
  } catch (error) {
    return { status: "unreadable", state: null, error: stateFileError("RPC_SUPERVISOR_STATE_UNREADABLE", paths, error?.code || error?.message || "validation failed", error) };
  }
  if (problem) return { status: "corrupt", state: null, error: stateFileError("RPC_SUPERVISOR_STATE_CORRUPT", paths, problem) };
  return { status: "valid", state: value, error: null };
}

/** Backward-compatible reader: the valid state, or null for every other status. */
export async function readSupervisorState(paths) {
  return (await inspectSupervisorState(paths)).state;
}

export async function writeSupervisorState(paths, state) {
  await ensureSupervisorRuntime(paths);
  const payload = {
    scopeId: paths.scopeId,
    socketPath: paths.socketPath,
    version: RPC_SUPERVISOR_PROTOCOL,
    startupOwnership: 1,
    ...sanitizeSupervisorData(state),
  };
  // The local token is needed by the server adapter; sanitizer intentionally
  // never receives it so no secret-key heuristic can remove the state token.
  if (typeof state?.token === "string") payload.token = state.token;
  const temporary = `${paths.stateFile}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temporary, `${JSON.stringify(payload)}\n`, { mode: STATE_FILE_MODE });
  if (process.platform !== "win32") await chmod(temporary, STATE_FILE_MODE);
  await rename(temporary, paths.stateFile);
  if (process.platform !== "win32") await chmod(paths.stateFile, STATE_FILE_MODE);
  return payload;
}

export function supervisorPidIsAlive(pid) {
  if (!Number.isInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

/**
 * Remove private runtime files only for the recorded supervisor incarnation.
 * Startup callers must hold the startup lock and independently confirm death.
 */
export async function removeSupervisorState(paths, { removeSocket = false, instanceId } = {}) {
  const current = await readSupervisorState(paths);
  if (instanceId !== undefined && (!current || current.instanceId !== instanceId)) return false;
  await rm(paths.stateFile, { force: true });
  if (removeSocket && process.platform !== "win32") {
    // The recorded incarnation may have bound a legacy or fallback location
    // other than the one computed for this launch environment.
    const socketPath = current?.socketPath || paths.socketPath;
    const info = await lstat(socketPath).catch(() => null);
    if (info?.isSocket()) await rm(socketPath, { force: true });
  }
  return true;
}

/** Append an intentionally secret-stripped bounded metadata record. */
export async function appendSupervisorJournal(paths, entry, { maxBytes = 256 * 1024 } = {}) {
  await ensureSupervisorRuntime(paths);
  const record = `${JSON.stringify(sanitizeSupervisorData({ at: new Date().toISOString(), ...entry }))}\n`;
  if (Buffer.byteLength(record) > 64 * 1024) throw new RangeError("supervisor journal record exceeds 65536 bytes");
  const existing = await stat(paths.journalFile).catch(() => null);
  if (existing?.size && existing.size + Buffer.byteLength(record) > maxBytes) {
    await writeFile(paths.journalFile, record, { mode: STATE_FILE_MODE });
  } else {
    await writeFile(paths.journalFile, record, { flag: "a", mode: STATE_FILE_MODE });
  }
  if (process.platform !== "win32") await chmod(paths.journalFile, STATE_FILE_MODE);
}

export async function acquireStartupLock(paths, { staleMs = STARTUP_LOCK_STALE_MS } = {}) {
  await ensureSupervisorRuntime(paths);
  try {
    const handle = await open(paths.lockFile, "wx", STATE_FILE_MODE);
    await handle.writeFile(`${JSON.stringify({ pid: process.pid, createdAt: Date.now() })}\n`);
    return async () => {
      await handle.close().catch(() => {});
      await rm(paths.lockFile, { force: true }).catch(() => {});
    };
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    const lock = await stat(paths.lockFile).catch(() => null);
    if (lock && Date.now() - lock.mtimeMs > staleMs) {
      await rm(paths.lockFile, { force: true });
      return acquireStartupLock(paths, { staleMs });
    }
    return null;
  }
}

/**
 * Poll for a published valid state. `abort()` may return an Error to stop
 * waiting early, for example when the launched supervisor already exited.
 */
export async function waitForSupervisorState(paths, { timeoutMs = 8_000, intervalMs = 50, abort } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const state = await readSupervisorState(paths);
    if (state) return state;
    const failure = abort?.();
    if (failure) {
      const late = await readSupervisorState(paths);
      if (late) return late;
      throw failure;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return null;
}

export function sanitizedSupervisorEnvironment(source = process.env) {
  const env = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === "PI_WEBUI_STARTUP" || key === "PI_WEBUI_STARTUP_BOOTSTRAP_TOKEN") continue;
    if (/^PI_WEBUI_RPC_SUPERVISOR(?:_|$)/i.test(key) || /^RPC_SUPERVISOR_(?:TOKEN|SECRET)/i.test(key)) continue;
    env[key] = value;
  }
  return env;
}

export function defaultAgentDir() {
  return process.env.PI_CODING_AGENT_DIR || path.join(tmpdir(), "pi-agent");
}
