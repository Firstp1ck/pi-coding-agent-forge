import { createHash } from "node:crypto";
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

/**
 * Reads and writes Pi's saved model scope (`enabledModels`) in the global and
 * project settings files on behalf of the Web UI `/scoped-models` editor.
 *
 * Pi itself writes the same files (for example when the default model changes),
 * so every write takes Pi's own lock, re-reads the file and replaces only the
 * `enabledModels` key. Backups go to a private Web UI directory so project
 * repositories never receive backup files.
 */

export const SCOPED_MODELS_SETTINGS_KEY = "enabledModels";
export const SCOPED_MODELS_BACKUP_PREFIX = "settings.json.webui-backup-";
export const SCOPED_MODELS_BACKUP_LIMIT = 3;
export const SCOPED_MODELS_MAX_PATTERNS = 1_000;
export const SCOPED_MODELS_MAX_PATTERN_LENGTH = 512;
const SETTINGS_FILE_SIZE_LIMIT_BYTES = 4 * 1024 * 1024;
const SETTINGS_TARGETS = new Set(["global", "project"]);
// Pi locks settings files with proper-lockfile: an atomic `<file>.lock`
// directory that counts as stale once its mtime is older than 10 seconds.
const PI_LOCK_STALE_MS = 10_000;
const PI_LOCK_TIMEOUT_MS = 2_000;
const PI_LOCK_RETRY_MS = 20;
const WINDOWS_RENAME_RETRY_CODES = new Set(["EACCES", "EBUSY", "EPERM"]);

function scopedModelsError(statusCode, message, code) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (code) error.scopedModelsCode = code;
  return error;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Validates `patterns` from a save request.
 *
 * Returns `null` (remove the layer) or a trimmed, de-duplicated list in the
 * submitted order. Patterns are kept verbatim otherwise so wildcard, colon and
 * thinking-suffix entries, and entries for models that are not currently
 * available, survive a save. Throws an HTTP 400 error for anything else.
 */
export function normalizeScopedModelPatternsInput(value) {
  if (value === null) return null;
  if (!Array.isArray(value)) throw scopedModelsError(400, "patterns must be an array of strings or null");
  if (value.length > SCOPED_MODELS_MAX_PATTERNS) {
    throw scopedModelsError(400, `patterns may contain at most ${SCOPED_MODELS_MAX_PATTERNS} entries`);
  }
  const seen = new Set();
  const patterns = [];
  for (const entry of value) {
    if (typeof entry !== "string") throw scopedModelsError(400, "patterns must contain only strings");
    const pattern = entry.trim();
    if (!pattern) throw scopedModelsError(400, "patterns must not contain empty entries");
    if (pattern.length > SCOPED_MODELS_MAX_PATTERN_LENGTH) {
      throw scopedModelsError(400, `each pattern must be at most ${SCOPED_MODELS_MAX_PATTERN_LENGTH} characters`);
    }
    // Control characters cannot appear in a provider/model ID and would only
    // corrupt the settings file for other tools.
    if (/[\u0000-\u001f\u007f]/.test(pattern)) throw scopedModelsError(400, "patterns must not contain control characters");
    if (seen.has(pattern)) continue;
    seen.add(pattern);
    patterns.push(pattern);
  }
  return patterns;
}

/** Validates the `target` of a save request. */
export function normalizeScopedModelsTarget(value) {
  const target = String(value ?? "").trim();
  if (!SETTINGS_TARGETS.has(target)) throw scopedModelsError(400, "target must be 'global' or 'project'");
  return target;
}

/**
 * Picks the patterns Pi uses at session start: launch `--models` first, then a
 * project `enabledModels` array (an empty array still masks the global list),
 * then the global array.
 */
export function effectiveScopedModelPatterns({ cliPatterns, globalPatterns, projectPatterns }) {
  if (Array.isArray(cliPatterns)) return { patterns: cliPatterns, source: "cli" };
  if (Array.isArray(projectPatterns)) return { patterns: projectPatterns, source: "project" };
  if (Array.isArray(globalPatterns)) return { patterns: globalPatterns, source: "global" };
  return { patterns: [], source: "none" };
}

/** Classifies the result of resolving effective patterns against the catalog. */
export function scopedModelsScopeState(patterns, resolvedModels) {
  if (!Array.isArray(patterns) || patterns.length === 0) return "unconfigured";
  return Array.isArray(resolvedModels) && resolvedModels.length > 0 ? "matched" : "unmatched";
}

/**
 * Builds the scope response from saved layers and the model catalog.
 *
 * @param {object} options
 * @param {object} options.layers Result of `readLayers`.
 * @param {string[] | undefined} options.cliPatterns Launch `--models` patterns.
 * @param {() => Promise<{ models: object[], rpcRunning?: boolean }>} options.loadCatalog Loads the available models.
 * @param {(patterns: string[], models: object[]) => Promise<object[]>} options.resolveModels Pi's pattern resolver.
 * @param {boolean} [options.tolerateRefreshFailure] After a committed save, report a catalog
 *   failure as `refreshError` (with `models: []` and `scopeState: "unknown"`) instead of throwing,
 *   so the caller does not mistake a saved change for a failed one.
 */
export async function buildScopedModelsView({ layers, cliPatterns, loadCatalog, resolveModels, tolerateRefreshFailure = false }) {
  const { patterns, source } = effectiveScopedModelPatterns({ cliPatterns, ...layers });
  const view = {
    patterns,
    source,
    globalPatterns: layers.globalPatterns,
    projectPatterns: layers.projectPatterns,
    globalState: layers.globalState,
    projectState: layers.projectState,
    projectAvailable: layers.projectAvailable,
    revision: layers.revision,
  };
  if (!patterns.length) return { models: [], scopeState: "unconfigured", ...view };
  try {
    const catalog = await loadCatalog();
    const models = await resolveModels(patterns, catalog.models);
    return {
      models,
      scopeState: scopedModelsScopeState(patterns, models),
      ...view,
      ...(catalog.rpcRunning === undefined ? {} : { rpcRunning: catalog.rpcRunning }),
    };
  } catch (error) {
    if (!tolerateRefreshFailure) throw error;
    const reason = String(error?.message || error || "").trim() || "unknown error";
    return { models: [], scopeState: "unknown", ...view, refreshError: `Saved, but the model list could not be refreshed: ${reason}` };
  }
}

/**
 * Classifies the `enabledModels` value of a parsed settings object.
 *
 * A value that is not a list of strings is reported as `invalid` rather than
 * silently read as "no scope", so the editor can tell the user to fix it. Its
 * string entries still count for the effective scope, as before.
 */
function layerFromSettings(settings) {
  if (!Object.prototype.hasOwnProperty.call(settings, SCOPED_MODELS_SETTINGS_KEY)) return { state: "ok", patterns: null };
  const value = settings[SCOPED_MODELS_SETTINGS_KEY];
  const isString = (entry) => typeof entry === "string";
  if (Array.isArray(value) && value.every(isString)) return { state: "ok", patterns: value };
  return { state: "invalid", patterns: Array.isArray(value) ? value.filter(isString) : null };
}

async function readSettingsText(file) {
  let info;
  try {
    // stat follows links: Pi reads through them, and only regular files are safe
    // to read without blocking (a FIFO or device would never finish).
    info = await stat(file);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return { state: "missing", text: undefined };
    return { state: "unreadable", text: undefined };
  }
  if (!info.isFile() || info.size > SETTINGS_FILE_SIZE_LIMIT_BYTES) return { state: "unreadable", text: undefined };
  try {
    return { state: "present", text: await readFile(file, "utf8"), info };
  } catch (error) {
    if (error?.code === "ENOENT") return { state: "missing", text: undefined };
    return { state: "unreadable", text: undefined };
  }
}

function parseSettingsText(text) {
  try {
    const parsed = JSON.parse(text);
    return isPlainObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads one settings file once and keeps the raw text and parsed object, so a
 * save can check the revision, merge and detect later changes against the same
 * snapshot. `state` and `patterns` alone feed the revision.
 */
async function readLayerSnapshot(file) {
  if (!file) return { state: "unavailable", patterns: null };
  const { state, text, info } = await readSettingsText(file);
  if (state !== "present") return { state, patterns: null };
  const parsed = parseSettingsText(text);
  if (!parsed) return { state: "malformed", patterns: null, text, info };
  return { ...layerFromSettings(parsed), text, info, parsed };
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function revisionFor(projectKey, globalLayer, projectLayer) {
  const material = JSON.stringify({
    project: projectKey,
    global: [globalLayer.state, globalLayer.patterns],
    projectLayer: [projectLayer.state, projectLayer.patterns],
  });
  return `sm1-${sha256(material).slice(0, 32)}`;
}

function backupTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

export async function replaceUnchangedSettings(source, target, expectedText, {
  renameFile = rename, retryBusy = process.platform === "win32",
} = {}) {
  let lastError;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    // An external editor can save during the backoff without taking Pi's lock.
    const currentText = await readFile(target, "utf8").catch((error) => {
      if (error?.code === "ENOENT") return undefined;
      throw error;
    });
    if (currentText !== expectedText) throw scopedModelsError(409, "The settings file changed while saving. Reload and try again.", "CONFLICT");
    try {
      await renameFile(source, target);
      return;
    } catch (error) {
      lastError = error;
      if (!retryBusy || !WINDOWS_RENAME_RETRY_CODES.has(error?.code)) throw error;
      await delay(25 * (attempt + 1));
    }
  }
  throw lastError;
}

async function syncDirectoryBestEffort(directory) {
  let handle;
  try {
    handle = await open(directory, "r");
    await handle.sync();
  } catch {
    // Directory fsync is unsupported on Windows and some filesystems.
  } finally {
    await handle?.close().catch(() => {});
  }
}

async function lstatOrNull(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Holds Pi's proper-lockfile-compatible lock on `file` while `operation` runs.
 *
 * Pi locks the unresolved settings path and gives up after about 200 ms, so
 * callers keep the operation short. A lock directory left behind by a crashed
 * process is reclaimed after the same 10 second staleness window Pi uses.
 */
export async function withPiSettingsFileLock(file, operation, { timeoutMs = PI_LOCK_TIMEOUT_MS } = {}) {
  const lockDirectory = `${file}.lock`;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await mkdir(lockDirectory);
      break;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
    }
    const info = await stat(lockDirectory).catch(() => null);
    if (info && Date.now() - info.mtimeMs > PI_LOCK_STALE_MS) {
      // rmdir only removes an empty directory, so files someone left inside the
      // lock survive; when removal fails, wait and honour the deadline below.
      const removed = await rmdir(lockDirectory).then(() => true, () => false);
      if (removed) continue;
    }
    if (Date.now() >= deadline) {
      throw scopedModelsError(503, "The Pi settings file is busy. Try saving again.", "SETTINGS_LOCKED");
    }
    await delay(PI_LOCK_RETRY_MS);
  }
  try {
    return await operation();
  } finally {
    await rmdir(lockDirectory).catch(() => {});
  }
}

/**
 * Creates the settings accessor for one Pi agent directory.
 *
 * @param {object} options
 * @param {string} options.agentDir Pi agent directory that holds global `settings.json`.
 * @param {string} options.backupRoot Private directory for timestamped backups.
 * @param {() => Date} [options.now] Clock used for backup names.
 */
export function createScopedModelsSettings({ agentDir, backupRoot, now = () => new Date() }) {
  if (!agentDir) throw new Error("createScopedModelsSettings requires agentDir");
  if (!backupRoot) throw new Error("createScopedModelsSettings requires backupRoot");
  const resolvedAgentDir = path.resolve(agentDir);
  const resolvedBackupRoot = path.resolve(backupRoot);
  const globalFile = path.join(resolvedAgentDir, "settings.json");
  const writeQueues = new Map();

  function projectFileFor(cwd) {
    return path.join(path.resolve(cwd), ".pi", "settings.json");
  }

  /**
   * Reads both saved layers for a workspace.
   *
   * `projectCwd` is the project folder, or empty when the target has no
   * project (a No Project draft or conversation); the project layer is then
   * reported as unavailable instead of being read from another folder.
   */
  async function readLayers(projectCwd) {
    const projectKey = projectCwd ? path.resolve(projectCwd) : "";
    const [globalLayer, projectLayer] = await Promise.all([
      readLayerSnapshot(globalFile),
      readLayerSnapshot(projectKey ? projectFileFor(projectKey) : ""),
    ]);
    return {
      globalPatterns: globalLayer.patterns,
      projectPatterns: projectLayer.patterns,
      globalState: globalLayer.state,
      projectState: projectLayer.state,
      projectAvailable: Boolean(projectKey),
      revision: revisionFor(projectKey, globalLayer, projectLayer),
    };
  }

  async function resolveProjectWritePath(projectCwd) {
    const root = await realpath(path.resolve(projectCwd)).catch(() => null);
    if (!root) throw scopedModelsError(400, "The project folder no longer exists.");
    const configDir = path.join(root, ".pi");
    let configInfo = await lstatOrNull(configDir);
    let createdConfigDir = null;
    if (!configInfo) {
      await mkdir(configDir).then(() => { createdConfigDir = configDir; }, (error) => {
        if (error?.code !== "EEXIST") throw error;
      });
      configInfo = await lstatOrNull(configDir);
    }
    // A cloned repository controls its own `.pi` entries; following a link here
    // could overwrite a file outside the project.
    if (!configInfo || configInfo.isSymbolicLink() || !configInfo.isDirectory()) {
      throw scopedModelsError(409, "The project .pi folder is a link or not a folder; edit its settings manually.", "UNSAFE_TARGET");
    }
    const file = path.join(configDir, "settings.json");
    const fileInfo = await lstatOrNull(file);
    if (fileInfo && (fileInfo.isSymbolicLink() || !fileInfo.isFile())) {
      throw scopedModelsError(409, "The project settings file is a link or not a regular file; edit it manually.", "UNSAFE_TARGET");
    }
    return { lockFile: file, writeFile: file, newFileMode: 0o644, createdConfigDir };
  }

  async function resolveGlobalWritePath() {
    await mkdir(resolvedAgentDir, { recursive: true, mode: 0o700 });
    const fileInfo = await lstatOrNull(globalFile);
    if (!fileInfo) return { lockFile: globalFile, writeFile: globalFile, newFileMode: 0o600 };
    if (fileInfo.isSymbolicLink()) {
      // The global file is often a dotfiles link. Replace the linked file in
      // place so the link survives, but only when it points at a regular file.
      const linked = await realpath(globalFile).catch(() => null);
      const linkedInfo = linked ? await stat(linked).catch(() => null) : null;
      if (!linkedInfo?.isFile()) {
        throw scopedModelsError(409, "The global Pi settings link does not point to a regular file; edit it manually.", "UNSAFE_TARGET");
      }
      return { lockFile: globalFile, writeFile: linked, newFileMode: 0o600 };
    }
    if (!fileInfo.isFile()) {
      throw scopedModelsError(409, "The global Pi settings path is not a regular file; edit it manually.", "UNSAFE_TARGET");
    }
    return { lockFile: globalFile, writeFile: globalFile, newFileMode: 0o600 };
  }

  function backupDirectoryFor(target, lockFile) {
    return path.join(resolvedBackupRoot, `${target}-${sha256(path.resolve(lockFile)).slice(0, 16)}`);
  }

  async function writeBackup(target, lockFile, text) {
    const directory = backupDirectoryFor(target, lockFile);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // Records which settings file the hashed folder belongs to, for manual recovery.
    const sourceRecord = path.join(directory, "source.json");
    if (!await lstatOrNull(sourceRecord)) {
      await writeExclusive(sourceRecord, `${JSON.stringify({ target, path: path.resolve(lockFile) }, null, 2)}\n`, 0o600).catch((error) => {
        if (error?.code !== "EEXIST") throw error;
      });
    }
    const stamp = backupTimestamp(now());
    const stampName = `${SCOPED_MODELS_BACKUP_PREFIX}${stamp}`;
    // Start after the highest name already used in this second: a free lower
    // name was pruned, and reusing it would sort the new backup as the oldest.
    let firstAttempt = 0;
    for (const name of await readdir(directory)) {
      if (name === stampName) firstAttempt = Math.max(firstAttempt, 1);
      const match = name.startsWith(`${stampName}-`) ? /^\d{3}$/.exec(name.slice(stampName.length + 1)) : null;
      if (match) firstAttempt = Math.max(firstAttempt, Number(match[0]) + 1);
    }
    let backupFile;
    for (let attempt = firstAttempt; attempt < 1_000; attempt += 1) {
      const suffix = attempt === 0 ? "" : `-${String(attempt).padStart(3, "0")}`;
      const candidate = path.join(directory, `${stampName}${suffix}`);
      try {
        await writeExclusive(candidate, text, 0o600);
        backupFile = candidate;
        break;
      } catch (error) {
        if (error?.code !== "EEXIST") throw error;
      }
    }
    if (!backupFile) throw scopedModelsError(500, "Could not create a settings backup.");
    const backups = (await readdir(directory))
      .filter((name) => name.startsWith(SCOPED_MODELS_BACKUP_PREFIX))
      .sort();
    for (const name of backups.slice(0, Math.max(0, backups.length - SCOPED_MODELS_BACKUP_LIMIT))) {
      await rm(path.join(directory, name), { force: true });
    }
    return backupFile;
  }

  async function writeExclusive(file, text, mode) {
    let handle;
    try {
      handle = await open(file, "wx", mode);
      await handle.writeFile(text, "utf8");
      await handle.sync();
    } finally {
      await handle?.close().catch(() => {});
    }
  }

  /**
   * Replaces `file` with `text` unless its content differs from
   * `expectedText` (`undefined` means the file must still be missing). Editors
   * other than Pi do not take Pi's lock, and an edit can keep the size and
   * modification time, so the content itself is compared.
   */
  async function replaceAtomically(file, text, mode, expectedText) {
    const temporaryFile = path.join(
      path.dirname(file),
      `.${path.basename(file)}.webui-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`,
    );
    try {
      await writeExclusive(temporaryFile, text, mode);
      await replaceUnchangedSettings(temporaryFile, file, expectedText);
      await syncDirectoryBestEffort(path.dirname(file));
    } finally {
      await rm(temporaryFile, { force: true }).catch(() => {});
    }
  }

  async function serialized(key, operation) {
    const previous = writeQueues.get(key) || Promise.resolve();
    const run = previous.catch(() => {}).then(operation);
    const tail = run.catch(() => {});
    writeQueues.set(key, tail);
    try {
      return await run;
    } finally {
      if (writeQueues.get(key) === tail) writeQueues.delete(key);
    }
  }

  /**
   * Saves one layer's `enabledModels`.
   *
   * `patterns: null` removes the key. An empty global list also removes the key,
   * because Pi treats both as "all models"; an empty project list is written
   * explicitly so it masks the global list. Throws 409 when `revision` no longer
   * matches the saved layers (code CONFLICT), the target file is not a JSON
   * object or its `enabledModels` is not a list of strings (code MALFORMED), or
   * the target is unsafe (code UNSAFE_TARGET).
   *
   * @returns {Promise<{ changed: boolean, backupFile: string | null }>}
   */
  async function writeLayer({ projectCwd, target: rawTarget, patterns: rawPatterns, revision }) {
    const target = normalizeScopedModelsTarget(rawTarget);
    const patterns = normalizeScopedModelPatternsInput(rawPatterns);
    if (typeof revision !== "string" || !revision) throw scopedModelsError(400, "revision is required");
    if (target === "project" && !projectCwd) {
      throw scopedModelsError(400, "This conversation has no project. Save the model scope to Global instead.");
    }
    const nextValue = target === "global" && patterns?.length === 0 ? null : patterns;

    const location = target === "global" ? await resolveGlobalWritePath() : await resolveProjectWritePath(projectCwd);

    async function saveUnderLock() {
      // One read per file: the revision check, the merge and the final
      // unchanged-content check all use this snapshot, so a change made between
      // them is a conflict instead of being absorbed and overwritten.
      const projectKey = projectCwd ? path.resolve(projectCwd) : "";
      const otherFile = target === "global" ? (projectKey ? projectFileFor(projectKey) : "") : globalFile;
      const [snapshot, otherLayer] = await Promise.all([readLayerSnapshot(location.writeFile), readLayerSnapshot(otherFile)]);
      const currentRevision = target === "global"
        ? revisionFor(projectKey, snapshot, otherLayer)
        : revisionFor(projectKey, otherLayer, snapshot);
      if (currentRevision !== revision) {
        throw scopedModelsError(409, "The saved model scope changed since it was loaded. Reload and try again.", "CONFLICT");
      }
      if (snapshot.state === "unreadable") {
        throw scopedModelsError(409, `The ${target} Pi settings file cannot be read or edited safely from Web UI; edit it manually.`, "UNSAFE_TARGET");
      }
      if (snapshot.state === "malformed") {
        throw scopedModelsError(409, `The ${target} Pi settings file is not a valid JSON object. Fix it before saving from Web UI.`, "MALFORMED");
      }
      if (snapshot.state === "invalid") {
        throw scopedModelsError(
          409,
          `The ${target} Pi settings file has an "${SCOPED_MODELS_SETTINGS_KEY}" value that is not a list of model patterns. Fix or remove it before saving from Web UI.`,
          "MALFORMED",
        );
      }
      const text = snapshot.text;
      const before = snapshot.info;
      const current = snapshot.parsed || {};
      const hasKey = Object.prototype.hasOwnProperty.call(current, SCOPED_MODELS_SETTINGS_KEY);
      if (nextValue === null ? !hasKey : JSON.stringify(current[SCOPED_MODELS_SETTINGS_KEY]) === JSON.stringify(nextValue)) {
        return { changed: false, backupFile: null };
      }
      const next = { ...current };
      if (nextValue === null) delete next[SCOPED_MODELS_SETTINGS_KEY];
      else next[SCOPED_MODELS_SETTINGS_KEY] = nextValue;
      const trailingNewline = text === undefined || text.endsWith("\n") ? "\n" : "";
      const nextText = `${JSON.stringify(next, null, 2)}${trailingNewline}`;
      const backupFile = text === undefined ? null : await writeBackup(target, location.lockFile, text);
      const mode = before ? before.mode & 0o777 : location.newFileMode;
      await replaceAtomically(location.writeFile, nextText, mode, text);
      return { changed: true, backupFile };
    }

    let saved = false;
    try {
      const result = await serialized(path.resolve(location.lockFile), () => withPiSettingsFileLock(location.lockFile, saveUnderLock));
      saved = result.changed;
      return result;
    } finally {
      // Do not leave an empty `.pi` folder in the project after a refused save.
      if (!saved && location.createdConfigDir) await rmdir(location.createdConfigDir).catch(() => {});
    }
  }

  return {
    globalFile,
    projectFileFor,
    backupDirectoryFor,
    readLayers,
    writeLayer,
  };
}
