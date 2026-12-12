import { open, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";

const SCAN_CONCURRENCY = 12;
const IO_BUFFER_SIZE = 256 * 1024;
const MAX_CACHE_ENTRIES = 16_384;
const RACY_STAT_WINDOW_NS = 25_000_000n;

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

async function resolveInside(root, file) {
  const resolved = await realpath(file).catch(() => null);
  if (!resolved) return null;
  const relative = path.relative(root, resolved);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative) ? resolved : null;
}

async function discover(root, flat) {
  const read = dir => readdir(dir, { withFileTypes: true }).catch(() => []);
  let dirs = [root];
  if (!flat) {
    const projects = (await read(root)).filter(entry => entry.isDirectory() || entry.isSymbolicLink());
    dirs = await mapConcurrent(projects, 32, entry => resolveInside(root, path.join(root, entry.name)));
  }
  const files = await mapConcurrent([...new Set(dirs.filter(Boolean))], 32, async dir =>
    (await read(dir)).filter(entry => entry.name.endsWith(".jsonl") && (entry.isFile() || entry.isSymbolicLink()))
      .map(entry => ({ dir, name: entry.name })));
  const candidates = await mapConcurrent(files.flat(), 32, async ({ dir, name }) => {
    const file = await resolveInside(root, path.join(dir, name));
    if (!file?.endsWith(".jsonl")) return null;
    const stats = await stat(file, { bigint: true }).catch(() => null);
    if (!stats?.isFile()) return null;
    return { file, name, stats };
  });

  // Match Pi's tie order before the stable sort by conversation activity.
  const ordered = candidates.filter(Boolean).sort((a, b) =>
    (!flat && Number(b.stats.mtimeNs - a.stats.mtimeNs)) || b.name.localeCompare(a.name));
  return [...new Map(ordered.map(item => [item.file, item])).values()];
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
  if (role === "user" && !state.firstMessage) state.firstMessage = text;
}

// Only skip Pi's compact tool records. A later duplicate key could change the
// role or entry type. Any ambiguous suffix goes through JSON.parse as usual.
const toolPrefix = /^\{"type":"message",(?:"(?:id|parentId|timestamp)":(?:"[\w.:+-]+"|null),)*"message":\{"role":"toolResult",/;
const overrideKey = /"role"|"message"|"session_info"|\\u00[4567]/;
const overlap = 16; // Longer than the longest token in overrideKey.

async function readMetadata(handle, { file, stats }, buffer) {
  const state = { activity: 0 };
  let offset = 0;
  let lineStart = 0;
  let tool = false;
  let tail = "";
  // Stop at the size observed during discovery even if Pi is still appending.
  const size = Number(stats.size);
  while (offset < size) {
    const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, size - offset), offset);
    if (!bytesRead) return null;
    const chunk = buffer.subarray(0, bytesRead);
    let start = 0;
    while (start < bytesRead) {
      const newline = chunk.indexOf(10, start);
      const end = newline < 0 ? bytesRead : newline;
      const part = chunk.subarray(start, end);
      const continued = offset + start > lineStart;
      if (!continued && state.header && part.length > 4096) {
        const prefix = toolPrefix.exec(part.toString("latin1", 0, 512));
        tool = Boolean(prefix);
        tail = "";
        if (tool) start += prefix[0].length;
      }
      if (tool) {
        const segment = chunk.subarray(start, end);
        const edge = tail + segment.toString("latin1", 0, overlap);
        tool = !overrideKey.test(edge) &&
          ((!segment.includes(0x22) && !segment.includes(0x5c)) || !overrideKey.test(segment.toString("latin1")));
        tail = (tail + segment.subarray(-overlap).toString("latin1")).slice(-overlap);
      }
      if (newline >= 0 || offset + end === size) {
        if (!tool && !continued && part.length) applyLine(state, part);
        if (!tool && continued) {
          const line = Buffer.allocUnsafe(offset + end - lineStart);
          let filled = 0;
          while (filled < line.length) {
            const read = await handle.read(line, filled, line.length - filled, lineStart + filled);
            if (!read.bytesRead) return null;
            filled += read.bytesRead;
          }
          applyLine(state, line);
        }
        tool = false;
        lineStart = offset + end + 1;
      }
      start = end + 1;
    }
    offset += bytesRead;
  }
  if (!state.header) return null;
  const { id, cwd, timestamp } = state.header;
  const created = new Date(timestamp);
  const headerTime = typeof timestamp === "string" ? created.getTime() : NaN;
  const modified = new Date(state.activity || (Number.isFinite(headerTime) ? headerTime : Math.round(Number(stats.mtimeNs) / 1e6)));
  return {
    path: file, id, cwd,
    title: (state.name || state.firstMessage || "(no messages)").replace(/\s+/g, " ").trim().slice(0, 160),
    modified: [modified, created].find(date => Number.isFinite(date.getTime()))?.toISOString(),
    sortTime: modified.getTime(),
  };
}

function matches(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size &&
    a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

export async function sessionFolderMissing(cwd) {
  try {
    return !(await stat(cwd)).isDirectory();
  } catch (error) {
    // Permission and transient I/O failures do not establish that a folder is gone.
    return error.code === "ENOENT" || error.code === "ENOTDIR";
  }
}

export async function scanSessionHistory({ root, customDir, cache, onFileScan }) {
  const directory = await realpath(root).catch(() => null);
  if (!directory) {
    cache?.clear();
    return [];
  }
  const stableBefore = BigInt(Date.now()) * 1_000_000n - RACY_STAT_WINDOW_NS;
  const files = await discover(directory, Boolean(customDir));
  const buffers = [];
  const entries = await mapConcurrent(files, SCAN_CONCURRENCY, async candidate => {
    const { file, stats } = candidate;
    const cached = cache?.get(file);
    if (cached && matches(cached.stats, stats)) return cached.meta;
    cache?.delete(file);
    onFileScan?.(file);
    const buffer = buffers.pop() || Buffer.allocUnsafe(IO_BUFFER_SIZE);
    let handle;
    try {
      handle = await open(file, "r");
      const current = await handle.stat({ bigint: true });
      if (current.dev !== stats.dev || current.ino !== stats.ino) return null;
      const meta = await readMetadata(handle, { file, stats: current }, buffer);
      // A same-size rewrite can share the original timestamp on a coarse clock.
      if (cache && matches(stats, current) && stats.mtimeNs < stableBefore && stats.ctimeNs < stableBefore) {
        cache.set(file, { stats, meta });
      }
      return meta;
    } catch {
      return null;
    } finally {
      await handle?.close().catch(() => {});
      buffers.push(buffer);
    }
  });

  if (cache) {
    const paths = new Set(files.map(({ file }) => file));
    for (const key of cache.keys()) if (!paths.has(key)) cache.delete(key);
    while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  }
  // Scratch folders can disappear or return independently of cached JSONL files.
  const sessions = entries.filter(Boolean);
  const folders = [...new Set(sessions.map(entry => entry.cwd))];
  const missing = new Set();
  await mapConcurrent(folders, SCAN_CONCURRENCY, async cwd => {
    if (await sessionFolderMissing(cwd)) missing.add(cwd);
  });
  return sessions.filter(entry => !missing.has(entry.cwd))
    .sort((a, b) => b.sortTime - a.sortTime)
    .map(({ sortTime, ...entry }) => entry);
}
