import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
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

test("snapshotDigest skips redundant message transfers without corrupting cache, and SSE omits read-only query payloads", async (t) => {
  const srv = await startSessionServer({ supervised: true });
  t.after(srv.close);
  const sess = path.join(srv.sessions, "digest-1.jsonl");
  await writeFile(sess, makeSampleSession({ id: "digest-1", cwd: srv.project, turns: 6 }));
  await delay(40);

  await srv.jsonFetch("/api/tabs/history");
  const opened = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: sess, sessionId: "digest-1", includeSnapshot: true },
  });
  assert.equal(opened.status, 200);
  const { tab, initialSnapshot } = opened.json.data;
  assert.match(initialSnapshot?.digest || "", /^[0-9a-f]{64}$/);
  assert.equal(initialSnapshot.messages.length, 12);

  // Connect SSE before querying messages/commands to confirm read-only query responses stay off the event stream.
  const sseAbort = new AbortController();
  const sseEvents = [];
  const sseStream = fetch(`${srv.baseURL}/api/events?tab=${encodeURIComponent(tab.id)}`, {
    signal: sseAbort.signal,
    headers: { accept: "text/event-stream" },
  }).then(async (res) => {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        for (const chunk of buf.split("\n\n")) {
          const line = chunk.split("\n").find((l) => l.startsWith("data:"));
          if (line) {
            try { sseEvents.push(JSON.parse(line.slice(5).trim())); } catch {}
          }
        }
        buf = buf.slice(buf.lastIndexOf("\n\n") + 2);
      }
    } catch {}
  });
  t.after(() => sseAbort.abort());

  // Wait for initial SSE connection handshake.
  await delay(100);

  // Matching snapshotDigest returns unchanged:true without sending the full transcript.
  const digestMatch = await srv.jsonFetch(`/api/messages?tab=${encodeURIComponent(tab.id)}&snapshotDigest=${initialSnapshot.digest}`);
  assert.equal(digestMatch.status, 200);
  assert.equal(digestMatch.json.data.unchanged, true);
  assert.equal(digestMatch.json.data.totalCount, 12);
  assert.equal(digestMatch.json.data.digest, initialSnapshot.digest);
  assert.equal(digestMatch.json.data.messages, undefined);

  // Immediately following full and delta fetches must still receive the real messages (cache not mutated by unchanged response).
  const fullAfterMatch = await srv.jsonFetch(`/api/messages?tab=${encodeURIComponent(tab.id)}&since=0`);
  assert.equal(fullAfterMatch.status, 200);
  assert.equal(fullAfterMatch.json.data.messages.length, 12);
  assert.deepEqual(fullAfterMatch.json.data.messages, initialSnapshot.messages);

  const tailAfterMatch = await srv.jsonFetch(`/api/messages?tab=${encodeURIComponent(tab.id)}&since=10`);
  assert.equal(tailAfterMatch.status, 200);
  assert.equal(tailAfterMatch.json.data.messages.length, 2);
  assert.equal(tailAfterMatch.json.data.totalCount, 12);

  // Mismatched snapshotDigest returns the full transcript.
  const wrongDigest = "0".repeat(64);
  const digestMiss = await srv.jsonFetch(`/api/messages?tab=${encodeURIComponent(tab.id)}&snapshotDigest=${wrongDigest}`);
  assert.equal(digestMiss.status, 200);
  assert.equal(digestMiss.json.data.unchanged, undefined);
  assert.equal(digestMiss.json.data.messages.length, 12);

  // Also query /api/commands and confirm neither get_messages nor get_commands responses echoed on SSE.
  const cmdRes = await srv.jsonFetch(`/api/commands?tab=${encodeURIComponent(tab.id)}`);
  assert.equal(cmdRes.status, 200);
  await delay(100);
  sseAbort.abort();
  await sseStream;
  const echoedReadonly = sseEvents.filter((evt) =>
    evt?.type === "response" && (evt.command === "get_messages" || evt.command === "get_commands")
  );
  assert.equal(echoedReadonly.length, 0, `read-only query responses must not be echoed on SSE, got: ${JSON.stringify(echoedReadonly.map((e) => e.command))}`);
});

test("POST /api/switch-session with includeSnapshot returns initialSnapshot and digest", async (t) => {
  const srv = await startSessionServer({ supervised: true });
  t.after(srv.close);
  const sess = path.join(srv.sessions, "resume-snap.jsonl");
  await writeFile(sess, makeSampleSession({ id: "resume-snap", cwd: srv.project, turns: 3 }));
  const tabsRes = await srv.jsonFetch("/api/tabs");
  const baseTabId = tabsRes.json.data.tabs[0].id;

  const switched = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(baseTabId)}`, {
    method: "POST",
    body: { sessionPath: sess, includeSnapshot: true },
  });
  assert.equal(switched.status, 200);
  assert.equal(switched.json.success, true);
  assert.equal(switched.json.data.initialSnapshot?.messages?.length, 6);
  assert.match(switched.json.data.initialSnapshot?.digest || "", /^[0-9a-f]{64}$/);
});

test("saved no-project open, Unsettle, and >1.5s Pi boot defer priming without duplicate get_state", async (t) => {
  const commandLogDir = await mkdtemp(path.join(tmpdir(), "webui-prime-log-"));
  t.after(() => rm(commandLogDir, { recursive: true, force: true }));
  const commandLog = path.join(commandLogDir, "commands.jsonl");
  const srv = await startSessionServer({
    piBin: fakePiCli,
    startupDelayMs: 1_700,
    extraEnv: {
      FAKE_PI_SESSION_OWNERSHIP: "1",
      FAKE_PI_CONTINUITY_MODE: "1",
      FAKE_PI_LOG_FILE: commandLog,
    },
  });
  t.after(srv.close);

  const noProjDir = path.join(srv.agent, "webui", "no-project", "11111111-2222-4333-8444-555555555555");
  await mkdir(noProjDir, { recursive: true });
  const noProjSess = path.join(srv.sessions, "no-proj-settled.jsonl");
  const unsettleSess = path.join(srv.sessions, "unsettle-settled.jsonl");
  await writeFile(noProjSess, makeSampleSession({ id: "no-proj-settled", cwd: noProjDir, turns: 2 }));
  await writeFile(unsettleSess, makeSampleSession({ id: "unsettle-settled", cwd: srv.project, turns: 2 }));
  await srv.jsonFetch("/api/tabs/history");

  const loggedBefore = (await readFile(commandLog, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const getStatesBefore = loggedBefore.filter((entry) => entry.direction === "command" && entry.type === "get_state").length;

  // 1. Saved no-project session returns initialSnapshot immediately while Pi boots for 1.7s.
  const tNoProj = performance.now();
  const openedNoProj = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: noProjSess, sessionId: "no-proj-settled", includeSnapshot: true },
  });
  const noProjPostMs = performance.now() - tNoProj;
  assert.equal(openedNoProj.status, 200);
  assert.equal(openedNoProj.json.data.tab.workspaceKind, "no-project");
  assert.equal(openedNoProj.json.data.initialSnapshot?.messages?.length, 4);
  assert.ok(noProjPostMs < 1_000, `saved no-project open should not wait for 1.7s Pi boot (took ${noProjPostMs.toFixed(1)}ms)`);

  // /api/state reuses background startupPrime (>1.5s boot) instead of timing out and sending a second get_state.
  const noProjState = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(openedNoProj.json.data.tab.id)}`);
  assert.equal(noProjState.status, 200);
  assert.equal(noProjState.json.success, true);

  // 2. Unsettle (includeSnapshot: false) also defers priming without blocking POST /api/tabs/history.
  const tUnsettle = performance.now();
  const openedUnsettle = await srv.jsonFetch("/api/tabs/history", {
    method: "POST",
    body: { sessionPath: unsettleSess, sessionId: "unsettle-settled", includeSnapshot: false },
  });
  const unsettlePostMs = performance.now() - tUnsettle;
  assert.equal(openedUnsettle.status, 200);
  assert.equal(openedUnsettle.json.data.initialSnapshot, undefined);
  assert.ok(unsettlePostMs < 1_000, `Unsettle should not wait for 1.7s Pi boot (took ${unsettlePostMs.toFixed(1)}ms)`);

  const unsettleState = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(openedUnsettle.json.data.tab.id)}`);
  assert.equal(unsettleState.status, 200);
  assert.equal(unsettleState.json.success, true);

  // Verify the two 1.7s-booting tabs each received one get_state during prime + /api/state (2 total, not 4).
  const loggedAfter = (await readFile(commandLog, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const addedGetStates = loggedAfter.filter((entry) => entry.direction === "command" && entry.type === "get_state").length - getStatesBefore;
  assert.equal(addedGetStates, 2, `deferred startupPrime must not time out at 1.5s and trigger duplicate get_state (saw ${addedGetStates} for 2 tabs)`);
});

test("fast and slow priming both preserve initialSnapshot on verified fresh launch for sidebar and picker, and omit it on reuse", async (t) => {
  for (const startupDelayMs of [0, 220]) {
    const srv = await startSessionServer({
      piBin: fakePiCli,
      startupDelayMs,
      extraEnv: { FAKE_PI_SESSION_OWNERSHIP: "1", FAKE_PI_CONTINUITY_MODE: "1" },
    });
    t.after(srv.close);

    const baseTabId = (await srv.jsonFetch("/api/tabs")).json.data.tabs[0].id;
    const label = startupDelayMs === 0 ? "fast" : "slow";

    // Exercise repeated fast/slow opens on both routes to catch mutable startupPrime races.
    for (let i = 0; i < 3; i += 1) {
      const sidePath = path.join(srv.sessions, `${label}-side-${i}.jsonl`);
      const pickPath = path.join(srv.sessions, `${label}-pick-${i}.jsonl`);
      const sideId = `${label}-side-${i}`;
      const pickId = `${label}-pick-${i}`;
      await writeFile(sidePath, makeSampleSession({ id: sideId, cwd: srv.project, turns: 2 }));
      await writeFile(pickPath, makeSampleSession({ id: pickId, cwd: srv.project, turns: 2 }));
      await srv.jsonFetch("/api/tabs/history");

      const sideOpen = await srv.jsonFetch("/api/tabs/history", {
        method: "POST",
        body: { sessionPath: sidePath, sessionId: sideId, includeSnapshot: true },
      });
      assert.equal(sideOpen.status, 200);
      assert.equal(sideOpen.json.data.tab.organizationTarget?.sessionId, sideId);
      assert.equal(sideOpen.json.data.initialSnapshot?.messages?.length, 4, `${label} sidebar open #${i} must keep initialSnapshot`);
      assert.match(sideOpen.json.data.initialSnapshot?.digest || "", /^[0-9a-f]{64}$/);

      // Reopening the same live session must reuse the tab and never return a stale snapshot.
      const sideReuse = await srv.jsonFetch("/api/tabs/history", {
        method: "POST",
        body: { sessionPath: sidePath, sessionId: sideId, includeSnapshot: true },
      });
      assert.equal(sideReuse.status, 200);
      assert.equal(sideReuse.json.data.tab.id, sideOpen.json.data.tab.id);
      assert.equal(sideReuse.json.data.initialSnapshot, undefined, `${label} sidebar reuse #${i} must omit initialSnapshot`);

      const pickOpen = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(baseTabId)}`, {
        method: "POST",
        body: { sessionPath: pickPath, sessionId: pickId, includeSnapshot: true },
      });
      assert.equal(pickOpen.status, 200);
      assert.equal(pickOpen.json.data.tab.organizationTarget?.sessionId, pickId);
      assert.equal(pickOpen.json.data.initialSnapshot?.messages?.length, 4, `${label} picker open #${i} must keep initialSnapshot`);
      assert.match(pickOpen.json.data.initialSnapshot?.digest || "", /^[0-9a-f]{64}$/);

      const pickReuse = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(baseTabId)}`, {
        method: "POST",
        body: { sessionPath: pickPath, sessionId: pickId, includeSnapshot: true },
      });
      assert.equal(pickReuse.status, 200);
      assert.equal(pickReuse.json.data.tab.id, pickOpen.json.data.tab.id);
      assert.equal(pickReuse.json.data.initialSnapshot, undefined, `${label} picker reuse #${i} must omit initialSnapshot`);
    }
  }
});
