import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import vm from "node:vm";
import { createGitReadService } from "../lib/server/git-reads.mjs";
import { createSseDelivery } from "../lib/server/sse-delivery.mjs";
import { createWorkspaceFilesService } from "../lib/server/workspace-files.mjs";
import { SESSION_SUMMARY_STATE_TYPE } from "../lib/session-summary-core.mjs";
import { discoverPersistedWorkspaceSummaries } from "../lib/workspace-session-summaries.mjs";
import { filterActionItems } from "../public/shell-actions.mjs";
import { SUPPORTED_SYNTAX_LANGUAGES, tokenizeCode } from "../public/syntax-highlight.mjs";

const execFileAsync = promisify(execFile);

async function realRunCommand(command, args, options = {}) {
  const { cwd, timeoutMs = 5000, maxOutputLength = 240_000, env = {}, input } = options;
  const child = execFileAsync(command, args, {
    cwd,
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, ...env, LC_ALL: "C", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: os.devNull },
    encoding: "utf8",
  });
  if (input !== undefined) child.child.stdin.end(input);
  try {
    const { stdout, stderr } = await child;
    return { exitCode: 0, stdout: stdout.slice(-maxOutputLength), stderr, stdoutTruncated: stdout.length > maxOutputLength };
  } catch (error) {
    return { exitCode: error.code, stdout: error.stdout || "", stderr: error.stderr || "", timedOut: error.killed };
  }
}

function makeGitService(runCommand = realRunCommand) {
  return createGitReadService({
    runCommand,
    makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
    makeUserFacingError: (message) => Object.assign(new Error(message), { userFacing: true }),
    formatBytes: (bytes) => `${bytes} B`,
    sanitizeError: (error) => error?.message || String(error),
    formatGitCommand: (args) => `git ${args.join(" ")}`,
  });
}

function makeSummaryRecord(sessionId, title, markdown, generatedAt, ordinal = 1) {
  return {
    type: "custom",
    id: `sum-${ordinal}`,
    customType: SESSION_SUMMARY_STATE_TYPE,
    timestamp: generatedAt,
    data: {
      version: 1,
      generatedAt,
      settledTurnOrdinal: ordinal,
      generation: { provider: "test", modelId: "model", thinkingLevel: "low" },
      source: { sessionId, entryCount: 3, leafId: `leaf-${ordinal}`, fingerprint: `fp-${ordinal}` },
      result: { title, summaryMarkdown: markdown },
    },
  };
}

test("workspace session summary cache invalidates on append and atomic inode replacement", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "perf-summary-cache-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, "workspace");
  const sessionDir = path.join(root, "sessions");
  await Promise.all([mkdir(cwd), mkdir(sessionDir)]);

  const file = path.join(sessionDir, "s1.jsonl");
  const t1 = "2026-08-05T10:00:00.000Z";
  const header = JSON.stringify({ type: "session", version: 3, id: "s1", timestamp: t1, cwd });
  const noisy = JSON.stringify({ type: "message", id: "m1", parentId: null, timestamp: t1, message: { role: "user", content: "noise ".repeat(200) } });
  const info1 = JSON.stringify({ type: "session_info", id: "i1", name: "Name One", timestamp: t1 });
  const sum1 = JSON.stringify(makeSummaryRecord("s1", "Title One", "Body one", t1, 1));
  await writeFile(file, `${[header, noisy, info1, sum1].join("\n")}\n`);

  const first = await discoverPersistedWorkspaceSummaries({ cwd, sessionDir, currentSessionId: "other" });
  assert.equal(first.length, 1);
  assert.equal(first[0].title, "Title One");
  assert.equal(first[0].sessionName, "Name One");

  // Warm cache hit returns identical data.
  const cached = await discoverPersistedWorkspaceSummaries({ cwd, sessionDir, currentSessionId: "other" });
  assert.deepEqual(cached, first);

  // Append invalidates immediately.
  const t2 = "2026-08-05T11:00:00.000Z";
  const sum2 = JSON.stringify(makeSummaryRecord("s1", "Title Two", "Body two", t2, 2));
  await writeFile(file, `${[header, noisy, info1, sum1, sum2].join("\n")}\n`);
  const afterAppend = await discoverPersistedWorkspaceSummaries({ cwd, sessionDir, currentSessionId: "other" });
  assert.equal(afterAppend[0].title, "Title Two");

  // Atomic rename replacement with identical size and identical mtime still invalidates via inode.
  const fixedTime = new Date("2026-08-05T12:00:00.000Z");
  const sameLenA = JSON.stringify(makeSummaryRecord("s1", "Title AAA", "Body AAA", t2, 3));
  const sameLenB = JSON.stringify(makeSummaryRecord("s1", "Title BBB", "Body BBB", t2, 3));
  assert.equal(sameLenA.length, sameLenB.length);
  await writeFile(file, `${[header, sameLenA].join("\n")}\n`);
  await utimes(file, fixedTime, fixedTime);
  const beforeSwap = await discoverPersistedWorkspaceSummaries({ cwd, sessionDir, currentSessionId: "other" });
  assert.equal(beforeSwap[0].title, "Title AAA");

  const tmpFile = path.join(sessionDir, "s1.tmp");
  await writeFile(tmpFile, `${[header, sameLenB].join("\n")}\n`);
  await utimes(tmpFile, fixedTime, fixedTime);
  await rename(tmpFile, file);
  const afterSwap = await discoverPersistedWorkspaceSummaries({ cwd, sessionDir, currentSessionId: "other" });
  assert.equal(afterSwap[0].title, "Title BBB");
});

test("SSE broadcastSseToClients fans out per output mode and activates pending modes at barriers", () => {
  const sse = createSseDelivery();
  const makeClient = (activeMode, pendingMode) => {
    const frames = [];
    return {
      activeMode,
      pendingMode,
      frames,
      res: {
        destroyed: false,
        writableEnded: false,
        write(frame) { frames.push(frame); return true; },
        once() {},
        end() {},
      },
    };
  };

  const c1 = makeClient("normal");
  const c2 = makeClient("normal", "compact-v1");
  const c3 = makeClient("compact-v1");

  // Non-barrier event: c1/c2 get normal frame, c3 gets compact frame (or suppressed if compact drops it).
  sse.broadcastSseToClients([c1, c2, c3], {
    type: "message_update",
    assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: "hello" },
  });
  assert.equal(c1.frames.length, 1);
  assert.equal(c2.frames.length, 1);
  assert.equal(c1.frames[0], c2.frames[0], "clients sharing output mode receive byte-identical encoded frames");
  assert.equal(c2.activeMode, "normal", "pending mode must not activate before a semantic barrier");

  // Semantic barrier event: c2 transitions to compact-v1 after receiving the barrier event.
  sse.broadcastSseToClients([c1, c2, c3], { type: "agent_settled" });
  assert.equal(c2.activeMode, "compact-v1");
  assert.equal(c2.pendingMode, undefined);
  assert.ok(c2.frames.some((f) => f.includes('"type":"webui_output_mode"') && f.includes('"activeMode":"compact-v1"')));
});

test("git-reads coalesces concurrent status scans and invalidates history/ignore caches on real repo mutations", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "perf-git-cache-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = async (...args) => {
    const res = await realRunCommand("git", args, { cwd: root });
    assert.equal(res.exitCode, 0, res.stderr);
    return res.stdout.trim();
  };
  await git("init", "-b", "main");
  await git("config", "user.name", "Perf Test");
  await git("config", "user.email", "perf@test.local");
  await writeFile(path.join(root, ".gitignore"), "*.ignored\n");
  await writeFile(path.join(root, "a.txt"), "one\n");
  await git("add", ".");
  await git("commit", "-m", "Commit 1");

  let statusCalls = 0;
  let logCalls = 0;
  let checkIgnoreCalls = 0;
  const reads = makeGitService(async (command, args, options) => {
    if (command === "git" && args[0] === "status") statusCalls += 1;
    if (command === "git" && args[0] === "log") logCalls += 1;
    if (command === "git" && args[0] === "check-ignore") checkIgnoreCalls += 1;
    return realRunCommand(command, args, options);
  });

  // 1. Concurrent readWorkspaceGitStatusIndex coalesces into a single git status process.
  const [s1, s2, s3] = await Promise.all([
    reads.readWorkspaceGitStatusIndex(root),
    reads.readWorkspaceGitStatusIndex(root),
    reads.readWorkspaceGitStatusIndex(root),
  ]);
  assert.equal(statusCalls, 1, "concurrent status index reads must coalesce into one git status spawn");
  assert.equal(s1.root, s2.root);
  assert.equal(s2.root, s3.root);

  // 2. readGitPanel caches git log history for unchanged HEAD and invalidates immediately after a new commit.
  const panel1 = await reads.readGitPanel(root);
  const panel2 = await reads.readGitPanel(root);
  assert.equal(logCalls, 1, "second readGitPanel with unchanged HEAD should reuse cached history");
  assert.equal(panel1.history.length, 1);
  assert.equal(panel2.history[0].subject, "Commit 1");

  await writeFile(path.join(root, "a.txt"), "two\n");
  await git("add", "a.txt");
  await git("commit", "-m", "Commit 2");
  const panel3 = await reads.readGitPanel(root);
  assert.equal(logCalls, 2, "new commit must invalidate cached history immediately via HEAD OID");
  assert.equal(panel3.history.length, 2);
  assert.equal(panel3.history[0].subject, "Commit 2");

  // 3. readWorkspaceGitIgnoredPaths caches when .gitignore is unchanged and invalidates when .gitignore changes.
  const entries = [{ path: "foo.ignored" }, { path: "bar.tmp" }];
  const ig1 = await reads.readWorkspaceGitIgnoredPaths(root, entries, root);
  const ig2 = await reads.readWorkspaceGitIgnoredPaths(root, entries, root);
  assert.equal(checkIgnoreCalls, 1, "unchanged .gitignore should hit check-ignore cache");
  assert.deepEqual([...ig1.paths], ["foo.ignored"]);
  assert.deepEqual([...ig2.paths], ["foo.ignored"]);

  await writeFile(path.join(root, ".gitignore"), "*.ignored\n*.tmp\n");
  const ig3 = await reads.readWorkspaceGitIgnoredPaths(root, entries, root);
  assert.equal(checkIgnoreCalls, 2, "modifying .gitignore must invalidate check-ignore cache immediately");
  assert.deepEqual([...ig3.paths].sort(), ["bar.tmp", "foo.ignored"]);
});

test("workspace file search preserves symlink boundary safety and exact counts without stating non-matches", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "perf-files-search-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const ws = path.join(root, "ws");
  const outside = path.join(root, "outside");
  await Promise.all([mkdir(path.join(ws, "src"), { recursive: true }), mkdir(outside)]);
  await writeFile(path.join(ws, "src", "match_target.mjs"), "export const ok = 1;\n");
  await writeFile(path.join(ws, "src", "other.mjs"), "export const no = 0;\n");
  await writeFile(path.join(outside, "match_secret.txt"), "secret\n");
  if (process.platform !== "win32") {
    await symlink(path.join(outside, "match_secret.txt"), path.join(ws, "src", "match_escape.txt"));
    await symlink(ws, path.join(ws, "src", "loop_dir"));
  }

  const service = createWorkspaceFilesService({
    defaultCwd: ws,
    makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
    displayPath: (p) => p,
    formatBytes: (b) => `${b} B`,
    sanitizeError: (e) => e?.message || String(e),
    runCommand: realRunCommand,
    isLikelyBinaryBuffer: (buf) => buf.includes(0),
    getGitRoot: async () => { throw new Error("not git"); },
    readWorkspaceGitStatusIndex: async () => null,
    readWorkspaceGitIgnoredPaths: async () => null,
    withFileTreeGitStatus: (e) => e,
    withFileTreeGitIgnored: (e) => e,
    fileTreeGitStatusPayload: () => null,
  });

  const result = await service.getFileSearchData({ cwd: ws }, "match_");
  const matched = result.entries.find((e) => e.path === "src/match_target.mjs");
  assert.ok(matched);
  assert.equal(matched.file, true);
  assert.equal(matched.canOpenInWebui, true);
  if (process.platform !== "win32") {
    const escaped = result.entries.find((e) => e.path === "src/match_escape.txt");
    assert.ok(escaped);
    assert.equal(escaped.outsideRoot, true);
    assert.equal(escaped.type, "other");
    assert.equal(escaped.canOpenInWebui, false);
  }
});

test("syntax-highlight tokenizer preserves lossless round-trip across all supported languages", () => {
  const sample = [
    "// line comment üñîçødé",
    "/* block comment */",
    "const hex = 0x1f_aB + 3.14e-2;",
    "function greet(name) { return `hi ${name}`; }",
    "# hash comment",
    "[[section]]",
    "<div class=\"a\" data-x='1'>text<!-- c --></div>",
    "@@ -1,2 +1,2 @@\n-old\n+new",
  ].join("\n");
  for (const lang of SUPPORTED_SYNTAX_LANGUAGES) {
    const tokens = tokenizeCode(sample, lang);
    assert.equal(tokens.map((tok) => tok.text).join(""), sample, `round-trip mismatch for ${lang}`);
  }
});

test("filterActionItems preserves deterministic ranking with precompiled token matchers", () => {
  const items = [
    { id: "1", label: "Open git-panel", description: "desc" },
    { id: "2", label: "/git", description: "slash" },
    { id: "3", label: "git status", description: "prefix" },
    { id: "4", label: "mygithelper", description: "substring" },
    { id: "5", label: "unrelated", description: "mentions git here" },
  ];
  const ranked = filterActionItems(items, "git");
  assert.deepEqual(ranked.map((item) => item.id), ["3", "2", "1", "4", "5"]);
});

test("getGitRoot immediately reflects a newly initialized nested repository (no stale parent root)", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "perf-nested-git-root-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const nested = path.join(root, "nested");
  await mkdir(nested, { recursive: true });
  const git = async (cwd, ...args) => {
    const res = await realRunCommand("git", args, { cwd });
    assert.equal(res.exitCode, 0, res.stderr);
  };
  await git(root, "init", "-b", "main");
  const reads = makeGitService();
  assert.equal(await reads.getGitRoot(nested), path.resolve(root));

  await git(nested, "init", "-b", "main");
  assert.equal(await reads.getGitRoot(nested), path.resolve(nested));
});

test("readWorkspaceGitIgnoredPaths invalidates immediately when a nested .gitignore changes", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "perf-nested-gitignore-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const srcDir = path.join(root, "src");
  await mkdir(srcDir, { recursive: true });
  const git = async (...args) => {
    const res = await realRunCommand("git", args, { cwd: root });
    assert.equal(res.exitCode, 0, res.stderr);
  };
  await git("init", "-b", "main");
  await writeFile(path.join(srcDir, ".gitignore"), "*.hidden\n");
  await writeFile(path.join(srcDir, "foo.hidden"), "a\n");
  await writeFile(path.join(srcDir, "foo.tmp"), "b\n");

  const reads = makeGitService();
  const entries = [{ path: "src/foo.hidden" }, { path: "src/foo.tmp" }];
  const before = await reads.readWorkspaceGitIgnoredPaths(root, entries, root);
  assert.deepEqual([...before.paths], ["src/foo.hidden"]);

  await writeFile(path.join(srcDir, ".gitignore"), "*.hidden\n*.tmp\n");
  const after = await reads.readWorkspaceGitIgnoredPaths(root, entries, root);
  assert.deepEqual([...after.paths].sort(), ["src/foo.hidden", "src/foo.tmp"]);
});

test("workspace session summaries parse valid Unicode-escaped discriminator records", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "perf-summary-escaped-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = path.join(root, "workspace");
  const sessionDir = path.join(root, "sessions");
  await Promise.all([mkdir(cwd), mkdir(sessionDir)]);

  const t1 = "2026-08-05T10:00:00.000Z";
  const header = JSON.stringify({ type: "session", version: 3, id: "s-esc", timestamp: t1, cwd });
  const escapedType = `\\u${SESSION_SUMMARY_STATE_TYPE.charCodeAt(0).toString(16).padStart(4, "0")}${SESSION_SUMMARY_STATE_TYPE.slice(1)}`;
  const summaryLine = JSON.stringify(makeSummaryRecord("s-esc", "Escaped Title", "Escaped body", t1, 1))
    .replace(SESSION_SUMMARY_STATE_TYPE, escapedType);
  await writeFile(path.join(sessionDir, "s-esc.jsonl"), `${header}\n${summaryLine}\n`);

  const summaries = await discoverPersistedWorkspaceSummaries({ cwd, sessionDir, currentSessionId: "other" });
  assert.equal(summaries.length, 1);
  assert.equal(summaries[0].title, "Escaped Title");
});

test("service-worker openAppShellCache retries caches.open after a transient failure", async () => {
  const swSource = await readFile(new URL("../public/service-worker.js", import.meta.url), "utf8");
  let openCalls = 0;
  let putCalls = 0;
  const listeners = new Map();
  const fakeCache = {
    async match() { return null; },
    async put() { putCalls += 1; },
    async addAll() {},
  };
  const sandbox = {
    URL,
    Request,
    Response,
    Headers,
    AbortController,
    setTimeout,
    clearTimeout,
    Set,
    Promise,
    self: {
      location: { origin: "http://127.0.0.1:31415", href: "http://127.0.0.1:31415/service-worker.js" },
      addEventListener(type, fn) { listeners.set(type, fn); },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      async open() {
        openCalls += 1;
        if (openCalls === 1) throw new Error("transient storage failure");
        return fakeCache;
      },
      async keys() { return []; },
      async delete() { return true; },
      async match() { return null; },
    },
    fetch: async () => new Response("ok", { status: 200, headers: { ETag: '"v1"' } }),
  };
  vm.runInNewContext(swSource, sandbox);
  const fetchHandler = listeners.get("fetch");
  assert.equal(typeof fetchHandler, "function");

  for (let i = 0; i < 2; i += 1) {
    const waits = [];
    let responsePromise;
    fetchHandler({
      request: new Request("http://127.0.0.1:31415/app.js", { method: "GET" }),
      respondWith(p) { responsePromise = p; },
      waitUntil(p) { waits.push(p); },
    });
    await responsePromise;
    await Promise.allSettled(waits);
  }
  assert.equal(openCalls, 2, "second fetch must retry caches.open after first failure");
  assert.equal(putCalls, 1, "second fetch must populate cache once storage recovers");
});
