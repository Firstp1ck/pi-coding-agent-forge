import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { chmod, mkdir, mkdtemp, open, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { referenceListSessionHistory } from "./fixtures/reference-session-history.mjs";
import { canonicalSessionPath } from "../lib/session-actions.mjs";
import { MAX_SNAPSHOT_BYTES, createSessionHistory, listSessionHistory, readSavedSessionSnapshot } from "../lib/server/session-history.mjs";
import { scanSessionHistory, sessionFileRevision } from "../lib/server/session-history-scanner.mjs";
import { SessionManager, buildSessionContext, migrateSessionEntries, parseSessionEntries } from "@earendil-works/pi-coding-agent";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "saved.jsonl");
  const header = { type: "session", version: 3, timestamp: "2026-02-01T12:00:00Z", id: "saved", cwd: root };
  const message = { type: "message", message: { role: "user", content: "Find the missing receipt" } };
  const contents = [header, message, { type: "session_info", name: "Expenses" }].map(item => JSON.stringify(item)).join("\n");
  await writeFile(file, contents);
  const opened = [];
  const history = createSessionHistory({
    root, customDir: root,
    findOpen: name => opened.find(tab => name === tab.sessionFile),
    resume: entry => {
      const tab = { id: "resumed", sessionFile: entry.path };
      opened.push(tab);
      return tab;
    },
  });
  return { history, file, header, contents, opened, selection: { sessionPath: file, sessionId: header.id } };
}

test("history is read-only, scoped, and can be rebuilt without a WebUI tab", async t => {
  const { history, file, header, opened, contents } = await fixture(t);
  const outside = await mkdtemp(path.join(tmpdir(), "webui-outside-"));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const secret = path.join(outside, "external.jsonl");
  await writeFile(secret, contents);
  await symlink(secret, path.join(header.cwd, "escape.jsonl"));
  await writeFile(path.join(header.cwd, "broken.jsonl"), "not a session");
  await symlink(file, path.join(header.cwd, "alias.jsonl"));
  const entries = await history.list();
  assert.match(entries[0]?.revision || "", /^r1\./);
  assert.deepEqual(entries, [{ path: file, id: header.id, cwd: header.cwd, title: "Expenses", modified: new Date(header.timestamp).toISOString(), revision: entries[0].revision, hasMessages: true }]);
  assert.deepEqual(opened, []);
  await assert.rejects(history.open({ sessionPath: secret, sessionId: header.id }), { statusCode: 409 });
});

test("simultaneous clicks and stale lists reuse a single live tab", async t => {
  const { history, selection, opened } = await fixture(t);
  await history.list();
  const [a, b] = await Promise.all([history.open(selection), history.open(selection)]);
  assert.equal(a, b);
  assert.equal(await history.open(selection), a);
  assert.equal(opened.length, 1);
});

test("missing or replaced sessions never create a new conversation", async t => {
  const { history, selection, file, header, opened } = await fixture(t);
  await history.list();
  await writeFile(file, JSON.stringify({ ...header, id: "changed" }));
  await assert.rejects(history.open(selection), { statusCode: 409 });
  await rm(file);
  await assert.rejects(history.open(selection), { statusCode: 404 });
  assert.deepEqual(await history.list(), []);
  assert.deepEqual(opened, []);
});

test("history rechecks shared working folders on warm scans without changing saved files", async t => {
  const { history, header, opened } = await fixture(t);
  const cwd = path.join(header.cwd, "scratch");
  const files = ["first", "second"].map(id => ({
    file: path.join(header.cwd, id + ".jsonl"),
    contents: JSON.stringify({ ...header, id, cwd }),
  }));
  for (const { file, contents } of files) await writeFile(file, contents);
  await delay(40); // Make the unchanged session headers eligible for caching.
  const ids = async () => (await history.list()).map(entry => entry.id).sort();
  assert.deepEqual(await ids(), ["saved"]);
  await mkdir(cwd);
  assert.deepEqual(await ids(), ["first", "saved", "second"]);
  await rm(cwd, { recursive: true });
  await writeFile(cwd, "a regular file");
  assert.deepEqual(await ids(), ["saved"]);
  await rm(cwd);
  await mkdir(cwd);
  assert.deepEqual(await ids(), ["first", "saved", "second"]);
  for (const { file, contents } of files) assert.equal(await readFile(file, "utf8"), contents);
  assert.deepEqual(opened, []);
});

test("a working folder removed after listing cannot start Pi or silently redirect the session", async t => {
  const { history, header, file, opened, selection } = await fixture(t);
  const cwd = path.join(header.cwd, "scratch");
  await mkdir(cwd);
  await writeFile(file, JSON.stringify({ ...header, cwd }));
  assert.equal((await history.list()).length, 1);
  await rm(cwd, { recursive: true });
  await assert.rejects(history.open(selection), { statusCode: 404, message: /working folder/ });
  assert.deepEqual(opened, []);
  assert.deepEqual(await history.list(), []);
  await assert.rejects(history.open(selection), { statusCode: 409 });
  await mkdir(cwd);
  assert.equal((await history.list()).length, 1);
  await history.open(selection);
  assert.equal(opened.length, 1);
});

test("a malformed message date does not hide other saved sessions", async t => {
  const { history, header } = await fixture(t);
  const invalid = { type: "message", message: { role: "user", timestamp: 1e30, content: "New task" } };
  await writeFile(path.join(header.cwd, "bad-date.jsonl"), [JSON.stringify({ ...header, id: "other" }), JSON.stringify(invalid)].join("\n"));
  assert.deepEqual((await history.list()).map(entry => entry.title).sort(), ["Expenses", "New task"]);
});

test("scanner matches SessionManager.listAll across edge-case formats, large lines, and sort order", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-equiv-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cwd = root;
  const denseCode = 'const user = "alice"; console.log("\\u001b[32massistant session_info\\u001b[0m");\n';
  const bigTool = denseCode.repeat(4000); // > 280 KiB (crosses 256 KiB read-buffer boundary)

  const writeLines = (name, lines, sep = "\n", trailing = true) =>
    writeFile(path.join(root, name), lines.join(sep) + (trailing ? sep : ""));

  // Array user content (image-only first, then multi-text block) + multiple session_info + explicit clear
  await writeLines("01-clear-name.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "clear-name", timestamp: "2026-02-01T10:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", timestamp: "2026-02-01T10:01:00.000Z", message: { role: "user", content: [{ type: "image", data: "abc" }] } }),
    JSON.stringify({ type: "message", timestamp: "2026-02-01T10:02:00.000Z", message: { role: "user", content: [{ type: "text", text: "First" }, { type: "text", text: "real\n\tprompt" }] } }),
    JSON.stringify({ type: "session_info", name: "Temporary Name" }),
    JSON.stringify({ type: "session_info", name: "   " }),
  ]);

  // No user messages -> "(no messages)" title, CRLF line endings, no trailing newline
  await writeLines("02-no-user.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "no-user", timestamp: "2026-02-01T11:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", timestamp: "2026-02-01T11:05:00.000Z", message: { role: "assistant", content: [{ type: "text", text: "Hello only" }] } }),
  ], "\r\n", false);

  // Leading blank & malformed lines, unicode escapes in type/role/name, large toolResult crossing 256 KiB chunk
  await writeLines("03-unicode-large-tool.jsonl", [
    "",
    "not json at all",
    "null",
    JSON.stringify({ type: "session", version: 3, id: "unicode-tool", timestamp: "2026-02-01T12:00:00.000Z", cwd }),
    '{"type":"\\u006dessage","timestamp":"2026-02-01T12:01:00.000Z","message":{"role":"\\u0075ser","content":"Ümlaut & emoji 🚀"}}',
    JSON.stringify({ type: "message", timestamp: "2026-02-01T12:02:00.000Z", message: { role: "toolResult", content: [{ type: "text", text: bigTool }], timestamp: Date.parse("2026-02-09T00:00:00.000Z") } }),
    '{"type":"\\u0073ession_info","name":"Caf\\u00e9 \\"Review\\" 🚀"}',
    '{"type":"message","message":{"role":"assistant","content":"truncated line without closing',
  ]);

  // A large first prompt is still eligible for the title.
  await writeLines("04-large-first-user.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "large-first-user", timestamp: "2026-02-01T13:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", timestamp: "2026-02-01T13:01:00.000Z", message: { role: "user", content: `Lead heading ${"a".repeat(12 * 1024)}`, timestamp: Date.parse("2026-02-01T13:02:00.000Z") } }),
  ]);

  // Large > 12 KiB assistant message with quote-dense thinking + extra root object after message
  await writeLines("05-large-assistant.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "large-assistant", timestamp: "2026-02-01T14:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", timestamp: "2026-02-01T14:00:30.000Z", message: { role: "user", content: "Short ask" } }),
    JSON.stringify({
      type: "message",
      timestamp: "2026-02-01T14:01:00.000Z",
      message: {
        role: "assistant",
        content: [{ type: "thinking", thinking: denseCode.repeat(200) }, { type: "text", text: "Done" }],
        timestamp: Date.parse("2026-02-01T14:15:00.000Z"),
      },
      extra: { timestamp: Date.parse("2026-02-09T00:00:00.000Z") },
    }),
    // Large subsequent user message with numeric timestamp after content
    JSON.stringify({
      type: "message",
      timestamp: "2026-02-01T14:20:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "Second user prompt " + "z".repeat(10 * 1024) }],
        timestamp: Date.parse("2026-02-01T14:25:00.000Z"),
      },
    }),
  ]);

  // Reversed JSON key order on a large > 10 KiB line (content before role, message before type)
  await writeLines("06-reversed-keys.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "reversed-keys", timestamp: "2026-02-01T15:00:00.000Z", cwd }),
    `{"message":{"content":"Reversed prompt ${"r".repeat(10 * 1024)}","role":"user"},"timestamp":"2026-02-01T15:05:00.000Z","type":"message"}`,
  ]);

  // Timestamp 0 falls back to header timestamp; missing header timestamp falls back to stats.mtime
  await writeLines("07-zero-ts.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "zero-ts", timestamp: "2026-02-01T16:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", message: { role: "user", content: "Zero timestamp", timestamp: 0 } }),
  ]);
  await writeLines("08-no-header-ts.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "no-header-ts", cwd }),
    JSON.stringify({ type: "message", message: { role: "user", content: "Stat mtime fallback" } }),
  ]);

  // A non-message record spanning two buffers cannot hide the next user entry.
  const paddingBeforeEmoji = "p".repeat(256 * 1024 - 10);
  await writeLines("09-utf8-boundary.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "utf8-boundary", timestamp: "2026-02-01T17:00:00.000Z", cwd }),
    JSON.stringify({ type: "compaction", summary: `${paddingBeforeEmoji}🚀🔥✨` }),
    JSON.stringify({ type: "message", timestamp: "2026-02-01T17:01:00.000Z", message: { role: "user", content: "After compaction" } }),
  ]);

  // Invalid files that must be rejected identically to SessionManager + listSessionHistory
  await writeLines("10-relative-cwd.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "rel-cwd", timestamp: "2026-02-01T18:00:00.000Z", cwd: "relative/path" }),
  ]);
  await writeLines("11-empty-id.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "", timestamp: "2026-02-01T18:00:00.000Z", cwd }),
  ]);
  await writeLines("12-null-message.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "null-msg", timestamp: "2026-02-01T18:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", message: null }),
  ]);
  await writeLines("13-null-content.jsonl", [
    JSON.stringify({ type: "session", version: 3, id: "null-content", timestamp: "2026-02-01T18:00:00.000Z", cwd }),
    JSON.stringify({ type: "message", message: { role: "assistant", content: null, extra: "x".repeat(6000) } }),
  ]);
  await writeLines("14-non-session-first.jsonl", [
    JSON.stringify({ type: "message", message: { role: "user", content: "No header" } }),
    JSON.stringify({ type: "session", version: 3, id: "late-header", timestamp: "2026-02-01T18:00:00.000Z", cwd }),
  ]);
  await writeFile(path.join(root, "plain.txt"), JSON.stringify({ type: "session", version: 3, id: "txt-target", timestamp: "2026-02-01T18:00:00.000Z", cwd }));
  await symlink(path.join(root, "plain.txt"), path.join(root, "15-non-jsonl-target.jsonl"));

  const expected = await referenceListSessionHistory({ root, customDir: root });
  const actual = await listSessionHistory({ root, customDir: root });
  assert.deepEqual(actual, expected);
  assert.equal(actual.length, 9);
});

test("large ambiguous tool records and malformed content follow Pi parsing", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-large-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const header = id => JSON.stringify({ type: "session", id, cwd: root, timestamp: "2026-01-01" }) + "\n";
  const prefix = header("override") + '{"type":"message","message":{"role":"toolResult","ignored":"';
  // Split the second role key across the read boundary.
  const padding = "x".repeat(256 * 1024 - Buffer.byteLength(prefix) - 5);
  await writeFile(path.join(root, "override.jsonl"), prefix + padding + '","role":"user","content":"Actual title"}}');
  await writeFile(path.join(root, "rename.jsonl"), header("rename") +
    '{"type":"message","message":{"role":"toolResult","ignored":"' + padding +
    '"},"type":"\\u0073ession_info","name":"Actual name"}');
  await writeFile(path.join(root, "invalid.jsonl"), header("invalid") +
    JSON.stringify({ type: "message", message: { role: "assistant", content: [null], other: padding } }));
  const inputs = { root, customDir: root };
  const result = await listSessionHistory(inputs);
  assert.deepEqual(result, await referenceListSessionHistory(inputs));
  assert.deepEqual(result.map(row => row.title).sort(), ["Actual name", "Actual title"]);
});

test("default per-project directory layout matches SessionManager.listAll and deduplicates canonical aliases", async t => {
  const agentDir = await mkdtemp(path.join(tmpdir(), "webui-history-agent-"));
  const sessionsRoot = path.join(agentDir, "sessions");
  const projA = path.join(sessionsRoot, "--proj-a--");
  const projB = path.join(sessionsRoot, "--proj-b--");
  await mkdir(projA, { recursive: true });
  await mkdir(projB, { recursive: true });

  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(async () => {
    if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
    await rm(agentDir, { recursive: true, force: true });
  });

  const fileA = path.join(projA, "a.jsonl");
  const fileB = path.join(projB, "b.jsonl");
  await writeFile(fileA, [
    { type: "session", version: 3, id: "proj-a", timestamp: "2026-02-01T10:00:00.000Z", cwd: projA },
    { type: "message", timestamp: "2026-02-01T10:05:00.000Z", message: { role: "user", content: "Alpha task" } },
  ].map(item => JSON.stringify(item)).join("\n") + "\n");
  await writeFile(fileB, [
    { type: "session", version: 3, id: "proj-b", timestamp: "2026-02-01T12:00:00.000Z", cwd: projB },
    { type: "message", timestamp: "2026-02-01T12:05:00.000Z", message: { role: "user", content: "Beta task" } },
  ].map(item => JSON.stringify(item)).join("\n") + "\n");
  // Root-level file in sessions/ is ignored in default per-project mode (matches SessionManager.listAll)
  await writeFile(path.join(sessionsRoot, "stray.jsonl"), JSON.stringify({ type: "session", version: 3, id: "stray", timestamp: "2026-02-01T14:00:00.000Z", cwd: sessionsRoot }));
  // Alias symlink across subdirs and symlinked project dir must deduplicate by canonical path
  await symlink(fileA, path.join(projB, "alias-a.jsonl"));
  await symlink(projA, path.join(sessionsRoot, "--proj-a-link--"));
  await symlink(path.join(sessionsRoot, "--missing-dir--"), path.join(sessionsRoot, "--broken-link--"));

  const expected = await referenceListSessionHistory({ root: sessionsRoot, customDir: undefined });
  for (const entry of expected) {
    entry.hasMessages = true;
    entry.revision = sessionFileRevision(await stat(entry.path, { bigint: true }));
  }
  const history = createSessionHistory({ root: sessionsRoot, customDir: undefined, findOpen: () => null, resume: () => null });
  const cold = await history.list();
  const warm = await history.list();
  assert.deepEqual(cold, expected);
  assert.deepEqual(warm, expected);
  assert.deepEqual(cold.map(entry => entry.id), ["proj-b", "proj-a"]);
});

test("confinement and alias deduplication happen before reading files", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-confine-"));
  const outside = await mkdtemp(path.join(tmpdir(), "webui-history-outside-"));
  const secret = path.join(outside, "secret.jsonl");
  t.after(async () => {
    await chmod(secret, 0o600).catch(() => {});
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  const insideFile = path.join(root, "inside.jsonl");
  const validContent = [
    { type: "session", version: 3, id: "inside", timestamp: "2026-02-01T12:00:00.000Z", cwd: root },
    { type: "message", timestamp: "2026-02-01T12:01:00.000Z", message: { role: "user", content: "Allowed" } },
  ].map(item => JSON.stringify(item)).join("\n") + "\n";

  await writeFile(insideFile, validContent);
  await writeFile(secret, validContent);
  await chmod(secret, 0o000);
  await symlink(secret, path.join(root, "escape.jsonl"));
  await symlink(insideFile, path.join(root, "alias-inside.jsonl"));

  const scanned = [];
  const entries = await scanSessionHistory({
    root,
    customDir: root,
    onFileScan: (canonicalFile) => scanned.push(canonicalFile),
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, "inside");
  assert.deepEqual(scanned, [canonicalSessionPath(insideFile)]);
});

test("warm cache reuses unchanged files and invalidates on edits, same-size racy rewrites, fixes, and deletes", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-cache-"));
  t.after(() => rm(root, { recursive: true, force: true }));

  const fileA = path.join(root, "a.jsonl");
  const fileBroken = path.join(root, "broken.jsonl");
  const makeSession = (id, title, ts = "2026-02-01T12:00:00.000Z") =>
    [
      { type: "session", version: 3, id, timestamp: ts, cwd: root },
      { type: "message", timestamp: ts, message: { role: "user", content: title } },
    ].map(item => JSON.stringify(item)).join("\n") + "\n";

  await writeFile(fileA, makeSession("aaaa", "Task AAAA"));
  await writeFile(fileBroken, "broken json");
  await delay(40); // Past racy-clean window

  const cache = new Map();
  const scanned = [];
  const runScan = () => {
    scanned.length = 0;
    return scanSessionHistory({ root, customDir: root, cache, onFileScan: f => scanned.push(f) });
  };

  // Cold scan reads both files (and caches the negative result for broken.jsonl)
  const first = await runScan();
  assert.equal(first.length, 1);
  assert.equal(first[0].title, "Task AAAA");
  assert.equal(scanned.length, 2);

  // Mutating caller's returned entry must not corrupt cached metadata
  first[0].title = "Mutated by caller";

  // Warm scan hits cache for both valid and broken files (zero file reads)
  const second = await runScan();
  assert.deepEqual(scanned, []);
  assert.equal(second[0].title, "Task AAAA");

  // Appending a session_info rename invalidates only fileA
  await writeFile(fileA, makeSession("aaaa", "Task AAAA") + JSON.stringify({ type: "session_info", name: "Renamed A" }) + "\n");
  const third = await runScan();
  assert.deepEqual(scanned, [canonicalSessionPath(fileA)]);
  assert.equal(third[0].title, "Renamed A");

  // Immediate same-byte-length overwrite inside the racy window must still be observed
  await writeFile(fileA, makeSession("bbbb", "Task BBBB"));
  const fourth = await runScan();
  assert.equal(fourth[0].id, "bbbb");
  assert.equal(fourth[0].title, "Task BBBB");
  await writeFile(fileA, makeSession("cccc", "Task CCCC"));
  const fifth = await runScan();
  assert.equal(fifth[0].id, "cccc");
  assert.equal(fifth[0].title, "Task CCCC");

  // Fixing previously broken file makes it appear
  await writeFile(fileBroken, makeSession("fixed", "Now Valid", "2026-02-01T13:00:00.000Z"));
  const sixth = await runScan();
  assert.deepEqual(sixth.map(entry => entry.id), ["fixed", "cccc"]);

  // Deleting a file removes it and prunes its cache entry
  await rm(fileA);
  const seventh = await runScan();
  assert.deepEqual(seventh.map(entry => entry.id), ["fixed"]);
  assert.equal(cache.has(canonicalSessionPath(fileA)), false);
});

test("readSavedSessionSnapshot matches SessionManager without mutating disk or returning truncated data", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-snapshot-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sdk = { parseSessionEntries, migrateSessionEntries, buildSessionContext };

  async function project(filePath, entry, adapter = sdk) {
    const file = await open(filePath, "r");
    try { return await readSavedSessionSnapshot(file, entry, adapter); }
    finally { await file.close(); }
  }

  const v3File = path.join(root, "v3.jsonl");
  const ts = "2026-03-01T10:00:00.000Z";
  const v3Entries = [
    { type: "session", version: 3, id: "snap-v3", timestamp: ts, cwd: root },
    { type: "model_change", id: "m1", parentId: null, timestamp: ts, provider: "openai", modelId: "gpt-5" },
    { type: "thinking_level_change", id: "t1", parentId: "m1", timestamp: ts, thinkingLevel: "high" },
    { type: "message", id: "u1", parentId: "t1", timestamp: ts, message: { role: "user", content: "Old question", timestamp: 1 } },
    { type: "compaction", id: "c1", parentId: "u1", timestamp: ts, summary: "Earlier summary", firstKeptEntryId: "u2", tokensBefore: 500 },
    { type: "message", id: "u2", parentId: "c1", timestamp: ts, message: { role: "user", content: "Current task", timestamp: 2 } },
    {
      type: "message", id: "a2", parentId: "u2", timestamp: ts,
      message: {
        role: "assistant",
        content: [{ type: "thinking", thinking: "Plan" }, { type: "text", text: "Result" }],
        provider: "openai", model: "gpt-5", timestamp: 3,
      },
    },
    { type: "session_info", id: "si1", parentId: "a2", timestamp: ts, name: "Renamed Snapshot" },
  ];
  await writeFile(v3File, `${v3Entries.map((e) => JSON.stringify(e)).join("\n")}\n`);

  const entry = { path: v3File, id: "snap-v3", cwd: root };
  const snapshot = await project(v3File, entry, sdk);
  const manager = SessionManager.open(v3File, root);
  const expected = manager.buildSessionContext();
  assert.ok(snapshot);
  assert.deepEqual(snapshot, expected.messages);

  // Legacy v1 session migrates in-memory only and never rewrites the file on disk
  const v1File = path.join(root, "v1.jsonl");
  const v1Raw = [
    { type: "session", version: 1, id: "snap-v1", timestamp: ts, cwd: root },
    { type: "message", timestamp: ts, message: { role: "user", content: "Legacy prompt", timestamp: 10 } },
    { type: "message", timestamp: ts, message: { role: "hookMessage", content: "Hook note", timestamp: 11 } },
  ].map((e) => JSON.stringify(e)).join("\n") + "\n";
  await writeFile(v1File, v1Raw);
  const v1Snap = await project(v1File, { path: v1File, id: "snap-v1", cwd: root }, sdk);
  assert.ok(v1Snap);
  assert.equal(v1Snap.length, 2);
  assert.equal(v1Snap[0].content, "Legacy prompt");
  assert.equal(v1Snap[1].role, "custom");
  assert.equal(await readFile(v1File, "utf8"), v1Raw, "disk snapshot read must stay strictly read-only");

  assert.equal(await project(v3File, { path: v3File, id: "wrong-id", cwd: root }, sdk), null);
  assert.equal(await project(v3File, { path: v3File, id: "snap-v3", cwd: "/other" }, sdk), null);
  assert.equal(await project(v3File, entry, {}), null);
  await writeFile(v3File, [v3Entries[0], { ...v3Entries[1], parentId: "m1" }].map(JSON.stringify).join("\n"));
  assert.equal(await project(v3File, entry), null);
  const file = await open(v3File, "r+");
  try {
    await file.truncate(MAX_SNAPSHOT_BYTES + 1);
    assert.equal(await readSavedSessionSnapshot(file, entry, sdk), null);
  } finally {
    await file.close();
  }
});

test("readSavedSessionSnapshot streams valid compacted sessions larger than 8 MiB and extracts sessionName", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-snap-large-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sdk = { parseSessionEntries, migrateSessionEntries, buildSessionContext };
  const largeFile = path.join(root, "large-compacted.jsonl");
  const ts = "2026-03-01T12:00:00.000Z";
  const bigChunk = "A".repeat(256 * 1024);
  const lines = [{ type: "session", version: 3, id: "snap-large", timestamp: ts, cwd: root }];
  let parentId = null;
  // ~9.2 MiB of pre-compaction tool results followed by a compaction summary and final turn.
  for (let i = 0; i < 36; i += 1) {
    const id = `old-${i}`;
    lines.push({
      type: "message", id, parentId, timestamp: ts,
      message: { role: "toolResult", toolCallId: `tc-${i}`, toolName: "read", content: [{ type: "text", text: bigChunk }], timestamp: i + 1 },
    });
    parentId = id;
  }
  lines.push({ type: "compaction", id: "cmp-1", parentId, timestamp: ts, summary: "Earlier work compacted.", firstKeptEntryId: "kept-u", tokensBefore: 90000 });
  lines.push({ type: "message", id: "kept-u", parentId: "cmp-1", timestamp: ts, message: { role: "user", content: "Continue after compaction", timestamp: 100 } });
  lines.push({
    type: "message", id: "kept-a", parentId: "kept-u", timestamp: ts,
    message: { role: "assistant", content: [{ type: "text", text: "Resumed cleanly." }], provider: "openai", model: "gpt-5", timestamp: 101 },
  });
  lines.push({ type: "session_info", id: "si-large", parentId: "kept-a", timestamp: ts, name: "Large Compacted Thread" });
  await writeFile(largeFile, `${lines.map((item) => JSON.stringify(item)).join("\n")}\n`);

  const file = await open(largeFile, "r");
  const meta = {};
  let snapshot;
  try {
    const info = await file.stat();
    assert.ok(info.size > 8 * 1024 * 1024, `expected > 8 MiB fixture, got ${info.size}`);
    snapshot = await readSavedSessionSnapshot(file, { path: largeFile, id: "snap-large", cwd: root }, sdk, { meta });
  } finally {
    await file.close();
  }
  const expected = SessionManager.open(largeFile, root).buildSessionContext().messages;
  assert.deepEqual(snapshot, expected);
  assert.equal(meta.sessionName, "Large Compacted Thread");
});

test("createSessionHistory persists scan cache to disk and invalidates on changes or corruption", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-disk-cache-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cacheFile = path.join(root, "cache", "session-history-cache.v1.json");
  const sessDir = path.join(root, "sessions");
  await mkdir(sessDir, { recursive: true });
  const ts = "2026-02-15T10:00:00.000Z";
  const fileA = path.join(sessDir, "a.jsonl");
  const fileB = path.join(sessDir, "b.jsonl");
  await writeFile(fileA, [
    { type: "session", version: 3, id: "disk-a", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Alpha prompt" } },
    { type: "session_info", id: "s1", parentId: "u1", timestamp: ts, name: "Alpha" },
  ].map(JSON.stringify).join("\n") + "\n");
  await writeFile(fileB, [
    { type: "session", version: 3, id: "disk-b", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Beta prompt" } },
  ].map(JSON.stringify).join("\n") + "\n");
  // Wait beyond the 25ms racy-stat window so files are cacheable on disk.
  await delay(40);

  const first = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null });
  const firstList = await first.list();
  await first.flushCache();
  assert.deepEqual(firstList.map((entry) => entry.title).sort(), ["Alpha", "Beta prompt"]);
  const rawCache = JSON.parse(await readFile(cacheFile, "utf8"));
  assert.equal(rawCache.version, 1);
  assert.equal(rawCache.entries.length, 2);

  // Fresh history instance loads the persisted cache and matches exactly.
  const rescanned = [];
  const second = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null, onFileScan: file => rescanned.push(file) });
  const secondList = await second.list();
  assert.deepEqual(secondList, firstList);
  assert.deepEqual(rescanned, [], "unchanged conversations load from disk after restart");

  // Updating fileA and deleting fileB invalidates the persisted cache cleanly.
  await writeFile(fileA, [
    { type: "session", version: 3, id: "disk-a", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Alpha prompt" } },
    { type: "session_info", id: "s1", parentId: "u1", timestamp: ts, name: "Alpha Renamed" },
  ].map(JSON.stringify).join("\n") + "\n");
  await rm(fileB);
  await delay(40);
  const third = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null });
  const thirdList = await third.list();
  await third.flushCache();
  assert.deepEqual(thirdList.map((entry) => entry.title), ["Alpha Renamed"]);

  // Corrupt cache file falls back cleanly to a fresh scan.
  await writeFile(cacheFile, "{not valid json");
  const fourth = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null });
  const fourthList = await fourth.list();
  assert.deepEqual(fourthList.map((entry) => entry.title), ["Alpha Renamed"]);
});

test("a named conversation needs user text before it can suggest a title", async t => {
  const { history, file, header } = await fixture(t);
  const empty = [header, { type: "session_info", name: "New" }, { type: "message", message: { role: "assistant", content: "Welcome" } }];
  await writeFile(file, empty.map(item => JSON.stringify(item)).join("\n"));
  assert.equal((await history.list())[0].hasMessages, false);
  await writeFile(file, [...empty, { type: "message", message: { role: "user", content: "Start here" } }].map(item => JSON.stringify(item)).join("\n"));
  assert.equal((await history.list())[0].hasMessages, true);
});

test("history entries carry a stat revision that changes when the file changes", async t => {
  const { history, file } = await fixture(t);
  const [before] = await history.list();
  await writeFile(file, (await readFile(file, "utf8")) + "\n" + JSON.stringify({ type: "session_info", name: "Renamed" }));
  const [after] = await history.list();
  assert.notEqual(after.revision, before.revision);
  assert.equal(after.title, "Renamed");
});

test("invalidate drops a mutated file and repeats scans that overlapped the mutation", async t => {
  const { history, file, selection } = await fixture(t);
  await history.list();
  assert.equal(history.findEntry(file)?.id, "saved");
  // Start a scan, delete the file while it runs, then invalidate: the
  // response must reflect the deletion, never the pre-mutation state.
  const listing = history.list();
  await rm(file);
  history.invalidate([file]);
  assert.equal(history.findEntry(file), null, "the catalog forgets the file immediately");
  assert.deepEqual(await listing, []);
  await assert.rejects(history.open(selection), { statusCode: 409 });
});

test("a mutation reservation blocks launches, and a deleted path never relaunches", async t => {
  const { history, selection, file, opened } = await fixture(t);
  await history.list();
  const key = history.reservations.key(file);
  const release = history.reservations.reserveMutation([key]);
  await assert.rejects(history.open(selection), { statusCode: 409 });
  release();
  assert.deepEqual(opened, []);

  // A launcher that lost a race against a delete must not let Pi create a new file.
  history.reservations.markDeleted(key);
  await rm(file);
  let launched = false;
  await assert.rejects(history.openOnce(file, () => { launched = true; }), { statusCode: 404 });
  assert.equal(launched, false);

  // An open in progress makes a concurrent delete or rename fail fast.
  let finish;
  const pending = history.openOnce(path.join(path.dirname(file), "other.jsonl"), () => new Promise(resolve => { finish = resolve; }));
  assert.throws(() => history.reservations.reserveMutation([history.reservations.key(path.join(path.dirname(file), "other.jsonl"))]), { statusCode: 409 });
  await delay(0);
  finish({ id: "other" });
  assert.deepEqual(await pending, { id: "other" });
});

test("invalidate matches linked and aliased paths without a realpath per cached file", async t => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-history-invalidate-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const realDir = path.join(base, "real");
  const linkedDir = path.join(base, "linked");
  await mkdir(realDir);
  // A junction needs no symlink privilege on Windows and models a linked profile root.
  await symlink(realDir, linkedDir, process.platform === "win32" ? "junction" : "dir");
  const ts = "2026-02-15T10:00:00.000Z";
  const count = 24;
  for (let index = 0; index < count; index += 1) {
    await writeFile(path.join(realDir, `s${index}.jsonl`), [
      { type: "session", version: 3, id: `s${index}`, timestamp: ts, cwd: base },
      { type: "message", message: { role: "user", content: `Prompt ${index}` } },
    ].map(item => JSON.stringify(item)).join("\n"));
  }
  // Leave the racy-stat window so every file enters the scan cache.
  await delay(40);
  const rescanned = [];
  const history = createSessionHistory({
    root: linkedDir, customDir: linkedDir, findOpen: () => null, resume: () => null,
    onFileScan: file => rescanned.push(path.basename(file)),
  });
  assert.equal((await history.list()).length, count);
  rescanned.length = 0;
  assert.equal((await history.list()).length, count);
  assert.deepEqual(rescanned, [], "warm list serves every file from the scan cache");

  const target = path.join(linkedDir, "s3.jsonl");
  const alias = process.platform === "win32" ? target.toUpperCase() : target;
  const nativeRealpath = realpathSync.native;
  let calls = 0;
  realpathSync.native = function countedRealpath(...args) {
    calls += 1;
    return nativeRealpath.apply(this, args);
  };
  try {
    history.invalidate([alias]);
  } finally {
    realpathSync.native = nativeRealpath;
  }
  assert.ok(calls <= 1, `invalidation resolved only its own argument, not ${calls - 1} cached files`);
  assert.equal(history.findEntry(target), null, "the catalog drops the linked alias");
  assert.equal(history.findEntry(path.join(realDir, "s4.jsonl"))?.id, "s4", "other entries stay");
  const entries = await history.list();
  assert.equal(entries.length, count);
  assert.deepEqual(rescanned, ["s3.jsonl"], "only the invalidated file leaves the scan cache");
});

test("disk cache validates rows individually, preserves adjacent good entries, and rebuilds incompatible rows once", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-cache-validate-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cacheFile = path.join(root, "cache", "session-history-cache.v1.json");
  const sessDir = path.join(root, "sessions");
  const missingCwd = path.join(root, "gone-project");
  await mkdir(sessDir, { recursive: true });
  const ts = "2026-02-20T10:00:00.000Z";

  const fileGood = path.join(sessDir, "good.jsonl");
  const fileEmpty = path.join(sessDir, "empty.jsonl");
  const fileBroken = path.join(sessDir, "broken.jsonl");
  const fileHidden = path.join(sessDir, "hidden.jsonl");
  const fileAbsentHasMessages = path.join(sessDir, "legacy-no-has-messages.jsonl");
  const fileBadTuple = path.join(sessDir, "bad-tuple.jsonl");
  const fileBadModified = path.join(sessDir, "bad-modified.jsonl");

  await writeFile(fileGood, [
    { type: "session", version: 3, id: "good-id", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Good prompt" } },
  ].map(JSON.stringify).join("\n") + "\n");
  await writeFile(fileEmpty, [
    { type: "session", version: 3, id: "empty-id", timestamp: ts, cwd: root },
  ].map(JSON.stringify).join("\n") + "\n");
  await writeFile(fileBroken, "not valid session jsonl\n");
  await writeFile(fileHidden, [
    { type: "session", version: 3, id: "hidden-id", timestamp: ts, cwd: missingCwd },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Hidden prompt" } },
  ].map(JSON.stringify).join("\n") + "\n");
  await writeFile(fileAbsentHasMessages, [
    { type: "session", version: 3, id: "legacy-id", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Legacy prompt" } },
  ].map(JSON.stringify).join("\n") + "\n");
  await writeFile(fileBadTuple, [
    { type: "session", version: 3, id: "tuple-id", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Tuple prompt" } },
  ].map(JSON.stringify).join("\n") + "\n");
  await writeFile(fileBadModified, [
    { type: "session", version: 3, id: "mod-id", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Modified prompt" } },
  ].map(JSON.stringify).join("\n") + "\n");
  await delay(40);

  // Seed a clean v1 cache first.
  const seed = createSessionHistory({ root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null });
  const seedCatalog = await seed.listCatalog();
  await seed.flushCache();
  assert.equal(seedCatalog.complete, true);
  assert.equal(seedCatalog.sessions.find((entry) => entry.id === "empty-id")?.hasMessages, false);
  assert.deepEqual(seedCatalog.hiddenPaths, [canonicalSessionPath(fileHidden)]);

  // Verify a fresh restart performs zero reads for all unchanged files (valid, empty, negative, hidden).
  const warmRestartScans = [];
  const warmRestart = createSessionHistory({
    root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null,
    onFileScan: (file) => warmRestartScans.push(path.basename(file)),
  });
  const warmCatalog = await warmRestart.listCatalog();
  assert.deepEqual(warmRestartScans, [], "valid v1 cache must serve all unchanged files with zero rescans");
  assert.deepEqual(warmCatalog, seedCatalog);

  // Edit one file and verify exactly one rescan occurs.
  await writeFile(fileGood, [
    { type: "session", version: 3, id: "good-id", timestamp: ts, cwd: root },
    { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: "Good prompt" } },
    { type: "session_info", id: "s1", parentId: "u1", timestamp: ts, name: "Edited Good" },
  ].map(JSON.stringify).join("\n") + "\n");
  await delay(40);
  const oneEditScans = [];
  const afterEdit = createSessionHistory({
    root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null,
    onFileScan: (file) => oneEditScans.push(path.basename(file)),
  });
  const editedList = await afterEdit.list();
  await afterEdit.flushCache();
  assert.deepEqual(oneEditScans, ["good.jsonl"], "editing one file rescans only that file");
  assert.equal(editedList.find((entry) => entry.id === "good-id")?.title, "Edited Good");

  // Build a mixed cache file with good entries alongside malformed rows:
  // absent hasMessages, bad stat integer encodings, invalid modified, bad path match, relative missingFolderCwd.
  const raw = JSON.parse(await readFile(cacheFile, "utf8"));
  const byBase = new Map(raw.entries.map((row) => [path.basename(row[0]), row]));
  const legacyRow = structuredClone(byBase.get("legacy-no-has-messages.jsonl"));
  delete legacyRow[2].hasMessages;
  const badTupleRow = structuredClone(byBase.get("bad-tuple.jsonl"));
  badTupleRow[1][0] = "0x10"; // invalid hex encoding that BigInt() would otherwise accept
  const badModifiedRow = structuredClone(byBase.get("bad-modified.jsonl"));
  badModifiedRow[2].modified = "not-a-parseable-date";
  const omittedModifiedRow = structuredClone(byBase.get("empty.jsonl"));
  delete omittedModifiedRow[2].modified;

  const mixedEntries = [
    byBase.get("good.jsonl"),
    omittedModifiedRow, // valid entry with optional modified omitted
    byBase.get("broken.jsonl"), // null negative entry
    byBase.get("hidden.jsonl"), // absolute missingFolderCwd sentinel
    legacyRow,
    badTupleRow,
    badModifiedRow,
    // Extra malformed rows that must be dropped individually without hurting adjacent good entries:
    [path.join(sessDir, "empty-tuple.jsonl"), ["", "1", "1", "1", "1"], null],
    [path.join(sessDir, "space-tuple.jsonl"), [" 1", "1", "1", "1", "1"], null],
    [path.join(sessDir, "neg-size.jsonl"), ["1", "1", "-5", "1", "1"], null],
    [path.join(sessDir, "leading-zero.jsonl"), ["01", "1", "1", "1", "1"], null],
    [path.join(sessDir, "float-tuple.jsonl"), ["1", "1", "1.5", "1", "1"], null],
    [path.join(sessDir, "num-tuple.jsonl"), [1, 2, 3, 4, 5], null],
    [path.join(sessDir, "bad-sentinel.jsonl"), ["1", "1", "1", "1", "1"], { missingFolderCwd: "relative/dir" }],
    [path.join(sessDir, "mismatch-path.jsonl"), ["1", "1", "1", "1", "1"], {
      path: path.join(sessDir, "other.jsonl"), id: "x", cwd: root, title: "X", hasMessages: false, sortTime: 1,
    }],
    [path.join(sessDir, "nan-sort.jsonl"), ["1", "1", "1", "1", "1"], {
      path: path.join(sessDir, "nan-sort.jsonl"), id: "x", cwd: root, title: "X", hasMessages: false, sortTime: null,
    }],
    [path.join(sessDir, "nested", "wrong-depth.jsonl"), ["1", "1", "1", "1", "1"], null],
    [`${sessDir}${path.sep}..${path.sep}outside.jsonl`, ["1", "1", "1", "1", "1"], null],
    [path.join(root, "outside-root.jsonl"), ["1", "1", "1", "1", "1"], null],
    "not-a-row-tuple",
  ];
  await writeFile(cacheFile, JSON.stringify({ ...raw, entries: mixedEntries }));

  const mixedScans = [];
  const mixedHistory = createSessionHistory({
    root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null,
    onFileScan: (file) => mixedScans.push(path.basename(file)),
  });
  const mixedCatalog = await mixedHistory.listCatalog();
  await mixedHistory.flushCache();
  assert.equal(mixedCatalog.complete, true);
  assert.deepEqual(
    mixedScans.sort(),
    ["bad-modified.jsonl", "bad-tuple.jsonl", "legacy-no-has-messages.jsonl"],
    "only malformed rows are rescanned; adjacent good, empty, negative, and hidden sentinel entries warm-hit",
  );
  assert.deepEqual(mixedCatalog.hiddenPaths, [canonicalSessionPath(fileHidden)]);

  // The rebuilt cache on disk must now warm-hit everything with zero rescans on the next restart.
  const postRebuildScans = [];
  const postRebuild = createSessionHistory({
    root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null,
    onFileScan: (file) => postRebuildScans.push(path.basename(file)),
  });
  const postRebuildCatalog = await postRebuild.listCatalog();
  assert.deepEqual(postRebuildScans, [], "incompatible entries are rebuilt once and persisted cleanly");
  assert.deepEqual(postRebuildCatalog, mixedCatalog);

  // Malformed valid JSON (wrong shape / version / flat / root) falls back cleanly and rebuilds once.
  for (const invalidPayload of [
    "null",
    "[]",
    JSON.stringify({ version: 2, root: sessDir, flat: true, entries: [] }),
    JSON.stringify({ version: 1, root: sessDir, flat: false, entries: raw.entries }),
    JSON.stringify({ version: 1, root: path.join(root, "other-root"), flat: true, entries: raw.entries }),
    "{corrupt-json",
  ]) {
    await writeFile(cacheFile, invalidPayload);
    const scans = [];
    const instance = createSessionHistory({
      root: sessDir, customDir: sessDir, cacheFile, findOpen: () => null, resume: () => null,
      onFileScan: (file) => scans.push(path.basename(file)),
    });
    const list = await instance.list();
    await instance.flushCache();
    assert.equal(list.length, 5);
    assert.equal(scans.length, 7, "incompatible top-level cache rescans all files once");
  }
});

test("warm() handoff detects externally added and removed sessions in flat and per-project layouts without rescanning unchanged files", async t => {
  const base = await mkdtemp(path.join(tmpdir(), "webui-history-warm-fresh-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const ts = "2026-03-01T10:00:00.000Z";
  const makeSession = (id, prompt) =>
    [
      { type: "session", version: 3, id, timestamp: ts, cwd: base },
      { type: "message", id: "u1", parentId: null, timestamp: ts, message: { role: "user", content: prompt } },
    ].map(JSON.stringify).join("\n") + "\n";

  // Flat layout: 1 session before warm, add 2nd before first list() -> immediately sees both, zero rescan of 1st.
  const flatRoot = path.join(base, "flat");
  await mkdir(flatRoot);
  const flatA = path.join(flatRoot, "a.jsonl");
  const flatB = path.join(flatRoot, "b.jsonl");
  await writeFile(flatA, makeSession("flat-a", "Flat A"));
  await delay(40);

  const flatScans = [];
  const flatHistory = createSessionHistory({
    root: flatRoot,
    customDir: flatRoot,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => flatScans.push(path.basename(file)),
  });
  await flatHistory.warm();
  assert.deepEqual(flatScans, ["a.jsonl"]);
  flatScans.length = 0;

  await writeFile(flatB, makeSession("flat-b", "Flat B"));
  const flatFirst = await flatHistory.list();
  assert.deepEqual(flatFirst.map((entry) => entry.id).sort(), ["flat-a", "flat-b"]);
  assert.deepEqual(flatScans, ["b.jsonl"], "flat refresh scans only new file and keeps unchanged file warm-cached");

  // Per-project layout: 1 session before warm, add 2nd in same project before first list() -> immediately sees both.
  const projRoot = path.join(base, "projects");
  const projA = path.join(projRoot, "--proj-a--");
  await mkdir(projA, { recursive: true });
  const projFile1 = path.join(projA, "one.jsonl");
  const projFile2 = path.join(projA, "two.jsonl");
  await writeFile(projFile1, makeSession("proj-1", "Project 1"));
  await delay(40);

  const projScans = [];
  const projHistory = createSessionHistory({
    root: projRoot,
    customDir: undefined,
    findOpen: () => null,
    resume: () => null,
    onFileScan: (file) => projScans.push(path.basename(file)),
  });
  await projHistory.warm();
  assert.deepEqual(projScans, ["one.jsonl"]);
  projScans.length = 0;

  await writeFile(projFile2, makeSession("proj-2", "Project 2"));
  const projFirst = await projHistory.list();
  assert.deepEqual(projFirst.map((entry) => entry.id).sort(), ["proj-1", "proj-2"]);
  assert.deepEqual(projScans, ["two.jsonl"], "per-project refresh scans only new file and keeps unchanged file warm-cached");

  // External removal after warm() is also immediately reflected on first list().
  await delay(40);
  await projHistory.warm();
  projScans.length = 0;
  await rm(projFile2);
  const projAfterRm = await projHistory.list();
  assert.deepEqual(projAfterRm.map((entry) => entry.id), ["proj-1"]);
  assert.deepEqual(projScans, [], "removing a file does not rescan remaining unchanged file");
});

test("resumeSaved guards pending joins, rechecks disk after awaits and before spawn, and coalesces matching opens", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-resume-race-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "shared.jsonl");
  const writeSession = async (id, extraLines = []) => {
    const lines = [
      { type: "session", version: 3, id, cwd: root, timestamp: new Date().toISOString() },
      { type: "message", id: `${id}-u1`, parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: `Prompt ${id}` } },
      ...extraLines,
    ];
    await writeFile(`${file}.tmp`, `${lines.map((item) => JSON.stringify(item)).join("\n")}\n`);
    await rename(`${file}.tmp`, file);
  };

  // 1. Mismatched concurrent open during prepareSnapshot + atomic file swap (sidebar-pending-probe scenario).
  const starts = [];
  const opened = [];
  let releasePrep;
  let prepReached;
  const history = createSessionHistory({
    root,
    customDir: root,
    findOpen: (p) => opened.find((tab) => tab.sessionFile === p) || null,
    resume: (entry, { beforeLaunch }) => {
      beforeLaunch?.();
      starts.push(entry.id);
      const tab = { id: `tab-${entry.id}`, sessionFile: entry.path, sessionId: entry.id };
      opened.push(tab);
      return tab;
    },
  });

  await writeSession("A");
  await history.list();
  const prepPromise = new Promise((resolve) => { prepReached = resolve; });
  const holdPromise = new Promise((resolve) => { releasePrep = resolve; });
  const openA = history.open({ sessionPath: file, sessionId: "A" }, async () => {
    prepReached();
    await holdPromise;
  });
  await prepPromise;

  await writeSession("B");
  history.invalidate([file]);
  await history.list();

  // Both sidebar request for B and legacy path-only picker request (reads B on disk) must reject 409 without joining A.
  await assert.rejects(history.open({ sessionPath: file, sessionId: "B" }), { statusCode: 409 });
  await assert.rejects(history.resumeSaved({ sessionPath: file, requireCatalog: false, source: "picker" }), { statusCode: 409 });

  releasePrep();
  await assert.rejects(openA, { statusCode: 409 });
  assert.deepEqual(starts, [], "neither stale A nor conflicting B should launch during replacement race");

  // Once the failed reservation clears, opening B succeeds cleanly.
  const launchedB = await history.resumeSaved({ sessionPath: file, sessionId: "B", requireCatalog: true, source: "sidebar" });
  assert.equal(launchedB.launched, true);
  assert.equal(launchedB.tab.sessionId, "B");
  assert.deepEqual(starts, ["B"]);

  // Live owner mismatch: B is live, replace disk with C, reject both sidebar C and path-only picker without launching.
  await writeSession("C");
  history.invalidate([file]);
  await history.list();
  await assert.rejects(history.open({ sessionPath: file, sessionId: "C" }), { statusCode: 409 });
  await assert.rejects(history.resumeSaved({ sessionPath: file, requireCatalog: false, source: "picker" }), { statusCode: 409 });
  assert.deepEqual(starts, ["B"]);

  // 2. Matching concurrent opens (sidebar + legacy path-only picker) launch once; only initiator gets snapshot.
  opened.length = 0;
  starts.length = 0;
  let releaseMatch;
  let matchReached;
  const matchReady = new Promise((resolve) => { matchReached = resolve; });
  const matchHold = new Promise((resolve) => { releaseMatch = resolve; });
  const firstC = history.resumeSaved({
    sessionPath: file,
    sessionId: "C",
    requireCatalog: true,
    source: "sidebar",
    prepareSnapshot: async () => {
      matchReached();
      await matchHold;
      return { messages: [{ role: "user", content: "Prompt C" }] };
    },
  });
  await matchReady;
  const secondC = history.resumeSaved({
    sessionPath: file,
    sessionId: "C",
    requireCatalog: true,
    source: "sidebar",
    prepareSnapshot: async () => ({ messages: [{ role: "user", content: "Should not run" }] }),
  });
  const thirdPickerC = history.resumeSaved({
    sessionPath: file,
    requireCatalog: false,
    source: "picker",
    prepareSnapshot: async () => ({ messages: [{ role: "user", content: "Should not run" }] }),
  });
  releaseMatch();
  const [res1, res2, res3] = await Promise.all([firstC, secondC, thirdPickerC]);
  assert.deepEqual(starts, ["C"], "matching concurrent sidebar and picker opens must launch once");
  assert.equal(res1.tab, res2.tab);
  assert.equal(res1.tab, res3.tab);
  assert.equal(res1.launched, true);
  assert.equal(res1.snapshotMessages?.length, 1);
  assert.equal(res2.launched, false);
  assert.equal(res2.snapshotMessages, null);
  assert.equal(res3.launched, false);
  assert.equal(res3.snapshotMessages, null);

  // 3. Generic unverified openOnce holding the reservation blocks verified resumeSaved with 409.
  opened.length = 0;
  let releaseGeneric;
  const genericPromise = history.openOnce(file, () => new Promise((resolve) => { releaseGeneric = resolve; }));
  await assert.rejects(history.resumeSaved({ sessionPath: file, sessionId: "C", requireCatalog: true }), { statusCode: 409 });
  releaseGeneric({ id: "generic-tab", sessionFile: file });
  await genericPromise;

  // 4. Synchronous pre-spawn beforeLaunch guard catches a replacement right before child spawn.
  opened.length = 0;
  starts.length = 0;
  const historyWithLateSwap = createSessionHistory({
    root,
    customDir: root,
    findOpen: () => null,
    resume: async (entry, { beforeLaunch }) => {
      await writeSession("D");
      beforeLaunch();
      starts.push(entry.id);
      return { id: `tab-${entry.id}`, sessionFile: entry.path, sessionId: entry.id };
    },
  });
  await historyWithLateSwap.list();
  await assert.rejects(
    historyWithLateSwap.resumeSaved({ sessionPath: file, sessionId: "C", requireCatalog: true }),
    { statusCode: 409 },
  );
  assert.deepEqual(starts, [], "synchronous beforeLaunch must abort before spawn when file changes after prep");
});

test("resumeSaved with verifyOpenOwner rejects none, conflict, or wrong tab after launch, reuse, and pending join", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-history-post-await-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fileA = path.join(root, "post-await-a.jsonl");
  await writeFile(fileA, [
    { type: "session", version: 3, id: "A", cwd: root, timestamp: new Date().toISOString() },
    { type: "message", id: "a-u1", parentId: null, timestamp: new Date().toISOString(), message: { role: "user", content: "Prompt A" } },
  ].map(JSON.stringify).join("\n") + "\n");

  // 1. Even if resume() returns a tab object without throwing, if verifyOpenOwner reports
  //    none / conflict / mismatch / different tab after await, BOTH initiator and joiner reject 409.
  for (const postStatus of [
    { status: "none" },
    { status: "conflict", code: "TARGET_BUSY", reason: "closing" },
    { status: "mismatch", code: "SESSION_IDENTITY_MISMATCH", reason: "rpc_identity_mismatch" },
    { status: "match", tab: { id: "different-tab", sessionFile: fileA, sessionId: "A" } },
  ]) {
    let phase = "before";
    let releaseResume;
    let resumeStarted;
    const started = new Promise((resolve) => { resumeStarted = resolve; });
    const hold = new Promise((resolve) => { releaseResume = resolve; });
    const history = createSessionHistory({
      root,
      customDir: root,
      verifyOpenOwner: () => (phase === "before" ? { status: "none" } : postStatus),
      resume: async (entry) => {
        resumeStarted();
        await hold;
        phase = "after";
        return { id: "launched-tab", sessionFile: entry.path, sessionId: entry.id };
      },
    });
    await history.list();
    const first = history.resumeSaved({
      sessionPath: fileA,
      sessionId: "A",
      requireCatalog: true,
      prepareSnapshot: async () => ({ messages: [{ role: "user", content: "Snapshot A" }] }),
    });
    await started;
    const second = history.resumeSaved({ sessionPath: fileA, sessionId: "A", requireCatalog: true });
    // Let the joiner finish inspecting disk and attach to the pending launch before releasing.
    await delay(25);
    releaseResume();
    await assert.rejects(first, { statusCode: 409 }, `initiator must reject when post-launch owner is ${postStatus.status}`);
    await assert.rejects(second, { statusCode: 409 }, `joiner must reject when post-launch owner is ${postStatus.status}`);
  }

  // 2. Reuse path rejects 409 when live owner changes generation or disappears during onResumed.
  const tabA = { id: "tab-reuse-a", sessionFile: fileA, sessionId: "A" };
  let ownerState = { status: "match", tab: tabA, generation: 1 };
  const historyReuse = createSessionHistory({
    root,
    customDir: root,
    verifyOpenOwner: () => ownerState,
    resume: () => { throw new Error("reuse must not launch"); },
    onResumed: async () => {
      ownerState = { status: "match", tab: tabA, generation: 2 };
      return { ok: true };
    },
  });
  await historyReuse.list();
  await assert.rejects(
    historyReuse.resumeSaved({ sessionPath: fileA, sessionId: "A", requireCatalog: true }),
    (err) => err?.statusCode === 409 && err?.code === "STALE_IDENTITY",
  );
});

test("sessionFileRevision matches createHash(sha256) base64url prefix across stat tuples", () => {
  assert.equal(sessionFileRevision(null), "");
  assert.equal(sessionFileRevision(undefined), "");
  const samples = [
    { dev: 0n, ino: 0n, size: 0n, mtimeNs: 0n, ctimeNs: 0n },
    { dev: 2049n, ino: 18446744073709551615n, size: 65536n, mtimeNs: 1770000000123456789n, ctimeNs: 1770000000987654321n },
    { dev: 42n, ino: 99n, size: 128n, mtimeNs: -1000n, ctimeNs: -500n },
    { dev: 1n, size: 5n },
  ];
  for (const stats of samples) {
    const input = `${stats.dev ?? ""}:${stats.ino ?? ""}:${stats.size ?? ""}:${stats.mtimeNs ?? ""}:${stats.ctimeNs ?? ""}`;
    const expected = `r1.${createHash("sha256").update(input).digest("base64url").slice(0, 32)}`;
    assert.equal(sessionFileRevision(stats), expected);
  }
});
