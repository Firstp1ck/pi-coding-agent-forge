import {
  constants as fsConstants,
  lstat as lstatCb,
  readdir as readdirCb,
  realpath as realpathCb,
  stat as statCb,
} from "node:fs";
import { lstat, open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createHash, hash as cryptoHash } from "node:crypto";
import { normalizeSessionFilePath, sessionPathKey } from "../session-actions.mjs";

const SCAN_CONCURRENCY = 16;
const DISCOVER_CONCURRENCY = 64;
const DISCOVER_DIR_CONCURRENCY = 32;
export const FOLDER_CHECK_CONCURRENCY = 64;
const IO_BUFFER_SIZE = 512 * 1024;
const HEADER_READ_BYTES = 64 * 1024;
const MAX_CACHE_ENTRIES = 16_384;
const RACY_STAT_WINDOW_NS = 25_000_000n;
const READ_NOFOLLOW_FLAGS = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
const LSTAT_BIGINT_OPTIONS = { bigint: true };
const READDIR_WITH_TYPES_OPTIONS = { withFileTypes: true };
const IS_WIN32 = process.platform === "win32";
const PATH_SEP = path.sep;
const nativeRealpathCb = realpathCb.native || realpathCb;
const nameCollator = new Intl.Collator();
const sha256Base64Url = typeof cryptoHash === "function"
  ? (input) => cryptoHash("sha256", input, "base64url")
  : (input) => createHash("sha256").update(input).digest("base64url");

function scannedPathKey(file) {
  return IS_WIN32 ? file.toLowerCase() : file;
}

export function canonicalRootPrefix(canonicalRoot) {
  const base = IS_WIN32 ? canonicalRoot.toLowerCase() : canonicalRoot;
  return base.endsWith(PATH_SEP) ? base : `${base}${PATH_SEP}`;
}

/**
 * Verify that an already-canonical absolute path sits strictly inside
 * `rootPrefix` at exactly `expectedDepth` segments (1 for flat, 2 for
 * per-project), without per-path `path.relative` or `split` allocations.
 */
export function isCanonicalPathAtDepth(rootPrefix, candidatePath, expectedDepth) {
  const normalized = IS_WIN32 ? candidatePath.toLowerCase() : candidatePath;
  if (!normalized.startsWith(rootPrefix)) return false;
  const start = rootPrefix.length;
  if (start >= normalized.length) return false;
  if (IS_WIN32 && normalized.indexOf("/", start) !== -1) return false;
  if (expectedDepth === 1) {
    if (normalized.indexOf(PATH_SEP, start) !== -1) return false;
    const seg = normalized.slice(start);
    return seg !== "." && !seg.startsWith("..");
  }
  const sepIdx = normalized.indexOf(PATH_SEP, start);
  if (sepIdx <= start || sepIdx + 1 >= normalized.length) return false;
  if (normalized.indexOf(PATH_SEP, sepIdx + 1) !== -1) return false;
  const seg0 = normalized.slice(start, sepIdx);
  if (seg0 === "." || seg0.startsWith("..")) return false;
  const seg1 = normalized.slice(sepIdx + 1);
  return seg1 !== "." && seg1 !== "..";
}

function relativeSegmentsIfInside(baseDir, candidatePath) {
  const rel = IS_WIN32
    ? path.relative(baseDir.toLowerCase(), candidatePath.toLowerCase())
    : path.relative(baseDir, candidatePath);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const parts = rel.split(PATH_SEP).filter(Boolean);
  return parts.length ? parts : null;
}

function isDanglingSymlinkError(error) {
  return error?.code === "ENOENT" || error?.code === "ENOTDIR" || error?.code === "ELOOP";
}

async function mapConcurrent(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index]);
    }
  }));
  return results;
}

/**
 * Run callback-style I/O over `items` with a fixed concurrency cap and no
 * per-item Promise allocation. Stops dispatching new items if `isStale()`
 * becomes true and resolves once all in-flight callbacks finish.
 */
function runCallbackPool(items, limit, isStale, startItem) {
  const total = items.length;
  if (total === 0) return Promise.resolve();
  const maxActive = Math.min(limit, total);
  return new Promise((resolve) => {
    let next = 0;
    let active = 0;
    let settled = false;
    let pumping = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const onItemDone = () => {
      active -= 1;
      pump();
    };
    const pump = () => {
      if (pumping) return;
      pumping = true;
      try {
        while (active < maxActive && next < total) {
          if (isStale?.()) break;
          const index = next++;
          active += 1;
          startItem(items[index], index, onItemDone);
        }
      } finally {
        pumping = false;
      }
      if (active === 0) finish();
    };
    pump();
  });
}

function pickDirStampStats(stats) {
  return {
    dev: stats.dev,
    ino: stats.ino,
    mode: stats.mode,
    nlink: stats.nlink,
    size: stats.size,
    mtimeNs: stats.mtimeNs,
    ctimeNs: stats.ctimeNs,
  };
}

function matchesDirStampStats(a, b) {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.mode === b.mode &&
    a.nlink === b.nlink &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  );
}

function isDirStatStable(stats, stableBefore) {
  return stats.mtimeNs < stableBefore && stats.ctimeNs < stableBefore;
}

function isMatchingDirectory(expectedStats, currentStats) {
  return (
    !currentStats.isSymbolicLink() &&
    currentStats.isDirectory() &&
    matchesDirStampStats(expectedStats, currentStats)
  );
}

/**
 * Re-verify directory identity and version stamps captured before discovery
 * so a warmed catalog handoff is rejected when the root, any scanned project
 * directory (including empty ones), or their entries changed or checks fail.
 */
export async function verifySessionHistoryDiscoveryStamp(stamp, hooks) {
  if (
    !stamp ||
    typeof stamp.configuredRoot !== "string" ||
    !stamp.configuredRoot ||
    typeof stamp.canonicalRoot !== "string" ||
    !stamp.canonicalRoot ||
    !stamp.rootStats ||
    !Array.isArray(stamp.projectDirs)
  ) {
    return false;
  }
  try {
    if (hooks?.onBeforeWarmCheck) {
      await hooks.onBeforeWarmCheck(stamp);
    }
    const currentCanonicalRoot = await realpath(stamp.configuredRoot);
    if (currentCanonicalRoot !== stamp.canonicalRoot) {
      return false;
    }
    const currentRootStats = await lstat(currentCanonicalRoot, { bigint: true });
    if (!isMatchingDirectory(stamp.rootStats, currentRootStats)) {
      return false;
    }
    if (stamp.projectDirs.length > 0) {
      let fresh = true;
      await mapConcurrent(stamp.projectDirs, DISCOVER_DIR_CONCURRENCY, async ({ path: dirPath, stats }) => {
        if (!fresh) return;
        try {
          const current = await lstat(dirPath, { bigint: true });
          if (!isMatchingDirectory(stats, current)) {
            fresh = false;
          }
        } catch {
          fresh = false;
        }
      });
      if (!fresh) return false;
    }
    if (hooks?.onAfterWarmCheck) {
      await hooks.onAfterWarmCheck(stamp);
    }
    return true;
  } catch {
    return false;
  }
}

async function discover(root, flat, { configuredRoot = root, stableBefore = 0n, captureStamp = false, isStale } = {}) {
  let complete = true;
  let rootStats = null;
  let stampReusable = captureStamp;
  const projectDirStamps = captureStamp ? [] : null;
  if (captureStamp) {
    // Capture root identity/version before enumerating so changes during or
    // after readdir invalidate any cached warm handoff.
    try {
      rootStats = await lstat(root, LSTAT_BIGINT_OPTIONS);
    } catch {
      return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
    }
    if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
      return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
    }
    if (!isDirStatStable(rootStats, stableBefore)) {
      stampReusable = false;
    }
  }
  let rootEntries;
  try {
    rootEntries = await readdir(root, READDIR_WITH_TYPES_OPTIONS);
  } catch {
    return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
  }
  if (isStale?.()) {
    return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
  }

  const rootPrefix = canonicalRootPrefix(root);
  const expectedDepth = flat ? 1 : 2;
  const fileEntries = [];

  if (flat) {
    const dirPrefix = root.endsWith(PATH_SEP) ? root : `${root}${PATH_SEP}`;
    for (const entry of rootEntries) {
      if (entry.name.endsWith(".jsonl") && (entry.isFile() || entry.isSymbolicLink())) {
        fileEntries.push({ fullPath: `${dirPrefix}${entry.name}`, name: entry.name, isLink: entry.isSymbolicLink() });
      }
    }
  } else {
    const rootJoinPrefix = root.endsWith(PATH_SEP) ? root : `${root}${PATH_SEP}`;
    const projects = [];
    for (const entry of rootEntries) {
      if (entry.isDirectory() || entry.isSymbolicLink()) projects.push(entry);
    }
    const resolvedDirs = new Array(projects.length);
    await runCallbackPool(projects, DISCOVER_DIR_CONCURRENCY, isStale, (entry, index, done) => {
      const isLink = entry.isSymbolicLink();
      nativeRealpathCb(`${rootJoinPrefix}${entry.name}`, (error, resolved) => {
        if (error) {
          if (!(isLink && isDanglingSymlinkError(error))) complete = false;
        } else if (isCanonicalPathAtDepth(rootPrefix, resolved, 1)) {
          resolvedDirs[index] = { dir: resolved, fromSymlink: isLink };
        }
        done();
      });
    });
    if (isStale?.()) {
      return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
    }
    const dedupedDirs = new Map();
    for (const item of resolvedDirs) {
      if (!item) continue;
      const prev = dedupedDirs.get(item.dir);
      if (!prev || (prev.fromSymlink && !item.fromSymlink)) {
        dedupedDirs.set(item.dir, item);
      }
    }
    const dedupedDirList = [...dedupedDirs.values()];
    const dirFileLists = new Array(dedupedDirList.length);
    await runCallbackPool(dedupedDirList, DISCOVER_DIR_CONCURRENCY, isStale, ({ dir, fromSymlink }, index, done) => {
      const readDirEntries = () => {
        readdirCb(dir, READDIR_WITH_TYPES_OPTIONS, (error, entries) => {
          if (error) {
            if (!(fromSymlink && error.code === "ENOTDIR")) complete = false;
          } else {
            const dirPrefix = dir.endsWith(PATH_SEP) ? dir : `${dir}${PATH_SEP}`;
            const matched = [];
            for (let i = 0; i < entries.length; i += 1) {
              const entry = entries[i];
              if (entry.name.endsWith(".jsonl") && (entry.isFile() || entry.isSymbolicLink())) {
                matched.push({ fullPath: `${dirPrefix}${entry.name}`, name: entry.name, isLink: entry.isSymbolicLink() });
              }
            }
            dirFileLists[index] = matched;
          }
          done();
        });
      };
      if (!captureStamp) {
        readDirEntries();
        return;
      }
      lstatCb(dir, LSTAT_BIGINT_OPTIONS, (statError, dirStats) => {
        if (statError) {
          complete = false;
          done();
          return;
        }
        if (dirStats.isSymbolicLink()) {
          complete = false;
          done();
          return;
        }
        if (!dirStats.isDirectory()) {
          // A symlink at depth 1 targeting a regular file inside root is
          // skipped without marking the scan incomplete, matching ENOTDIR below.
          if (!fromSymlink) complete = false;
          done();
          return;
        }
        if (!isDirStatStable(dirStats, stableBefore)) {
          stampReusable = false;
        }
        projectDirStamps.push({ path: dir, stats: pickDirStampStats(dirStats) });
        readDirEntries();
      });
    });
    if (isStale?.()) {
      return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
    }
    for (const list of dirFileLists) {
      if (!list) continue;
      for (const item of list) fileEntries.push(item);
    }
  }

  const candidates = new Array(fileEntries.length);
  await runCallbackPool(fileEntries, DISCOVER_CONCURRENCY, isStale, ({ fullPath, name, isLink }, index, done) => {
    nativeRealpathCb(fullPath, (rpError, file) => {
      if (rpError) {
        if (!(isLink && isDanglingSymlinkError(rpError))) complete = false;
        done();
        return;
      }
      if (!isCanonicalPathAtDepth(rootPrefix, file, expectedDepth) || !file.endsWith(".jsonl")) {
        done();
        return;
      }
      lstatCb(file, LSTAT_BIGINT_OPTIONS, (statError, stats) => {
        if (statError) {
          if (!(isLink && isDanglingSymlinkError(statError))) complete = false;
        } else if (stats.isSymbolicLink()) {
          complete = false;
        } else if (stats.isFile()) {
          candidates[index] = { file, name, stats };
        }
        done();
      });
    });
  });
  if (isStale?.()) {
    return { candidates: [], seenPaths: new Set(), complete: false, discoveryStamp: null };
  }

  const valid = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const item = candidates[i];
    if (item) valid.push(item);
  }
  // Match Pi's tie order before the stable sort by conversation activity.
  valid.sort((a, b) => {
    if (!flat && a.stats.mtimeNs !== b.stats.mtimeNs) {
      return b.stats.mtimeNs > a.stats.mtimeNs ? 1 : -1;
    }
    return nameCollator.compare(b.name, a.name);
  });
  const deduped = [];
  const seen = new Set();
  for (let i = 0; i < valid.length; i += 1) {
    const item = valid[i];
    if (seen.has(item.file)) continue;
    seen.add(item.file);
    deduped.push(item);
  }
  const discoveryStamp = captureStamp && complete && stampReusable
    ? {
        configuredRoot,
        canonicalRoot: root,
        flat,
        rootStats: pickDirStampStats(rootStats),
        projectDirs: projectDirStamps,
      }
    : null;
  return { candidates: deduped, seenPaths: seen, complete, discoveryStamp };
}

function applyLine(state, bytes) {
  let entry;
  try { entry = JSON.parse(bytes.toString("utf8")); }
  catch { return; } // Pi ignores malformed and partially appended JSONL records.
  if (!entry) return;
  if (!state.header) {
    if (entry.type !== "session" || typeof entry.id !== "string" || !entry.id ||
        typeof entry.cwd !== "string" || !path.isAbsolute(entry.cwd)) throw new Error("Invalid session header");
    state.header = entry;
    return;
  }
  if (entry.type === "session_info") state.name = entry.name?.trim();
  if (entry.type !== "message") return;
  const { role, content, timestamp } = entry.message;
  if ((role !== "user" && role !== "assistant") || !("content" in entry.message)) return;
  const time = typeof timestamp === "number" ? timestamp : new Date(entry.timestamp).getTime();
  if (time > state.activity) state.activity = time;
  const text = typeof content === "string" ? content : content.filter(block => block.type === "text").map(block => block.text).join(" ");
  if (role === "user") {
    if (!state.firstMessage) state.firstMessage = text;
    if (!state.hasMessages && text.trim()) state.hasMessages = true;
  }
}

// Only skip compact Pi records that cannot affect title, activity, or validity.
// A later duplicate key or unicode escape could override type or role; any
// ambiguous suffix falls back to JSON.parse.
const skippablePrefix = /^\{"type":(?:"(?:custom|custom_message|compaction|branch_summary|model_change|thinking_level_change|label|context_edit)",|"message",(?:"(?:id|parentId|timestamp)":(?:"[\w.:+-]+"|null),)*"message":\{"role":"(?:toolResult|system|bashExecution)",)/;
const overrideKey = /"role"|"message"|"session_info"|\\u00[4567]/;
const OVERLAP_BYTES = 16; // Longer than the longest token in overrideKey.
const FAST_SKIP_MIN_BYTES = 256;

async function readMetadata(handle, { file, stats }, buffer, isFolderMissing) {
  const state = { activity: 0 };
  let offset = 0;
  let lineStart = 0;
  let skipping = false;
  let tail = "";
  let headerChecked = false;
  // Stop at the size observed during discovery even if Pi is still appending.
  const size = Number(stats.size);
  while (offset < size) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
    if (!bytesRead) return { kind: "short_read" };
    const chunk = buffer.subarray(0, bytesRead);
    let start = 0;
    while (start < bytesRead) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? bytesRead : newline;
      const part = chunk.subarray(start, end);
      const continued = offset + start > lineStart;
      if (!continued && state.header && part.length >= FAST_SKIP_MIN_BYTES) {
        const prefix = skippablePrefix.exec(part.toString("latin1", 0, Math.min(part.length, 512)));
        skipping = Boolean(prefix);
        tail = "";
        if (skipping) start += prefix[0].length;
      }
      if (skipping) {
        const segment = chunk.subarray(start, end);
        const edge = tail + segment.toString("latin1", 0, OVERLAP_BYTES);
        if (overrideKey.test(edge)) {
          skipping = false;
        } else {
          // A closing JSON suffix (`"}]}}`) puts quotes in the final bytes even
          // when the payload itself (plain text / base64) has none.
          const tailWindow = 64;
          const bodyEnd = segment.length > tailWindow ? segment.length - tailWindow : 0;
          const body = bodyEnd ? segment.subarray(0, bodyEnd) : null;
          const bodyClean = !body || (!body.includes(0x22) && !body.includes(0x5c));
          if (bodyClean) {
            const suffix = segment.subarray(Math.max(0, bodyEnd - OVERLAP_BYTES));
            if ((suffix.includes(0x22) || suffix.includes(0x5c)) && overrideKey.test(suffix.toString("latin1"))) skipping = false;
          } else if (overrideKey.test(segment.toString("latin1"))) {
            skipping = false;
          }
        }
        tail = (tail + segment.subarray(-OVERLAP_BYTES).toString("latin1")).slice(-OVERLAP_BYTES);
      }
      if (newline >= 0 || offset + end === size) {
        if (!skipping && !continued && part.length) {
          try { applyLine(state, part); }
          catch { return { kind: "invalid" }; }
        }
        if (!skipping && continued) {
          const line = Buffer.allocUnsafe(offset + end - lineStart);
          let filled = 0;
          while (filled < line.length) {
            const read = await handle.read(line, filled, line.length - filled, lineStart + filled);
            if (!read.bytesRead) return { kind: "short_read" };
            filled += read.bytesRead;
          }
          try { applyLine(state, line); }
          catch { return { kind: "invalid" }; }
        }
        if (state.header && !headerChecked) {
          headerChecked = true;
          if (isFolderMissing && await isFolderMissing(state.header.cwd)) {
            return { kind: "hidden", missingFolderCwd: state.header.cwd };
          }
        }
        skipping = false;
        tail = "";
        lineStart = offset + end + 1;
      }
      start = end + 1;
    }
    offset += bytesRead;
  }
  if (!state.header) return { kind: "invalid" };
  const { id, cwd, timestamp } = state.header;
  const created = new Date(timestamp);
  const headerTime = typeof timestamp === "string" ? created.getTime() : NaN;
  const fallbackMs = Math.round(Number(stats.mtimeNs) / 1e6);
  const modified = new Date(state.activity || (Number.isFinite(headerTime) ? headerTime : fallbackMs));
  const resolvedDate = [modified, created].find(date => Number.isFinite(date.getTime()));
  const sortTime = resolvedDate ? resolvedDate.getTime() : (Number.isFinite(fallbackMs) ? fallbackMs : 0);
  return {
    kind: "session",
    meta: {
      path: file, id, cwd,
      hasMessages: Boolean(state.hasMessages),
      title: (state.name || state.firstMessage || "(no messages)").replace(/\s+/g, " ").trim().slice(0, 160),
      modified: resolvedDate?.toISOString(),
      sortTime,
    },
  };
}

/**
 * Opaque revision for one saved session file, derived from the same bigint
 * stat fields that decide cache validity (`dev`, `ino`, `size`, `mtimeNs`,
 * `ctimeNs`). Any append, rewrite or replacement produces a different value.
 */
export function sessionFileRevision(stats) {
  if (!stats) return "";
  const input = `${stats.dev ?? ""}:${stats.ino ?? ""}:${stats.size ?? ""}:${stats.mtimeNs ?? ""}:${stats.ctimeNs ?? ""}`;
  return `r1.${sha256Base64Url(input).slice(0, 32)}`;
}

function matches(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
    a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

function isMissingFolderError(error) {
  return error?.code === "ENOENT" || error?.code === "ENOTDIR";
}

export async function sessionFolderMissing(cwd) {
  try {
    return !(await stat(cwd)).isDirectory();
  } catch (error) {
    // Permission and transient I/O failures do not establish that a folder is gone.
    return isMissingFolderError(error);
  }
}

function parseBoundedSessionHeader(buffer, bytesRead, totalSize) {
  const truncated = BigInt(bytesRead) < totalSize;
  const text = buffer.toString("utf8", 0, bytesRead);
  const lines = text.split("\n");
  if (truncated) lines.pop();
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry) continue;
    if (
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      entry.type !== "session" ||
      typeof entry.id !== "string" ||
      !entry.id ||
      typeof entry.cwd !== "string" ||
      !path.isAbsolute(entry.cwd)
    ) {
      return null;
    }
    return entry;
  }
  return null;
}

/**
 * Validate a single saved conversation target against the scanner's exact
 * discovery and identity rules without performing a full directory scan.
 *
 * Enforces canonical root confinement, flat vs per-project directory depth,
 * `.jsonl` suffix, regular non-symlink target, pre/post handle and path stat
 * identity, bounded 64 KiB header parsing with exact `sessionId` match, and
 * working folder availability.
 *
 * Returns `{ ok: true, status: "valid", path, key, id, cwd, revision, stats }`,
 * `{ ok: false, status: "hidden", reason: "missing_folder", path, key, id, cwd, revision }`,
 * `{ ok: false, status: "busy", reason: "mutating", path?, key }`,
 * or `{ ok: false, status: "unavailable", reason }`.
 */
export async function validateSavedSessionTarget({
  root,
  customDir,
  sessionPath,
  sessionId,
  cwd,
  reservations,
  hooks,
} = {}) {
  const unavailable = (reason) => ({ ok: false, status: "unavailable", reason });

  if (typeof sessionId !== "string" || !sessionId) {
    return unavailable("invalid_session_id");
  }
  if (cwd !== undefined && (typeof cwd !== "string" || !cwd || !path.isAbsolute(cwd))) {
    return unavailable("invalid_cwd");
  }
  const rawPath = typeof sessionPath === "string" ? sessionPath.trim() : "";
  if (!rawPath || rawPath.includes("\0") || !path.isAbsolute(rawPath)) {
    return unavailable("invalid_path");
  }
  if (rawPath.split(/[\\/]+/).includes("..")) {
    return unavailable("invalid_path");
  }
  const target = normalizeSessionFilePath(rawPath);
  if (!target || !target.endsWith(".jsonl")) {
    return unavailable("invalid_path");
  }

  const resolvedRoot = normalizeSessionFilePath(root);
  if (!resolvedRoot) {
    return unavailable("root_unavailable");
  }
  let canonicalRoot;
  try {
    canonicalRoot = await realpath(resolvedRoot);
    const rootStats = await stat(canonicalRoot);
    if (!rootStats.isDirectory()) return unavailable("root_unavailable");
  } catch {
    return unavailable("root_unavailable");
  }

  const flat = Boolean(customDir);
  const expectedDepth = flat ? 1 : 2;
  const lexicalCandidates = [];
  const lexicalFromCanonical = relativeSegmentsIfInside(canonicalRoot, target);
  if (lexicalFromCanonical) {
    lexicalCandidates.push({ base: canonicalRoot, parts: lexicalFromCanonical });
  }
  if (scannedPathKey(resolvedRoot) !== scannedPathKey(canonicalRoot)) {
    const lexicalFromConfigured = relativeSegmentsIfInside(resolvedRoot, target);
    if (lexicalFromConfigured) {
      lexicalCandidates.push({ base: resolvedRoot, parts: lexicalFromConfigured });
    }
  }
  if (!lexicalCandidates.length) {
    return unavailable("outside_root");
  }
  // When the configured root is a symlink inside the canonical root (e.g.
  // sessions/configured -> sessions), alias paths appear deeper relative to
  // canonicalRoot than resolvedRoot. Pick the base with the expected lexical
  // depth; canonical containment and realpath checks remain enforced below.
  const matched = lexicalCandidates.find((candidate) => candidate.parts.length === expectedDepth);
  if (!matched) {
    return unavailable("invalid_depth");
  }
  const { base: matchedBase, parts: lexicalParts } = matched;

  let expectedCanonicalParent = canonicalRoot;
  if (!flat) {
    const projectDirPath = path.join(matchedBase, lexicalParts[0]);
    let projectLinkStats;
    try {
      projectLinkStats = await lstat(projectDirPath);
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return unavailable("missing");
      return unavailable("io_error");
    }
    if (!projectLinkStats.isDirectory() && !projectLinkStats.isSymbolicLink()) {
      return unavailable("invalid_depth");
    }
    let canonicalProjectDir;
    try {
      canonicalProjectDir = await realpath(projectDirPath);
      const projectStats = await stat(canonicalProjectDir);
      if (!projectStats.isDirectory()) return unavailable("invalid_depth");
    } catch (error) {
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return unavailable("missing");
      return unavailable("io_error");
    }
    const projectRel = relativeSegmentsIfInside(canonicalRoot, canonicalProjectDir);
    if (!projectRel) return unavailable("outside_root");
    if (projectRel.length !== 1) return unavailable("invalid_depth");
    expectedCanonicalParent = canonicalProjectDir;
  }

  let linkStats;
  try {
    linkStats = await lstat(target, { bigint: true });
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return unavailable("missing");
    return unavailable("io_error");
  }
  if (linkStats.isSymbolicLink()) {
    return unavailable("symlink");
  }
  if (!linkStats.isFile()) {
    return unavailable("not_regular_file");
  }

  let canonicalTarget;
  try {
    canonicalTarget = await realpath(target);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return unavailable("missing");
    return unavailable("io_error");
  }
  if (!canonicalTarget.endsWith(".jsonl")) {
    return unavailable("invalid_path");
  }
  const canonicalParts = relativeSegmentsIfInside(canonicalRoot, canonicalTarget);
  if (!canonicalParts) {
    return unavailable("outside_root");
  }
  if (canonicalParts.length !== expectedDepth) {
    return unavailable("invalid_depth");
  }
  const expectedCanonicalTarget = path.join(expectedCanonicalParent, path.basename(target));
  if (scannedPathKey(canonicalTarget) !== scannedPathKey(expectedCanonicalTarget)) {
    return unavailable("outside_root");
  }

  const key = sessionPathKey(canonicalTarget);
  if (reservations?.isMutating(key)) {
    return { ok: false, status: "busy", reason: "mutating", path: canonicalTarget, key };
  }

  let handle;
  try {
    handle = await open(target, READ_NOFOLLOW_FLAGS);
  } catch (error) {
    if (error?.code === "ELOOP") return unavailable("symlink");
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return unavailable("missing");
    return unavailable("open_failed");
  }

  let afterHandle;
  let header;
  try {
    const beforeHandle = await handle.stat({ bigint: true });
    if (!beforeHandle.isFile() || !matches(linkStats, beforeHandle)) {
      return unavailable("changed");
    }
    if (hooks?.onBeforeRead) {
      await hooks.onBeforeRead(canonicalTarget, { handle, stats: beforeHandle });
    }
    const toRead = Number(beforeHandle.size < BigInt(HEADER_READ_BYTES) ? beforeHandle.size : BigInt(HEADER_READ_BYTES));
    const buffer = Buffer.allocUnsafe(toRead);
    let filled = 0;
    while (filled < toRead) {
      const { bytesRead } = await handle.read(buffer, filled, toRead - filled, filled);
      if (!bytesRead) return unavailable("short_read");
      filled += bytesRead;
    }
    header = parseBoundedSessionHeader(buffer, filled, beforeHandle.size);
    if (hooks?.onAfterRead) {
      await hooks.onAfterRead(canonicalTarget, { handle, stats: beforeHandle, header });
    }
    afterHandle = await handle.stat({ bigint: true });
    const afterPath = await lstat(target, { bigint: true }).catch(() => null);
    const afterCanonical = scannedPathKey(canonicalTarget) === scannedPathKey(target)
      ? afterPath
      : await lstat(canonicalTarget, { bigint: true }).catch(() => null);
    if (
      !afterHandle.isFile() ||
      !afterPath || afterPath.isSymbolicLink() || !afterPath.isFile() ||
      !afterCanonical || afterCanonical.isSymbolicLink() || !afterCanonical.isFile() ||
      !matches(beforeHandle, afterHandle) ||
      !matches(afterHandle, afterPath) ||
      !matches(afterHandle, afterCanonical)
    ) {
      return unavailable("changed");
    }
  } catch {
    return unavailable("io_error");
  } finally {
    await handle.close().catch(() => {});
  }

  if (!header) {
    return unavailable("invalid_header");
  }
  if (header.id !== sessionId) {
    return unavailable("id_mismatch");
  }
  if (cwd !== undefined && header.cwd !== cwd) {
    return unavailable("cwd_mismatch");
  }
  if (reservations?.isMutating(key)) {
    return { ok: false, status: "busy", reason: "mutating", path: canonicalTarget, key };
  }

  const revision = sessionFileRevision(afterHandle);
  if (await sessionFolderMissing(header.cwd)) {
    return {
      ok: false,
      status: "hidden",
      reason: "missing_folder",
      path: canonicalTarget,
      key,
      id: header.id,
      cwd: header.cwd,
      revision,
    };
  }

  return {
    ok: true,
    status: "valid",
    path: canonicalTarget,
    key,
    id: header.id,
    cwd: header.cwd,
    revision,
    stats: afterHandle,
  };
}

/**
 * Scan saved Pi sessions under `root`, reporting catalog completeness and
 * server-only hidden paths (sessions whose working folder is currently absent).
 *
 * Never clears or prunes unseen cache entries when discovery or any file read
 * is incomplete, preserves good cache entries on I/O or mid-read race failures,
 * and never caches interrupted reads as negative results.
 */
export async function scanSessionHistoryCatalog({
  root,
  customDir,
  cache,
  prepareCache,
  onFileScan,
  onCacheMutation,
  withRevision = false,
  isStale,
  hooks,
  checkFolder = sessionFolderMissing,
  onDiscoveryStamp,
}) {
  if (hooks?.onScanStart) {
    await hooks.onScanStart();
  }
  let directory;
  try {
    directory = await realpath(root);
  } catch {
    onDiscoveryStamp?.(null);
    return { sessions: [], complete: false, hiddenPaths: [] };
  }
  const stableBefore = BigInt(Date.now()) * 1_000_000n - RACY_STAT_WINDOW_NS;
  const discovery = await discover(directory, Boolean(customDir), {
    configuredRoot: root,
    stableBefore,
    captureStamp: Boolean(onDiscoveryStamp),
    isStale,
  });
  if (isStale?.()) {
    onDiscoveryStamp?.(null);
    return { sessions: [], complete: false, hiddenPaths: [] };
  }
  if (prepareCache) {
    await prepareCache();
    if (isStale?.()) {
      onDiscoveryStamp?.(null);
      return { sessions: [], complete: false, hiddenPaths: [] };
    }
  }
  const files = discovery.candidates;
  let scanComplete = discovery.complete;
  const hiddenPaths = new Set();
  const folderMissingPromises = new Map();
  const folderMissingResults = new Map();
  const isFolderMissing = (cwd) => {
    if (folderMissingResults.has(cwd)) return Promise.resolve(folderMissingResults.get(cwd));
    let pending = folderMissingPromises.get(cwd);
    if (!pending) {
      pending = Promise.resolve(checkFolder(cwd)).then((isMissing) => {
        const missing = Boolean(isMissing);
        folderMissingResults.set(cwd, missing);
        return missing;
      });
      folderMissingPromises.set(cwd, pending);
    }
    return pending;
  };
  const checkFoldersBatch = async (cwds) => {
    if (checkFolder === sessionFolderMissing) {
      await runCallbackPool(cwds, FOLDER_CHECK_CONCURRENCY, isStale, (cwd, _index, done) => {
        // Guard against synchronous path-validation throws (e.g. NUL bytes) so
        // warm scans match sessionFolderMissing and each pool item settles once.
        let completed = false;
        try {
          statCb(cwd, (error, stats) => {
            if (completed) return;
            completed = true;
            const missing = error ? isMissingFolderError(error) : !stats.isDirectory();
            folderMissingResults.set(cwd, missing);
            done();
          });
        } catch (error) {
          if (completed) return;
          completed = true;
          folderMissingResults.set(cwd, isMissingFolderError(error));
          done();
        }
      });
      return;
    }
    await mapConcurrent(cwds, FOLDER_CHECK_CONCURRENCY, isFolderMissing);
  };
  let cacheMutated = false;

  // Partition cached entries synchronously so warm scans avoid per-file async
  // worker overhead and verify all unique cwds in one bounded parallel pass.
  const entries = new Array(files.length);
  const cachedHidden = [];
  const toScan = [];
  const cachedCwds = new Set();
  let cachedKeyHits = 0;
  for (let i = 0; i < files.length; i += 1) {
    const candidate = files[i];
    const cached = cache?.get(candidate.file);
    if (cached !== undefined) cachedKeyHits += 1;
    if (cached && matches(cached.stats, candidate.stats)) {
      if (cached.meta === null) {
        entries[i] = null;
      } else if (cached.meta.missingFolderCwd) {
        cachedHidden.push({ index: i, candidate, missingFolderCwd: cached.meta.missingFolderCwd });
        cachedCwds.add(cached.meta.missingFolderCwd);
      } else {
        entries[i] = { meta: cached.meta, stats: candidate.stats, cached };
        cachedCwds.add(cached.meta.cwd);
      }
    } else {
      toScan.push({ index: i, candidate, cached });
    }
  }

  if (cachedCwds.size > 0) {
    await checkFoldersBatch([...cachedCwds]);
    if (isStale?.()) {
      onDiscoveryStamp?.(null);
      return { sessions: [], complete: false, hiddenPaths: [] };
    }
  }

  for (const item of cachedHidden) {
    if (folderMissingResults.get(item.missingFolderCwd)) {
      hiddenPaths.add(item.candidate.file);
      entries[item.index] = null;
    } else {
      // Folder returned; fall through and read the full file now.
      toScan.push({ index: item.index, candidate: item.candidate, cached: cache?.get(item.candidate.file) });
    }
  }

  if (toScan.length > 0) {
    const buffers = [];
    await mapConcurrent(toScan, SCAN_CONCURRENCY, async ({ index, candidate, cached }) => {
      if (isStale?.()) {
        entries[index] = null;
        return;
      }
      const { file, stats } = candidate;
      const scanCallbackResult = onFileScan?.(file);
      if (scanCallbackResult && typeof scanCallbackResult.then === "function") {
        await scanCallbackResult;
      }
      if (isStale?.()) {
        entries[index] = null;
        return;
      }
      const buffer = buffers.pop() || Buffer.allocUnsafe(IO_BUFFER_SIZE);
      let handle;
      try {
        handle = await open(file, READ_NOFOLLOW_FLAGS);
        const current = await handle.stat({ bigint: true });
        if (!current.isFile() || !matches(stats, current)) {
          scanComplete = false;
          entries[index] = null;
          return;
        }
        if (hooks?.onBeforeRead) {
          await hooks.onBeforeRead(file, { handle, stats: current });
        }
        const readResult = await readMetadata(handle, { file, stats: current }, buffer, isFolderMissing);
        if (readResult.kind === "short_read") {
          scanComplete = false;
          entries[index] = null;
          return;
        }
        if (hooks?.onAfterRead) {
          await hooks.onAfterRead(file, { handle, stats: current, readResult });
        }
        const afterHandle = await handle.stat({ bigint: true });
        const afterPath = await lstat(file, { bigint: true });
        if (
          !afterHandle.isFile() ||
          afterPath.isSymbolicLink() ||
          !afterPath.isFile() ||
          !matches(current, afterHandle) ||
          !matches(afterHandle, afterPath)
        ) {
          scanComplete = false;
          entries[index] = null;
          return;
        }
        const metaToCache = readResult.kind === "invalid"
          ? null
          : readResult.kind === "hidden"
            ? { missingFolderCwd: readResult.missingFolderCwd }
            : readResult.meta;
        let cacheRecord = null;
        // A same-size rewrite can share the original timestamp on a coarse clock.
        if (cache) {
          if (stats.mtimeNs < stableBefore && stats.ctimeNs < stableBefore) {
            cacheRecord = { stats, meta: metaToCache };
            cache.set(file, cacheRecord);
            cacheMutated = true;
          } else if (cached) {
            cache.delete(file);
            cacheMutated = true;
          }
        }
        if (readResult.kind === "invalid") {
          entries[index] = null;
          return;
        }
        if (readResult.kind === "hidden") {
          hiddenPaths.add(file);
          entries[index] = null;
          return;
        }
        entries[index] = { meta: readResult.meta, stats: afterHandle, cached: cacheRecord };
      } catch {
        scanComplete = false;
        entries[index] = null;
      } finally {
        await handle?.close().catch(() => {});
        buffers.push(buffer);
      }
    });
  }

  if (isStale?.()) {
    onDiscoveryStamp?.(null);
    return { sessions: [], complete: false, hiddenPaths: [] };
  }

  if (cache) {
    if (scanComplete && cache.size > 0 && !(toScan.length === 0 && cachedKeyHits === cache.size)) {
      const paths = discovery.seenPaths;
      for (const key of cache.keys()) {
        if (!paths.has(key)) {
          cache.delete(key);
          cacheMutated = true;
        }
      }
    }
    while (cache.size > MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value);
      cacheMutated = true;
    }
  }
  if (cacheMutated) onCacheMutation?.();
  // Scratch folders can disappear or return independently of cached JSONL files.
  const sessions = [];
  const uncheckedCwds = new Set();
  for (const entry of entries) {
    if (!entry) continue;
    sessions.push(entry);
    if (!folderMissingResults.has(entry.meta.cwd)) {
      uncheckedCwds.add(entry.meta.cwd);
    }
  }
  if (uncheckedCwds.size > 0) {
    await checkFoldersBatch([...uncheckedCwds]);
    if (isStale?.()) {
      onDiscoveryStamp?.(null);
      return { sessions: [], complete: false, hiddenPaths: [] };
    }
  }
  const visible = [];
  for (const entry of sessions) {
    if (folderMissingResults.get(entry.meta.cwd)) {
      hiddenPaths.add(entry.meta.path);
    } else {
      visible.push(entry);
    }
  }
  visible.sort((a, b) => b.meta.sortTime - a.meta.sortTime);
  const projected = new Array(visible.length);
  for (let i = 0; i < visible.length; i += 1) {
    const { meta, stats, cached } = visible[i];
    if (withRevision) {
      let revision;
      if (cached) {
        revision = cached.revision;
        if (!revision) {
          revision = sessionFileRevision(stats);
          cached.revision = revision;
        }
      } else {
        revision = sessionFileRevision(stats);
      }
      projected[i] = {
        path: meta.path,
        id: meta.id,
        cwd: meta.cwd,
        title: meta.title,
        modified: meta.modified,
        revision,
        hasMessages: meta.hasMessages,
      };
    } else {
      projected[i] = {
        path: meta.path,
        id: meta.id,
        cwd: meta.cwd,
        title: meta.title,
        modified: meta.modified,
      };
    }
  }
  onDiscoveryStamp?.(scanComplete ? discovery.discoveryStamp : null);
  return {
    sessions: projected,
    complete: scanComplete,
    hiddenPaths: hiddenPaths.size > 1 ? [...hiddenPaths].sort() : [...hiddenPaths],
  };
}

/**
 * List saved Pi sessions under `root`, newest activity first.
 *
 * With `withRevision`, each entry also reports whether it has user text for
 * title suggestions and the revision of the file its metadata came from.
 * Mutations compare the revision against a fresh stat before changing the file.
 */
export async function scanSessionHistory(options) {
  return (await scanSessionHistoryCatalog(options)).sessions;
}
