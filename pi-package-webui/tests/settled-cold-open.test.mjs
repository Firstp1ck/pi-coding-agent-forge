import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fakePiCli, startSessionServer } from "./fixtures/settled-session-server.mjs";

function makeSampleSession({ id, cwd, turns = 4 }) {
  const baseMs = Date.UTC(2026, 4, 1, 10, 0, 0);
  const lines = [{ type: "session", version: 3, id, timestamp: new Date(baseMs).toISOString(), cwd }];
  let parentId = null;
  for (let i = 0; i < turns; i += 1) {
    const u = `u-${i}`, a = `a-${i}`;
    lines.push({
      type: "message", id: u, parentId, timestamp: new Date(baseMs + i * 60_000).toISOString(),
      message: { role: "user", content: `Prompt ${i + 1}`, timestamp: baseMs + i * 60_000 },
    });
    lines.push({
      type: "message", id: a, parentId: u, timestamp: new Date(baseMs + i * 60_000 + 5_000).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text: `Answer ${i + 1}` }],
        api: "openai-responses", provider: "openai", model: "gpt-5",
        usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop", timestamp: baseMs + i * 60_000 + 5_000,
      },
    });
    parentId = a;
  }
  lines.push({ type: "session_info", id: "si-1", parentId, timestamp: new Date(baseMs + turns * 60_000).toISOString(), name: `Thread ${id}` });
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

test("real Pi cold open projects the live transcript only for a new title selection", async (t) => {
  const srv = await startSessionServer({ supervised: true });
  t.after(srv.close);
  const sess1 = path.join(srv.sessions, "cold-1.jsonl");
  const sess2 = path.join(srv.sessions, "cold-2.jsonl");
  await writeFile(sess1, makeSampleSession({ id: "cold-1", cwd: srv.project, turns: 5 }));
  await writeFile(sess2, makeSampleSession({ id: "cold-2", cwd: srv.project, turns: 3 }));

  const list = await srv.jsonFetch("/api/tabs/history");
  assert.equal(list.status, 200);
  assert.equal(list.json.data.sessions.length, 2);

  const opened = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sess1, sessionId: "cold-1", includeSnapshot: true },
  });
  assert.equal(opened.status, 200);
  const { tab, initialSnapshot } = opened.json.data;
  assert.ok(tab?.id);
  assert.equal(tab.sessionFile, sess1);
  assert.ok(initialSnapshot, "fresh cold open with includeSnapshot:true should return initialSnapshot");
  assert.equal(initialSnapshot.messages.length, 10);

  const stateRes = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
  assert.equal(stateRes.status, 200);
  assert.equal(stateRes.json.success, true);
  assert.equal(stateRes.json.data.sessionId, "cold-1");
  assert.ok(stateRes.json.data.messageCount >= initialSnapshot.messages.length);

  const msgRes = await srv.jsonFetch(`/api/messages?tab=${encodeURIComponent(tab.id)}`);
  assert.equal(msgRes.status, 200);
  assert.deepEqual(msgRes.json.data.messages, initialSnapshot.messages);

  const reopened = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sess1, sessionId: "cold-1", includeSnapshot: true },
  });
  assert.equal(reopened.status, 200);
  assert.equal(reopened.json.data.tab.id, tab.id);
  assert.equal(reopened.json.data.initialSnapshot, undefined);

  const unsettled = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sess2, sessionId: "cold-2", includeSnapshot: false },
  });
  assert.equal(unsettled.status, 200);
  assert.equal(unsettled.json.data.initialSnapshot, undefined);
  const state2 = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(unsettled.json.data.tab.id)}`);
  assert.equal(state2.status, 200);
  assert.equal(state2.json.data.sessionId, "cold-2");
});

test("cold-open error paths reject invalid/missing sessions cleanly and surface early Pi crashes", async (t) => {
  const crashDir = await mkdtemp(path.join(tmpdir(), "webui-crash-bin-"));
  t.after(() => rm(crashDir, { recursive: true, force: true }));
  const crashingPi = path.join(crashDir, "crash-pi.mjs");
  await writeFile(crashingPi, `#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
if (process.argv.includes("--session")) {
  await delay(40);
  process.stderr.write("simulated startup crash\\n");
  process.exit(1);
}
// Stay alive for initial startup tab if any
import { createInterface } from "node:readline";
createInterface({ input: process.stdin }).on("line", (line) => {
  const c = JSON.parse(line);
  process.stdout.write(JSON.stringify({ type: "response", id: c.id, command: c.type, success: true, data: { isStreaming: false, isCompacting: false } }) + "\\n");
});
`);
  await chmod(crashingPi, 0o755);

  const srv = await startSessionServer({ piBin: crashingPi });
  t.after(srv.close);
  const goodPath = path.join(srv.sessions, "good.jsonl");
  const changedPath = path.join(srv.sessions, "changed.jsonl");
  const missingPath = path.join(srv.sessions, "missing.jsonl");
  await writeFile(goodPath, makeSampleSession({ id: "good", cwd: srv.project, turns: 1 }));
  await writeFile(changedPath, makeSampleSession({ id: "changed", cwd: srv.project, turns: 1 }));
  await writeFile(missingPath, makeSampleSession({ id: "missing", cwd: srv.project, turns: 1 }));

  await srv.jsonFetch("/api/tabs/history");

  // Mutate changedPath header and remove missingPath after catalog scan
  await writeFile(changedPath, makeSampleSession({ id: "changed-v2", cwd: srv.project, turns: 1 }));
  await rm(missingPath);

  const changedRes = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: changedPath, sessionId: "changed", includeSnapshot: true },
  });
  assert.equal(changedRes.status, 409);

  const missingRes = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: missingPath, sessionId: "missing", includeSnapshot: true },
  });
  assert.equal(missingRes.status, 404);

  // Early Pi crash after spawn surfaces via /api/state fallback (not hanging or silently claiming running)
  const opened = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: goodPath, sessionId: "good", includeSnapshot: true },
  });
  assert.equal(opened.status, 200);
  const tabId = opened.json.data.tab.id;
  await delay(250);
  const stateAfterCrash = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tabId)}`);
  assert.equal(stateAfterCrash.json.rpcRunning, false, "crashed Pi must surface non-running fallback on /api/state");
  const tabsAfterCrash = await srv.jsonFetch("/api/tabs");
  const crashedTab = tabsAfterCrash.json.data.tabs.find((tab) => tab.id === tabId);
  assert.equal(crashedTab?.running, false, "crashed Pi tab must report running=false");
});

test("a slow Pi accepts a follow-up sent immediately after opening a saved session", async (t) => {
  const srv = await startSessionServer({
    piBin: fakePiCli,
    startupDelayMs: 250,
    extraEnv: { FAKE_PI_SESSION_OWNERSHIP: "1", FAKE_PI_CONTINUITY_MODE: "1" },
  });
  t.after(srv.close);
  const sess = path.join(srv.sessions, "fifo.jsonl");
  await writeFile(sess, makeSampleSession({ id: "fifo", cwd: srv.project, turns: 2 }));
  await srv.jsonFetch("/api/tabs/history");

  const opened = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sess, sessionId: "fifo", includeSnapshot: true },
  });
  assert.equal(opened.status, 200);
  assert.ok(opened.json.data.initialSnapshot);
  const tabId = opened.json.data.tab.id;

  // Send prompt immediately while slow-fake-pi is still booting (~250ms)
  const promptRes = await srv.jsonFetch(`/api/prompt?tab=${encodeURIComponent(tabId)}`, {
    method: "POST",
    body: { message: "Immediate follow-up during boot", requestId: "boot-fifo-12345678" },
  });
  assert.equal(promptRes.status, 200);
  assert.equal(promptRes.json.success, true);
});
