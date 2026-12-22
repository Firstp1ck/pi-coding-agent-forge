import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkpointBefore, createSessionRewindService, parseAttachedFiles } from "../lib/server/session-rewind.mjs";

const user = (id, parentId, content, timestamp = 1) => ({ type: "message", id, parentId, message: { role: "user", content, timestamp } });

function service(options = {}) {
  const session = { entries: options.entries || [user("u1", null, "one")], leafId: options.leafId || "u1" };
  const calls = [];
  const rewind = createSessionRewindService({
    agent: "pi", noSession: false, startCwd: "/start", uploadRoot: options.uploadRoot || "/uploads",
    attachmentLimits: { files: 2, fileBytes: 100, totalBytes: 150 },
    makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
    currentSessionState: async () => ({ sessionId: "s1" }),
    safeRpcResponse: async () => ({ success: true, data: session }),
    sendWebuiHelperCommand: async (_tab, action) => { calls.push(action); return options.helper(action, session); },
    getOpenTabs: () => [], tabBusyReason: () => "", tabFileActivityReason: () => "",
    invalidateTabMessagesCache: () => {}, onRewound: async () => {}, requestTimeoutMs: 1000,
  });
  return { rewind, session, calls, body: { entryId: "u1", sessionId: "s1", leafId: session.leafId, files: "keep" } };
}

test("settles an unanswered rewind from what the agent really did", async () => {
  const answer = (state, moved) => (action, session) => {
    if (action === "session-rewind-status") return { state };
    if (moved) session.leafId = null;
    throw new Error("request timed out");
  };
  const moved = service({ helper: answer("done", true) });
  assert.equal((await moved.rewind.rewind({ cwd: "/x" }, moved.body)).durable, true);
  assert.deepEqual(moved.calls, ["session-rewind", "session-rewind-status"]);
  const unchanged = service({ helper: answer("failed", false) });
  await assert.rejects(unchanged.rewind.rewind({ cwd: "/x" }, unchanged.body), { statusCode: 409 });
  const running = service({ helper: answer("running", false) });
  await assert.rejects(running.rewind.rewind({ cwd: "/x" }, running.body), { statusCode: 502 });
});

test("only a local request may revert files", async () => {
  const { rewind, body, calls } = service({ helper: () => assert.fail("must not reach the agent") });
  await assert.rejects(rewind.rewind({ cwd: "/x" }, { ...body, files: "revert" }, { local: false }), { statusCode: 403 });
  assert.equal((await rewind.preview({ cwd: "/x" }, { entryId: "u1" }, { includeFiles: true, local: false })).files.available, false);
  assert.deepEqual(calls, []);
});

test("accepts metadata added after the dialog opened, but not new messages", async () => {
  const helper = (action, session) => { session.leafId = null; return { rewound: true, durable: true }; };
  const named = service({ helper, leafId: "n1", entries: [user("u1", null, "one"), { type: "session_info", id: "n1", parentId: "u1" }] });
  await named.rewind.rewind({ cwd: "/x" }, { ...named.body, leafId: "u1" });
  const continued = service({ helper, leafId: "u2", entries: [user("u1", null, "one"), user("u2", "u1", "two", 2)] });
  await assert.rejects(continued.rewind.rewind({ cwd: "/x" }, { ...continued.body, leafId: "u1" }), { statusCode: 409 });
});

test("never uses the checkpoint of an earlier message", () => {
  const checkpoint = { type: "custom", id: "c", customType: "webui-rewind-checkpoint", data: { id: "cp" } };
  assert.deepEqual(checkpointBefore([user("u1", "c", "one"), checkpoint], "u1"), { id: "cp" });
  assert.equal(checkpointBefore([user("u2", "u1", "two"), user("u1", "c", "one"), checkpoint], "u2"), null);
});

test("reads attachments only from the upload folder and reports the rest", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-rewind-service-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const uploads = path.join(root, "uploads");
  await mkdir(uploads);
  await writeFile(path.join(root, "secret.txt"), "secret");
  await writeFile(path.join(uploads, "ok.txt"), "ok");
  await writeFile(path.join(uploads, "big.txt"), "x".repeat(101));
  await symlink(path.join(root, "secret.txt"), path.join(uploads, "link.txt"));
  const line = (index, name, target) => `- ${index}. ${name} (text/plain, 1 B): saved at ${target}`;
  const text = `look\n\nAttached files:\n${[
    line(1, "ok.txt", path.join(uploads, "ok.txt")), line(2, "secret.txt", path.join(uploads, "../secret.txt")),
    line(3, "link.txt", path.join(uploads, "link.txt")), line(4, "big.txt", path.join(uploads, "big.txt")), line(5, "gone.txt", path.join(uploads, "gone.txt")),
  ].join("\n")}`;
  assert.equal(parseAttachedFiles(text).length, 5);
  const { rewind } = service({ uploadRoot: uploads, entries: [user("u1", null, text)] });
  const result = await rewind.attachments({ cwd: "/x" }, { entryId: "u1", sessionId: "s1" });
  assert.deepEqual(result.files.map((file) => file.name), ["ok.txt"]);
  assert.deepEqual(result.missing, ["secret.txt", "link.txt", "big.txt", "gone.txt"]);
  assert.equal(result.recoveredLines.length, 1);
});
