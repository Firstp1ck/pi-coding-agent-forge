import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { access, appendFile, chmod, lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { createRestoreFile } from "../lib/update/supervisor.mjs";
import { saveWebuiWorkspace } from "../lib/webui-workspaces.mjs";
import { fakePiCli, startSessionServer } from "./fixtures/settled-session-server.mjs";

// Controlled races against one disposable server and the lightweight fake Pi.
// A wrapper around the fake Pi and a server preload open deterministic windows
// through files in a private control folder; nothing here reaches a real model,
// profile or trash.

const WRAPPER = `import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const control = process.env.RACE_CONTROL_DIR;
const write = process.stdout.write.bind(process.stdout);
const line = (payload) => write(JSON.stringify(payload) + "\\n");
// One-shot flags name the session file they apply to, so other tabs are unaffected.
function take(name, sessionFile) {
  const file = join(control, name);
  if (!existsSync(file)) return null;
  const [target, value = ""] = readFileSync(file, "utf8").split("\\n");
  if (!sessionFile || !String(sessionFile).endsWith(target)) return null;
  try { unlinkSync(file); } catch {}
  return value;
}
const sessionArg = process.argv[process.argv.indexOf("--session") + 1] || "";
// Let a test reach the server while it is still starting (before /api/health
// is ready) and see which saved conversations were launched.
if (process.env.PI_WEBUI_RECOVERY_URL) {
  try { writeFileSync(join(control, "server-origin"), new URL(process.env.PI_WEBUI_RECOVERY_URL).origin); } catch {}
}
if (sessionArg) writeFileSync(join(control, "started-" + sessionArg.split(/[\\\\/]/).pop()), "");
process.stdout.write = (chunk, ...rest) => {
  let parsed = null;
  try { parsed = JSON.parse(String(chunk)); } catch {}
  if (parsed?.type === "response" && parsed.command === "get_state") {
    const file = parsed.data?.sessionFile;
    if (take("work-before-state", file) !== null) {
      line({ type: "agent_start" });
      line({ type: "extension_ui_request", id: "race-question-" + Date.now(), method: "confirm", title: "Race", message: "Late question" });
    }
    // Natural Conversation Mode starts or ends just before the answer.
    if (take("talk-before-state", file) !== null) {
      line({ type: "extension_ui_request", id: "race-talk-" + Date.now(), method: "setStatus", statusKey: "natural-conversation", statusText: "voice: listening" });
    }
    if (take("talk-off-before-state", file) !== null) {
      line({ type: "extension_ui_request", id: "race-talk-off-" + Date.now(), method: "setStatus", statusKey: "natural-conversation", statusText: "" });
    }
    if (take("message-end-before-state", file) !== null) {
      line({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "saved" }], stopReason: "stop", timestamp: Date.now() } });
    }
    const hold = take("hold-state", file);
    if (hold !== null) {
      writeFileSync(join(control, "state-held"), file);
      setTimeout(() => write(chunk, ...rest), Number(hold) || 3000);
      return true;
    }
    // Not one-shot: while this flag exists every get_state answer is late.
    const holdAll = join(control, "hold-all-state");
    if (existsSync(holdAll)) {
      writeFileSync(join(control, "state-held"), String(file || ""));
      setTimeout(() => write(chunk, ...rest), Number(readFileSync(holdAll, "utf8")) || 2500);
      return true;
    }
  }
  if (parsed?.type === "response" && parsed.command === "get_messages") {
    const hold = take("hold-messages", sessionArg);
    if (hold !== null) {
      writeFileSync(join(control, "messages-held"), sessionArg);
      setTimeout(() => write(chunk, ...rest), Number(hold) || 3000);
      return true;
    }
  }
  return write(chunk, ...rest);
};
const fakePi = process.env.RACE_FAKE_PI;
process.argv[1] = fakePi;
await import(pathToFileURL(fakePi).href);
`;

// Server preload: while the flag file exists, process-tree kills are swallowed,
// so the real direct transport's stop() resolves { ok: false } after its
// bounded grace and kill timeouts. A one-shot "hold-scan" flag pauses the
// history scanner at its folder check, after it has read every file's state,
// until "release-scan" appears.
const STUCK_STOP_PRELOAD = `import childProcess from "node:child_process";
import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
const control = process.env.RACE_CONTROL_DIR;
const require = createRequire(import.meta.url);
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const shouldHoldScan = (target) => {
  const hold = control ? join(control, "hold-scan") : "";
  if (!hold || String(target).endsWith(".jsonl") || !existsSync(hold)) return false;
  if (!/session-history-scanner/.test(new Error().stack || "")) return false;
  try { unlinkSync(hold); } catch { return false; }
  writeFileSync(join(control, "scan-held"), "");
  return true;
};
const waitForScanRelease = async () => {
  const deadline = Date.now() + 30000;
  while (!existsSync(join(control, "release-scan")) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
};
const realStat = fsp.stat;
fsp.stat = async function (target, ...rest) {
  if (shouldHoldScan(target)) await waitForScanRelease();
  return realStat(target, ...rest);
};
const realStatCb = fs.stat;
fs.stat = function (target, ...rest) {
  if (shouldHoldScan(target)) {
    void waitForScanRelease().then(() => realStatCb.call(this, target, ...rest));
    return;
  }
  return realStatCb.call(this, target, ...rest);
};
const flag = process.env.RACE_STUCK_STOP_FLAG;
const stuck = () => Boolean(flag) && existsSync(flag);
const kill = process.kill.bind(process);
process.kill = (pid, signal) => (stuck() && signal !== 0 ? true : kill(pid, signal));
const spawnSync = childProcess.spawnSync;
childProcess.spawnSync = (command, args, options) => (stuck() && /taskkill/i.test(String(command))
  ? { pid: 0, status: 0, signal: null, output: [], stdout: null, stderr: null }
  : spawnSync(command, args, options));
syncBuiltinESMExports();
`;

function fakeSessionId(sessionPath) {
  return `fake-session-${createHash("sha256").update(path.resolve(sessionPath)).digest("hex")}`;
}

function sessionLines(id, cwd, prompt = "Plan the release") {
  const base = Date.UTC(2026, 4, 1, 10, 0, 0);
  return [
    { type: "session", version: 3, id, timestamp: new Date(base).toISOString(), cwd },
    { type: "message", id: `${id}-u`, parentId: null, timestamp: new Date(base + 1_000).toISOString(), message: { role: "user", content: prompt, timestamp: base + 1_000 } },
  ].map((line) => JSON.stringify(line)).join("\n") + "\n";
}

async function waitFor(check, { timeoutMs = 20_000, message = "condition" } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${message}`);
}

/**
 * `prepare({ project, agent, sessions, control, extraEnv })` runs before the
 * server starts and may add environment (for example a restore file) to
 * `extraEnv`. With `keepInitial` the tabs present at startup stay open.
 */
async function startRaceServer(t, { prepare, keepInitial = false } = {}) {
  const stub = { requests: 0 };
  const stubServer = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      stub.requests += 1;
      response.writeHead(200, { "content-type": "text/event-stream" });
      const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "stub-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      response.end(`${chunk({ role: "assistant", content: "Stub route title" })}${chunk({}, "stop")}data: [DONE]\n\n`);
    });
  });
  await new Promise((resolve) => stubServer.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    stubServer.closeAllConnections();
    await new Promise((resolve) => stubServer.close(resolve));
  });

  const scratch = await mkdtemp(path.join(tmpdir(), "webui-session-races-"));
  t.after(() => rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const control = path.join(scratch, "control");
  await mkdir(control);
  const wrapper = path.join(scratch, "race-pi.mjs");
  const preload = path.join(scratch, "stuck-stop-preload.mjs");
  await writeFile(wrapper, WRAPPER);
  await writeFile(preload, STUCK_STOP_PRELOAD);
  const extraEnv = {
    RACE_CONTROL_DIR: control,
    RACE_FAKE_PI: fakePiCli,
    RACE_STUCK_STOP_FLAG: path.join(control, "stuck-stop"),
    FAKE_PI_SESSION_OWNERSHIP: "1",
    PI_WEBUI_TRASH_COMMAND: JSON.stringify([process.execPath, "-e", "require('node:fs').rmSync(process.argv.at(-1))"]),
  };
  const srv = await startSessionServer({
    piBin: wrapper,
    nodeArgs: ["--import", pathToFileURL(preload).href],
    // The fixture reads extraEnv when it spawns the server, after setup.
    extraEnv,
    setup: async (dirs) => {
      await writeFile(path.join(dirs.agent, "models.json"), JSON.stringify({
        providers: {
          stub: {
            baseUrl: `http://127.0.0.1:${stubServer.address().port}/v1`,
            api: "openai-completions",
            apiKey: "stub-test-key",
            models: [{ id: "stub-model" }],
          },
        },
      }));
      await prepare?.({ ...dirs, control, extraEnv });
    },
  });
  t.after(async () => {
    await rm(path.join(control, "stuck-stop"), { force: true });
    const open = await srv.jsonFetch("/api/tabs").catch(() => null);
    const ids = open?.json?.data?.tabs?.map((tab) => tab.id) || [];
    if (ids.length) await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids, allowEmpty: true } }).catch(() => {});
    await srv.close();
  });
  if (!keepInitial) {
    const initial = (await srv.jsonFetch("/api/tabs")).json.data.tabs.map((tab) => tab.id);
    if (initial.length) await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids: initial, allowEmpty: true } });
  }

  const flag = (name, sessionPath, value = "") => writeFile(path.join(control, name), `${path.basename(sessionPath)}\n${value}`);
  const post = (pathname, body) => srv.jsonFetch(pathname, { method: "POST", body });
  const history = async () => {
    const response = await srv.jsonFetch("/api/tabs/history");
    assert.equal(response.status, 200, JSON.stringify(response.json));
    return response.json.data;
  };
  const liveTab = async (id) => (await srv.jsonFetch("/api/tabs")).json.data.tabs.find((tab) => tab.id === id);
  const tabsState = async () => {
    const response = await srv.jsonFetch("/api/tabs");
    assert.equal(response.status, 200, JSON.stringify(response.json));
    return response.json.data;
  };
  const organizationScope = (org) => ({
    boot: org.boot,
    catalogId: org.catalogId,
    workspaceId: org.workspaceId,
    activationGeneration: org.activationGeneration,
  });
  const unsettleTab = async (tabId) => {
    const state = await tabsState();
    const tab = state.tabs.find((item) => item.id === tabId);
    assert.ok(tab?.organizationTarget, `tab ${tabId} has an organizationTarget`);
    const orgRes = await srv.jsonFetch("/api/session-organization");
    assert.equal(orgRes.status, 200, JSON.stringify(orgRes.json));
    const target = tab.organizationTarget;
    const existing = (orgRes.json.data.records || []).find((record) => (
      target.kind === "saved"
        ? record.kind === "saved" && record.sessionId === target.sessionId && record.path === target.path
        : record.kind === "transient" && record.token === target.token
    ));
    const updated = await srv.jsonFetch("/api/session-organization", {
      method: "PUT",
      body: {
        ...organizationScope(state.organization),
        actions: [{ action: "unsettle", target, expectedRevision: existing?.revision || 0 }],
      },
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.json));
    assert.equal(updated.json.data.committed, true, JSON.stringify(updated.json));
    return updated.json.data;
  };
  const workspaceLoadBody = async (extra = {}) => {
    const state = await tabsState();
    return {
      ...organizationScope(state.organization),
      confirmedTabs: state.tabs.map((item) => ({ id: item.id, actionToken: item.actionToken })),
      replaceOpenTabs: true,
      discardCurrent: true,
      ...extra,
    };
  };
  const saveLegacyWorkspace = (descriptor) => saveWebuiWorkspace(
    descriptor,
    path.join(srv.root, "config", "pi-webui", "workspaces.json"),
  );
  const closeAllOpenTabs = async () => {
    const open = await srv.jsonFetch("/api/tabs").catch(() => null);
    const ids = open?.json?.data?.tabs?.map((item) => item.id) || [];
    if (ids.length) await post("/api/tabs/close", { ids, allowEmpty: true }).catch(() => {});
  };
  /** Writes a saved conversation whose id matches the fake Pi's identity for that path. */
  const savedSession = async (name) => {
    const file = path.join(srv.sessions, `${name}.jsonl`);
    await writeFile(file, sessionLines(fakeSessionId(file), srv.project, `Question about ${name}`));
    const entry = (await history()).sessions.find((item) => path.basename(item.path) === `${name}.jsonl`);
    assert.ok(entry, `${name} is in the catalog`);
    assert.equal(entry.id, fakeSessionId(entry.path), "the catalog path is the path Pi receives");
    return { file, entry };
  };
  const openLive = async (entry) => {
    const opened = await post("/api/tabs/history", { sessionPath: entry.path, sessionId: entry.id });
    assert.equal(opened.status, 200, JSON.stringify(opened.json));
    const id = opened.json.data.tab.id;
    return waitFor(async () => {
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(id)}`);
      const tab = await liveTab(id);
      return tab?.sessionId === entry.id ? tab : null;
    }, { message: `tab ${id} to report its conversation` });
  };
  const liveDelete = (entry, tab, actionToken = tab.actionToken) => post("/api/tabs/history/delete", {
    confirmed: true, sessionPath: entry.path, sessionId: entry.id, revision: entry.revision, tabId: tab.id, actionToken,
  });
  return {
    srv, control, stub, flag, post, history, liveTab, tabsState, organizationScope,
    unsettleTab, workspaceLoadBody, saveLegacyWorkspace, closeAllOpenTabs,
    savedSession, openLive, liveDelete,
  };
}

test("session actions hold under controlled races, stop failures and title-service errors", { timeout: 300_000 }, async (t) => {
  const ctx = await startRaceServer(t);
  const {
    srv, control, stub, flag, post, history, liveTab, tabsState, organizationScope,
    unsettleTab, workspaceLoadBody, saveLegacyWorkspace, closeAllOpenTabs,
    savedSession, openLive, liveDelete,
  } = ctx;

  await t.test("activity that changes while the stop is prepared keeps the terminal and the file", async () => {
    const { file, entry } = await savedSession("late-input");
    const tab = await openLive(entry);
    assert.equal(tab.pendingExtensionUiRequestCount, 0);
    const bytes = await readFile(file);
    // The fake Pi starts work and asks a question just before answering the close's get_state.
    await flag("work-before-state", entry.path);
    const raced = await liveDelete(entry, tab);
    assert.equal(raced.status, 409, JSON.stringify(raced.json));
    assert.equal(raced.json.code, "changed_before_stop");
    assert.match(raced.json.error, /Nothing was stopped or deleted/);
    assert.deepEqual(raced.json.closedIds, []);
    const kept = await liveTab(tab.id);
    assert.ok(kept, "the terminal stays open");
    assert.equal(kept.pendingExtensionUiRequestCount, 1);
    assert.equal(kept.activity.isWorking, true);
    assert.notEqual(kept.actionToken, tab.actionToken, "the question and the run make the old confirmation stale");
    assert.deepEqual(await readFile(file), bytes, "nothing was removed");

    // The stale confirmation stays refused; a confirmation of the working, waiting state deletes.
    assert.equal((await liveDelete(entry, tab)).status, 409);
    const deleted = await liveDelete(entry, kept);
    assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
    assert.deepEqual(deleted.json.data.closedIds, [tab.id]);
    await assert.rejects(stat(file), { code: "ENOENT" });
  });

  await t.test("closing with confirmations rechecks each tab right before its stop", async () => {
    const stateHeld = path.join(control, "state-held");
    // Single close: work and a question arrive while the close waits for get_state.
    const { file: singleFile, entry: single } = await savedSession("close-late-input");
    const singleTab = await openLive(single);
    await flag("work-before-state", single.path);
    const refused = await post("/api/tabs/close", { ids: [singleTab.id], allowEmpty: true, actionTokens: { [singleTab.id]: singleTab.actionToken } });
    assert.equal(refused.status, 409, JSON.stringify(refused.json));
    assert.match(refused.json.error, /changed since you confirmed/);
    assert.deepEqual(refused.json.closedIds, []);
    assert.deepEqual(refused.json.failed.map((item) => item.id), [singleTab.id]);
    const kept = await liveTab(singleTab.id);
    assert.ok(kept, "the terminal stays open");
    assert.equal(kept.pendingExtensionUiRequestCount, 1);
    assert.ok((await stat(singleFile)).isFile());

    // Group close: the second tab changes while the first one's close is held.
    const { entry: first } = await savedSession("group-first");
    const { entry: second } = await savedSession("group-second");
    const firstTab = await openLive(first);
    const secondTab = await openLive(second);
    await rm(stateHeld, { force: true });
    await flag("hold-state", first.path, "3000");
    const closing = post("/api/tabs/close", {
      ids: [firstTab.id, secondTab.id],
      allowEmpty: true,
      actionTokens: { [firstTab.id]: firstTab.actionToken, [secondTab.id]: secondTab.actionToken },
    });
    await waitFor(() => access(stateHeld).then(() => true, () => false), { message: "the first close to reach get_state" });
    await flag("work-before-state", second.path);
    await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(secondTab.id)}`);
    assert.notEqual((await liveTab(secondTab.id)).actionToken, secondTab.actionToken, "the second confirmation is stale");
    const partial = await closing;
    assert.equal(partial.status, 200, JSON.stringify(partial.json));
    assert.deepEqual(partial.json.data.closedIds, [firstTab.id], "the unchanged tab still closes");
    assert.deepEqual(partial.json.data.failed.map((item) => item.id), [secondTab.id]);
    assert.match(partial.json.data.failed[0].message, /changed since you confirmed/);
    assert.ok(partial.json.data.tabs.some((item) => item.id === secondTab.id), "the changed tab stays open");

    // A close without confirmations keeps the legacy behaviour and closes busy tabs.
    await flag("work-before-state", second.path);
    const legacy = await post("/api/tabs/close", { ids: [secondTab.id, singleTab.id], allowEmpty: true });
    assert.equal(legacy.status, 200, JSON.stringify(legacy.json));
    assert.deepEqual(legacy.json.data.closedIds.sort(), [secondTab.id, singleTab.id].sort());
  });

  await t.test("an append while the delete waits for get_state keeps the terminal and the file", async () => {
    const stateHeld = path.join(control, "state-held");
    const { file, entry } = await savedSession("append-during-state");
    const tab = await openLive(entry);
    await rm(stateHeld, { force: true });
    await flag("hold-state", entry.path, "3000");
    const pending = liveDelete(entry, tab);
    await waitFor(() => access(stateHeld).then(() => true, () => false), { message: "the delete to reach get_state" });
    // Pi writes without any change the activity fingerprint can see.
    const line = JSON.stringify({ type: "custom", id: "late-append", parentId: null, timestamp: new Date().toISOString() });
    await appendFile(file, `${line}\n`);
    const appended = await readFile(file);
    const raced = await pending;
    assert.equal(raced.status, 409, JSON.stringify(raced.json));
    assert.equal(raced.json.code, "changed_before_stop");
    assert.match(raced.json.error, /Nothing was stopped or deleted/);
    assert.deepEqual(raced.json.closedIds, []);
    const kept = await liveTab(tab.id);
    assert.ok(kept, "the terminal stays open");
    assert.equal(kept.actionToken, tab.actionToken, "the append did not change the confirmed activity");
    assert.deepEqual(await readFile(file), appended, "the file is untouched");

    // A confirmation of the new revision deletes.
    const fresh = (await history()).sessions.find((item) => item.id === entry.id);
    assert.notEqual(fresh.revision, entry.revision);
    const deleted = await liveDelete(fresh, kept);
    assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
    assert.deepEqual(deleted.json.data.closedIds, [tab.id]);
    await assert.rejects(stat(file), { code: "ENOENT" });
  });

  await t.test("a stop that resolves { ok: false } deletes nothing and keeps the terminal usable", async () => {
    const { file, entry } = await savedSession("stuck-stop");
    const tab = await openLive(entry);
    const bytes = await readFile(file);
    await writeFile(path.join(control, "stuck-stop"), "");
    let failed;
    try {
      failed = await liveDelete(entry, tab);
    } finally {
      await rm(path.join(control, "stuck-stop"), { force: true });
    }
    assert.equal(failed.status, 500, JSON.stringify(failed.json));
    assert.equal(failed.json.code, "stop_failed");
    assert.match(failed.json.error, /Could not stop the terminal, so nothing was deleted/);
    assert.deepEqual(failed.json.closedIds, []);
    assert.ok(failed.json.tabs.some((item) => item.id === tab.id), "the failed stop keeps the tab");
    assert.deepEqual(await readFile(file), bytes);
    assert.ok((await history()).sessions.some((item) => item.id === entry.id));

    const retry = await liveTab(tab.id);
    assert.ok(retry, "the terminal is still registered");
    const deleted = await liveDelete(entry, retry);
    assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
    await assert.rejects(stat(file), { code: "ENOENT" });
  });

  await t.test("a delete in progress refuses competing close, rename, reload, open, delete and workspace load", async () => {
    try {
      const { file, entry } = await savedSession("held-delete");
      const tab = await openLive(entry);
      // Resumed saved threads default to Settled and are excluded from workspace saves until explicitly unsettled.
      await unsettleTab(tab.id);
      const saveScope = organizationScope((await tabsState()).organization);
      const savedScoped = await post("/api/workspaces", { ...saveScope, name: "Race scoped workspace" });
      assert.equal(savedScoped.status, 201, JSON.stringify(savedScoped.json));
      // Also write a genuine legacy v1 descriptor so loading after confirmed deletion retains legacy missing_session_file open-fresh semantics.
      const legacySaved = await saveLegacyWorkspace({
        name: "Race workspace",
        tabs: [{ id: tab.id, title: tab.title, cwd: srv.project, sessionFile: entry.path, conversationStarted: true }],
      });
      const workspaceId = legacySaved.workspace.id;

      const competingLoadBody = await workspaceLoadBody();
      await rm(path.join(control, "state-held"), { force: true });
      await flag("hold-state", entry.path, "4000");
      const pending = liveDelete(entry, tab);
      await waitFor(() => access(path.join(control, "state-held")).then(() => true, () => false), { message: "the close to reach get_state" });

      const load = await post(`/api/workspaces/${encodeURIComponent(workspaceId)}/load`, competingLoadBody);
      assert.equal(load.status, 409, JSON.stringify(load.json));
      assert.match(load.json.error, /being changed/);
      const close = await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true });
      assert.equal(close.status, 409, JSON.stringify(close.json));
      const rename = await post("/api/tabs/history/rename", { tabId: tab.id, actionToken: tab.actionToken, name: "Late rename" });
      assert.equal(rename.status, 409, JSON.stringify(rename.json));
      const reload = await srv.jsonFetch(`/api/tabs/${encodeURIComponent(tab.id)}`, { method: "PATCH", body: { cwd: srv.project } });
      assert.equal(reload.status, 409, JSON.stringify(reload.json));
      const reopen = await post("/api/tabs/history", { sessionPath: entry.path, sessionId: entry.id });
      assert.equal(reopen.status, 409, JSON.stringify(reopen.json));
      const historyOnly = await post("/api/tabs/history/delete", { confirmed: true, sessionPath: entry.path, sessionId: entry.id, revision: entry.revision });
      assert.equal(historyOnly.status, 409, JSON.stringify(historyOnly.json));

      const deleted = await pending;
      assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
      assert.deepEqual(deleted.json.data.closedIds, [tab.id]);
      await assert.rejects(stat(file), { code: "ENOENT" });
      assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs.length, 0, "no competing request launched a tab");

      // The reverse order: a workspace load that is replacing tabs refuses deletes and offline renames.
      const { entry: other } = await savedSession("during-load");
      const { entry: holder } = await savedSession("load-holder");
      const holderTab = await openLive(holder);
      const loadBody = await workspaceLoadBody();
      await rm(path.join(control, "state-held"), { force: true });
      await flag("hold-state", holder.path, "4000");
      const loading = post(`/api/workspaces/${encodeURIComponent(workspaceId)}/load`, loadBody);
      await waitFor(() => access(path.join(control, "state-held")).then(() => true, () => false), { message: "the workspace load to close tabs" });
      const duringLoad = await post("/api/tabs/history/delete", { confirmed: true, sessionPath: other.path, sessionId: other.id, revision: other.revision });
      assert.equal(duringLoad.status, 409, JSON.stringify(duringLoad.json));
      assert.equal(duringLoad.json.code, "WORKSPACE_SWITCH_IN_PROGRESS", JSON.stringify(duringLoad.json));
      assert.match(duringLoad.json.error, /workspace switch is in progress/i);
      const renameDuringLoad = await post("/api/tabs/history/rename", { sessionPath: other.path, sessionId: other.id, revision: other.revision, name: "Nope" });
      assert.equal(renameDuringLoad.status, 409, JSON.stringify(renameDuringLoad.json));
      assert.equal(renameDuringLoad.json.code, "WORKSPACE_SWITCH_IN_PROGRESS", JSON.stringify(renameDuringLoad.json));
      const loaded = await loading;
      assert.equal(loaded.status, 200, JSON.stringify(loaded.json));
      assert.deepEqual(loaded.json.data.closedIds, [holderTab.id]);
      // The workspace's saved file was deleted above: it opens fresh with a warning, never recreated.
      assert.ok(loaded.json.data.warnings.some((warning) => warning.code === "missing_session_file"), JSON.stringify(loaded.json.data.warnings));
      await assert.rejects(stat(file), { code: "ENOENT" });
      const ids = loaded.json.data.tabs.map((item) => item.id);
      if (ids.length) await post("/api/tabs/close", { ids, allowEmpty: true });
    } finally {
      await closeAllOpenTabs();
    }
  });

  await t.test("Natural Conversation Mode blocks a live delete, also when it starts right before the stop", async () => {
    const { file, entry } = await savedSession("talk-delete");
    const tab = await openLive(entry);
    const bytes = await readFile(file);
    // Starts while the delete waits for get_state: the final check refuses before the stop.
    await flag("talk-before-state", entry.path);
    const raced = await liveDelete(entry, tab);
    assert.equal(raced.status, 409, JSON.stringify(raced.json));
    assert.equal(raced.json.code, "changed_before_stop");
    assert.match(raced.json.error, /Natural Conversation Mode is active; session deletion is blocked/);
    assert.match(raced.json.error, /Nothing was stopped or deleted/);
    assert.deepEqual(raced.json.closedIds, []);
    assert.ok(await liveTab(tab.id), "the terminal stays open");
    assert.deepEqual(await readFile(file), bytes);

    // Already active when the request arrives: refused before anything else happens.
    const active = await liveDelete(entry, await liveTab(tab.id));
    assert.equal(active.status, 409, JSON.stringify(active.json));
    assert.match(active.json.error, /Natural Conversation Mode is active/);
    assert.ok(await liveTab(tab.id));
    assert.deepEqual(await readFile(file), bytes);

    // Leaving the mode lets the same confirmation delete.
    await flag("talk-off-before-state", entry.path);
    await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
    const deleted = await liveDelete(entry, await liveTab(tab.id));
    assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
    assert.deepEqual(deleted.json.data.closedIds, [tab.id]);
    await assert.rejects(stat(file), { code: "ENOENT" });
  });

  await t.test("closing a terminal invalidates history before announcing it, so an overlapping scan repeats", async () => {
    const scanHeld = path.join(control, "scan-held");
    const release = path.join(control, "release-scan");
    await rm(scanHeld, { force: true });
    await rm(release, { force: true });
    const { file, entry } = await savedSession("scan-during-close");
    const tab = await openLive(entry);
    await writeFile(path.join(control, "hold-scan"), "");
    const listing = srv.jsonFetch("/api/tabs/history");
    try {
      await waitFor(() => access(scanHeld).then(() => true, () => false), { message: "the history scan to pause" });
      // Pi's last write while it shuts down lands after the scan read the file's state.
      await appendFile(file, `${JSON.stringify({ type: "custom", id: "shutdown-write", parentId: null, timestamp: new Date().toISOString() })}\n`);
      const closed = await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true });
      assert.equal(closed.status, 200, JSON.stringify(closed.json));
      assert.deepEqual(closed.json.data.closedIds, [tab.id]);
    } finally {
      await writeFile(release, "");
    }
    const overlapping = await listing;
    await rm(release, { force: true });
    assert.equal(overlapping.status, 200, JSON.stringify(overlapping.json));
    const fresh = (await history()).sessions.find((item) => item.id === entry.id);
    assert.notEqual(fresh.revision, entry.revision, "the shutdown write changed the revision");
    const reported = overlapping.json.data.sessions.find((item) => item.id === entry.id);
    assert.equal(reported?.revision, fresh.revision, "the overlapping scan repeated instead of reporting the old revision");
  });

  await t.test("the legacy delete route keeps its rules and refuses stale, linked and workspace-racing requests", async () => {
    try {
      const legacyDelete = (requester, sessionPath) => post(`/api/session-delete?tab=${encodeURIComponent(requester.id)}`, { sessionPath, confirmed: true });
      const { entry: requesterEntry } = await savedSession("legacy-requester");
      const requester = await openLive(requesterEntry);

      // Unchanged: confirmation, the requester's own conversation and any open conversation are refused.
      const { file: openFile, entry: openEntry } = await savedSession("legacy-open");
      const openTab = await openLive(openEntry);
      const unconfirmed = await post(`/api/session-delete?tab=${encodeURIComponent(requester.id)}`, { sessionPath: openEntry.path });
      assert.equal(unconfirmed.status, 409, JSON.stringify(unconfirmed.json));
      const own = await legacyDelete(requester, requesterEntry.path);
      assert.equal(own.status, 400, JSON.stringify(own.json));
      const open = await legacyDelete(requester, openEntry.path);
      assert.equal(open.status, 400, JSON.stringify(open.json));
      assert.match(open.json.error, /open in a Web UI tab/);
      assert.ok((await stat(openFile)).isFile());
      await post("/api/tabs/close", { ids: [openTab.id], allowEmpty: true });

      // Natural Conversation Mode on the requesting tab blocks it.
      const { file: talkFile, entry: talkEntry } = await savedSession("legacy-talk");
      await flag("talk-before-state", requesterEntry.path);
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(requester.id)}`);
      const talking = await legacyDelete(requester, talkEntry.path);
      assert.equal(talking.status, 409, JSON.stringify(talking.json));
      assert.match(talking.json.error, /session deletion is blocked/);
      assert.ok((await stat(talkFile)).isFile());
      await flag("talk-off-before-state", requesterEntry.path);
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(requester.id)}`);

      // A request that goes stale while it waits (its tab closes) changes nothing.
      const { file: staleFile, entry: staleEntry } = await savedSession("legacy-stale");
      const { entry: closingEntry } = await savedSession("legacy-closing");
      const closing = await openLive(closingEntry);
      await rm(path.join(control, "state-held"), { force: true });
      await flag("hold-state", closingEntry.path, "3000");
      const stale = legacyDelete(closing, staleEntry.path);
      await waitFor(() => access(path.join(control, "state-held")).then(() => true, () => false), { message: "the legacy delete to wait for get_state" });
      assert.equal((await post("/api/tabs/close", { ids: [closing.id], allowEmpty: true })).status, 200);
      const staleResult = await stale;
      assert.equal(staleResult.status, 409, JSON.stringify(staleResult.json));
      assert.match(staleResult.json.error, /closed/);
      assert.ok((await stat(staleFile)).isFile(), "the stale request removed nothing");

      // A file symlink inside the session folder is refused, and so is its target's alias.
      const { file: targetFile, entry: targetEntry } = await savedSession("legacy-link-target");
      const linkPath = path.join(srv.sessions, "legacy-link.jsonl");
      let linked = true;
      try {
        await symlink(targetFile, linkPath, "file");
      } catch (error) {
        if (error.code !== "EPERM") throw error;
        linked = false;
        t.diagnostic("file symlinks need privileges on this Windows host; the legacy link case was not exercised");
      }
      if (linked) {
        const viaLink = await legacyDelete(requester, linkPath);
        assert.equal(viaLink.status, 403, JSON.stringify(viaLink.json));
        assert.match(viaLink.json.error, /symbolic links/);
        assert.ok((await stat(targetFile)).isFile());
        assert.ok((await lstat(linkPath)).isSymbolicLink());
        await rm(linkPath);
      }

      // Deleting a saved workspace's file: a legacy v1 workspace opens fresh with missing_session_file and never recreates it.
      const { file: workspaceFile, entry: workspaceEntry } = await savedSession("legacy-workspace");
      const workspaceTab = await openLive(workspaceEntry);
      const legacySaved = await saveLegacyWorkspace({
        name: "Legacy workspace",
        tabs: [{ id: workspaceTab.id, title: workspaceTab.title, cwd: srv.project, sessionFile: workspaceEntry.path, conversationStarted: true }],
      });
      const workspaceId = legacySaved.workspace.id;
      await post("/api/tabs/close", { ids: [workspaceTab.id], allowEmpty: true });
      const removed = await legacyDelete(requester, workspaceEntry.path);
      assert.equal(removed.status, 200, JSON.stringify(removed.json));
      await assert.rejects(stat(workspaceFile), { code: "ENOENT" });
      assert.equal((await history()).sessions.some((item) => item.id === workspaceEntry.id), false);

      // While that workspace loads, the legacy route refuses before touching anything.
      const { file: duringLoadFile, entry: duringLoadEntry } = await savedSession("legacy-during-load");
      const loadBody = await workspaceLoadBody();
      await rm(path.join(control, "state-held"), { force: true });
      await flag("hold-state", requesterEntry.path, "4000");
      const loading = post(`/api/workspaces/${encodeURIComponent(workspaceId)}/load`, loadBody);
      await waitFor(() => access(path.join(control, "state-held")).then(() => true, () => false), { message: "the workspace load to close tabs" });
      const duringLoad = await legacyDelete(requester, duringLoadEntry.path);
      assert.equal(duringLoad.status, 409, JSON.stringify(duringLoad.json));
      assert.match(duringLoad.json.error, /workspace is loading/i);
      const loaded = await loading;
      assert.equal(loaded.status, 200, JSON.stringify(loaded.json));
      assert.ok(loaded.json.data.warnings.some((warning) => warning.code === "missing_session_file"), JSON.stringify(loaded.json.data.warnings));
      await assert.rejects(stat(workspaceFile), { code: "ENOENT" });
      assert.ok((await stat(duringLoadFile)).isFile());
      const loadedIds = loaded.json.data.tabs.map((item) => item.id);
      if (loadedIds.length) await post("/api/tabs/close", { ids: loadedIds, allowEmpty: true });
    } finally {
      await closeAllOpenTabs();
    }
  });

  await t.test("a No Project workspace whose file the legacy route deleted reports its own error and keeps the folder", async () => {
    try {
      const created = await srv.jsonFetch("/api/tabs", { method: "POST", body: { workspaceKind: "no-project" } });
      assert.equal(created.status, 201, JSON.stringify(created.json));
      const scratchTab = created.json.data.tab;
      assert.equal(scratchTab.workspaceKind, "no-project");
      const noProjectCwd = scratchTab.cwd;
      await post("/api/tabs/close", { ids: [scratchTab.id], allowEmpty: true });

      const file = path.join(srv.sessions, "legacy-no-project.jsonl");
      await writeFile(file, sessionLines(fakeSessionId(file), noProjectCwd, "Scratch question"));
      const entry = (await history()).sessions.find((item) => path.basename(item.path) === "legacy-no-project.jsonl");
      assert.ok(entry, "the No Project conversation is in the catalog");
      const tab = await openLive(entry);
      assert.equal(tab.workspaceKind, "no-project");
      // Explicitly unsettle to verify scoped workspace saving accepts an unsettled No Project member.
      await unsettleTab(tab.id);
      const saveScope = organizationScope((await tabsState()).organization);
      const savedScoped = await post("/api/workspaces", { ...saveScope, name: "Scoped scratch" });
      assert.equal(savedScoped.status, 201, JSON.stringify(savedScoped.json));
      // Use a genuine legacy v1 descriptor so confirmed deletion still exercises legacy No Project unavailability handling on load.
      const legacySaved = await saveLegacyWorkspace({
        name: "Legacy scratch",
        tabs: [{
          id: tab.id,
          title: tab.title,
          cwd: noProjectCwd,
          workspaceKind: "no-project",
          noProjectId: tab.noProjectId,
          sessionFile: entry.path,
          conversationStarted: true,
        }],
      });
      const workspaceId = legacySaved.workspace.id;
      await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true });

      const { entry: requesterEntry } = await savedSession("legacy-no-project-requester");
      const requester = await openLive(requesterEntry);
      const removed = await post(`/api/session-delete?tab=${encodeURIComponent(requester.id)}`, { sessionPath: entry.path, confirmed: true });
      assert.equal(removed.status, 200, JSON.stringify(removed.json));
      await assert.rejects(stat(file), { code: "ENOENT" });

      const loadBody = await workspaceLoadBody();
      const loaded = await post(`/api/workspaces/${encodeURIComponent(workspaceId)}/load`, loadBody);
      assert.equal(loaded.status, 200, JSON.stringify(loaded.json));
      assert.ok(loaded.json.data.warnings.some((warning) => warning.code === "tab_create_failed" && /No Project saved session file is unavailable/.test(warning.message)), JSON.stringify(loaded.json.data.warnings));
      assert.equal(loaded.json.data.warnings.some((warning) => warning.code === "missing_session_file"), false, "No Project keeps its separate error");
      assert.equal(loaded.json.data.tabs.some((item) => item.cwd === noProjectCwd), false);
      await assert.rejects(stat(file), { code: "ENOENT" });
      assert.ok((await stat(noProjectCwd)).isDirectory(), "the No Project folder is preserved");
      const ids = loaded.json.data.tabs.map((item) => item.id);
      if (ids.length) await post("/api/tabs/close", { ids, allowEmpty: true });
    } finally {
      await closeAllOpenTabs();
    }
  });

  await t.test("Undo rechecks the file inside its reservation but still restores an unsaved conversation", async () => {
    try {
      const { file, entry } = await savedSession("undo-deleted");
      const tab = await openLive(entry);
      assert.equal((await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true })).status, 200);
      await rm(file);
      const refused = await post("/api/tabs/reopen", { id: tab.id });
      assert.equal(refused.status, 409, JSON.stringify(refused.json));
      assert.equal(refused.json.code, "TARGET_UNAVAILABLE", JSON.stringify(refused.json));
      assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs.length, 0, "a removed conversation is not relaunched");

      // A conversation whose file is already absent at close is restored as unsaved.
      const { file: unsavedFile, entry: unsaved } = await savedSession("undo-unsaved");
      const unsavedTab = await openLive(unsaved);
      await rm(unsavedFile);
      assert.equal((await post("/api/tabs/close", { ids: [unsavedTab.id], allowEmpty: true })).status, 200);
      const restored = await post("/api/tabs/reopen", { id: unsavedTab.id });
      assert.equal(restored.status, 201, JSON.stringify(restored.json));
      await post("/api/tabs/close", { ids: [restored.json.data.tab.id], allowEmpty: true });

      // A genuinely never-saved conversation also restores via Undo.
      const freshCreated = await post("/api/tabs", { cwd: srv.project });
      assert.equal(freshCreated.status, 201, JSON.stringify(freshCreated.json));
      const freshTab = freshCreated.json.data.tab;
      assert.equal((await post("/api/tabs/close", { ids: [freshTab.id], allowEmpty: true })).status, 200);
      const freshRestored = await post("/api/tabs/reopen", { id: freshTab.id });
      assert.equal(freshRestored.status, 201, JSON.stringify(freshRestored.json));
      await post("/api/tabs/close", { ids: [freshRestored.json.data.tab.id], allowEmpty: true });
    } finally {
      await closeAllOpenTabs();
    }
  });

  await t.test("live metadata reports saved state when known and refreshes it on the first save", async () => {
    const { file, entry } = await savedSession("first-save");
    const tab = await openLive(entry);
    assert.equal(tab.hasSavedSession, true);
    assert.equal(tab.sessionId, entry.id);
    assert.match(tab.actionToken, /^a1\./);
    const renamed = await post("/api/tabs/history/rename", { tabId: tab.id, actionToken: tab.actionToken, name: "First save" });
    assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
    assert.equal(renamed.json.data.tabs.find((item) => item.id === tab.id).hasSavedSession, true, "every tab list carries known saved state");

    const bytes = await readFile(file);
    await rm(file);
    assert.equal((await liveTab(tab.id)).hasSavedSession, false, "a reserved path alone is not a saved conversation");
    const before = (await history()).historyVersion;
    await writeFile(file, bytes);
    await flag("message-end-before-state", entry.path);
    await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
    const after = await waitFor(async () => {
      const data = await history();
      return data.historyVersion > before ? data : null;
    }, { message: "the first save to advance historyVersion" });
    assert.ok(after.sessions.some((item) => item.id === entry.id), "the catalog shows the saved conversation");
    await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true });
  });

  await t.test("saved file reappearance rejects replacement and unreadable files and notifies once per transition", async () => {
    const { file, entry } = await savedSession("reappear-controls");
    const tab = await openLive(entry);
    const originalBytes = await readFile(file);
    try {
      await rm(file);
      assert.equal((await liveTab(tab.id)).hasSavedSession, false);
      const before = (await history()).historyVersion;

      // Replacement file with a different session ID at the same path must not bind or advance historyVersion.
      await writeFile(file, sessionLines("different-conversation-id", srv.project, "Replacement"));
      await flag("message-end-before-state", entry.path);
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
      await delay(250);
      assert.equal((await history()).historyVersion, before, "replacement file must not advance historyVersion");
      const afterReplacementTab = await liveTab(tab.id);
      assert.equal(afterReplacementTab.hasSavedSession, false, "replacement file must not be reported as saved");
      assert.equal(afterReplacementTab.organizationTarget?.sessionId, entry.id, "live tab stays bound to original conversation");

      // Corrupt / unreadable header at the same path must not bind or advance historyVersion.
      await writeFile(file, "{not-json\n");
      await flag("message-end-before-state", entry.path);
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
      await delay(250);
      assert.equal((await history()).historyVersion, before, "corrupt file must not advance historyVersion");
      assert.equal((await liveTab(tab.id)).hasSavedSession, false);

      // Inaccessible file permissions (non-root POSIX) must not bind or advance historyVersion.
      if (process.platform !== "win32" && typeof process.getuid === "function" && process.getuid() !== 0) {
        await writeFile(file, originalBytes);
        await chmod(file, 0o000);
        try {
          await flag("message-end-before-state", entry.path);
          await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
          await delay(250);
          assert.equal((await history()).historyVersion, before, "inaccessible file must not advance historyVersion");
          assert.equal((await liveTab(tab.id)).hasSavedSession, false, "inaccessible file must not be reported as saved");
        } finally {
          await chmod(file, 0o600).catch(() => {});
        }
      } else {
        await writeFile(file, originalBytes);
      }

      // Restoring the exact same conversation (path + ID) advances historyVersion exactly once.
      await flag("message-end-before-state", entry.path);
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
      const after = await waitFor(async () => {
        const data = await history();
        return data.historyVersion > before ? data : null;
      }, { message: "verified reappearance to advance historyVersion" });
      assert.equal(after.historyVersion, before + 1, "concurrent message_end and get_state advance historyVersion once");
      assert.ok(after.sessions.some((item) => item.id === entry.id));
      assert.equal((await liveTab(tab.id)).hasSavedSession, true);

      // Steady-state message_end while file remains present must not spuriously bump historyVersion.
      await flag("message-end-before-state", entry.path);
      await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(tab.id)}`);
      await delay(250);
      assert.equal((await history()).historyVersion, before + 1, "steady-state event must not bump historyVersion again");
    } finally {
      await chmod(file, 0o600).catch(() => {});
      await closeAllOpenTabs();
    }
  });

  await t.test("title suggestions return only the service's fixed messages and stop when the client leaves", async () => {
    const summaryFile = path.join(srv.root, "session-summary.json");
    const draft = { draftText: "Investigate flaky upload test" };

    const notConfigured = await post("/api/tabs/history/suggest-title", draft);
    assert.equal(notConfigured.status, 409, JSON.stringify(notConfigured.json));
    assert.equal(notConfigured.json.code, "not_configured");
    assert.equal(notConfigured.json.error, "Session summaries are not set up. Run /summary-setup in Pi to choose a summary model.");

    await writeFile(summaryFile, JSON.stringify({ configured: true, enabled: false, model: { provider: "stub", modelId: "missing-model", thinkingLevel: "off" } }));
    const unavailable = await post("/api/tabs/history/suggest-title", draft);
    assert.equal(unavailable.status, 503, JSON.stringify(unavailable.json));
    assert.equal(unavailable.json.code, "model_unavailable");
    assert.equal(unavailable.json.error, "The configured summary model is not available.", "no stack trace or path reaches the browser");
    assert.equal(stub.requests, 0);

    await writeFile(summaryFile, JSON.stringify({ configured: true, enabled: false, model: { provider: "stub", modelId: "stub-model", thinkingLevel: "off" } }));
    const fromDraft = await post("/api/tabs/history/suggest-title", draft);
    assert.equal(fromDraft.status, 200, JSON.stringify(fromDraft.json));
    assert.equal(fromDraft.json.data.title, "Stub route title");
    assert.equal(stub.requests, 1);

    // The client leaves while the live conversation is still being read: the model is never asked.
    const { entry } = await savedSession("title-disconnect");
    const tab = await openLive(entry);
    await rm(path.join(control, "messages-held"), { force: true });
    await flag("hold-messages", entry.path, "1500");
    const controller = new AbortController();
    const leaving = fetch(`${srv.baseURL}/api/tabs/history/suggest-title`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tabId: tab.id, actionToken: tab.actionToken }),
      signal: controller.signal,
    }).catch((error) => error);
    await waitFor(() => access(path.join(control, "messages-held")).then(() => true, () => false), { message: "the messages read to start" });
    controller.abort();
    assert.equal((await leaving).name, "AbortError");
    await delay(2_500);
    assert.equal(stub.requests, 1, "a request whose client left is not sent to the model");

    const fromLive = await post("/api/tabs/history/suggest-title", { tabId: tab.id, actionToken: tab.actionToken });
    assert.equal(fromLive.status, 200, JSON.stringify(fromLive.json));
    assert.equal(fromLive.json.data.title, "Stub route title");
    assert.equal(stub.requests, 2);
    await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true });
  });
});

test("legacy session mutations wait for managed tab hydration and supervisor readiness", async () => {
  const source = await readFile(new URL("../bin/pi-webui.mjs", import.meta.url), "utf8");
  const functions = ["createInitialTabs", "requireStartupRestoreFinished", "deleteSessionData", "renameSessionData"].map(name => {
    const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
    assert.notEqual(start, -1);
    return source.slice(start, source.indexOf("\n}", start) + 2);
  });
  const hydration = Promise.withResolvers();
  const context = {
    rpcSupervisorSnapshot: { tabs: [{ id: "first" }, { id: "pending" }] },
    hydrateManagedTabs: () => hydration.promise,
    startupProbeReady: false, workspaceLoadInProgress: false,
    options: { agent: "pi" }, requirePersistentSessions() {},
    makeHttpError: (statusCode, message) => Object.assign(new Error(message), { statusCode }),
  };
  runInNewContext(functions.join("\n"), context);
  const startup = context.createInitialTabs();
  const checkBlocked = async () => {
    for (const mutate of [context.deleteSessionData, context.renameSessionData]) {
      await assert.rejects(mutate({ id: "first" }, { sessionPath: "pending.jsonl" }), { statusCode: 503 });
    }
  };
  await checkBlocked();
  hydration.resolve(context.rpcSupervisorSnapshot.tabs);
  await startup;
  await checkBlocked();
  context.startupProbeReady = true;
  assert.doesNotThrow(() => context.requireStartupRestoreFinished());
});

test("startup restore launches saved tabs through the shared reservation", { timeout: 300_000 }, async (t) => {
  // Startup primes each restored tab with a get_state that it abandons after
  // 1.5 s. Holding every answer makes each restore take that long, so the
  // padding keeps "restore-legacy" and "restore-removed" pending while the test acts.
  const names = ["restore-first", "restore-pad-1", "restore-pad-2", "restore-legacy", "restore-removed", "restore-unsaved"];
  const files = {};
  let controlDir;
  // /api/health turns ready only after restoration, so act before the fixture returns.
  const starting = startRaceServer(t, {
    keepInitial: true,
    prepare: async ({ project, agent, sessions, control, extraEnv }) => {
      controlDir = control;
      for (const name of names) files[name] = path.join(sessions, `${name}.jsonl`);
      // The unsaved descriptor names a path Pi has not written yet.
      for (const name of names.filter((item) => item !== "restore-unsaved")) {
        await writeFile(files[name], sessionLines(fakeSessionId(files[name]), project, `Question about ${name}`));
      }
      await writeFile(path.join(control, "hold-all-state"), "2500");
      const restore = await createRestoreFile(agent, names.map((name) => ({
        id: `tab-${name}`, title: name, cwd: project, sessionFile: files[name], conversationStarted: true,
      })));
      extraEnv.PI_WEBUI_RESTORE_FILE = restore.file;
    },
  });
  starting.catch(() => {});
  const exists = (file) => access(file).then(() => true, () => false);
  const launched = (name) => exists(path.join(controlDir, `started-${name}.jsonl`));
  try {
    await waitFor(async () => controlDir && await exists(path.join(controlDir, "state-held")), { timeoutMs: 120_000, message: "the first restore to prime" });
    const origin = (await readFile(path.join(controlDir, "server-origin"), "utf8")).trim();
    const early = async (pathname, body) => {
      const response = await fetch(`${origin}${pathname}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      return { status: response.status, json: await response.json() };
    };
    assert.equal(await launched("restore-legacy"), false, "later restores are still pending");
    const legacyBytes = await readFile(files["restore-legacy"]);

    // Legacy routes must not change a conversation while restoration is pending.
    const tabQuery = `?tab=${encodeURIComponent("tab-restore-first")}`;
    const legacyDelete = await early(`/api/session-delete${tabQuery}`, { sessionPath: files["restore-legacy"], confirmed: true });
    assert.equal(legacyDelete.status, 503, JSON.stringify(legacyDelete.json));
    const legacyRename = await early(`/api/session-rename${tabQuery}`, { sessionPath: files["restore-legacy"], name: "Raced rename" });
    assert.equal(legacyRename.status, 503, JSON.stringify(legacyRename.json));
    // Opening a pending restore from history waits for restoration, so it cannot launch a second tab with another ID.
    const earlyOpen = await early("/api/tabs/history", { sessionPath: files["restore-legacy"], sessionId: fakeSessionId(files["restore-legacy"]) });
    assert.equal(earlyOpen.status, 503, JSON.stringify(earlyOpen.json));
    // A file that existed when restoration began and disappears before its turn is not relaunched.
    await rm(files["restore-removed"]);

    const { srv } = await starting;
    await rm(path.join(controlDir, "hold-all-state"), { force: true });
    const restored = (await srv.jsonFetch("/api/tabs")).json.data.tabs.map((tab) => tab.id);
    assert.deepEqual(restored.sort(), ["tab-restore-first", "tab-restore-legacy", "tab-restore-pad-1", "tab-restore-pad-2", "tab-restore-unsaved"]);
    assert.equal(await launched("restore-removed"), false, "Pi never received the removed conversation");
    assert.equal(await launched("restore-unsaved"), true, "an unsaved conversation is still restored");
    assert.deepEqual(await readFile(files["restore-legacy"]), legacyBytes, "the pending restore's file is untouched");
    await assert.rejects(stat(files["restore-removed"]), { code: "ENOENT" });

    // After restoration the legacy route applies its usual rules again: an open conversation is refused.
    const afterRestore = await srv.jsonFetch(`/api/session-delete${tabQuery}`, { method: "POST", body: { sessionPath: files["restore-legacy"], confirmed: true } });
    assert.equal(afterRestore.status, 400, JSON.stringify(afterRestore.json));
    assert.match(afterRestore.json.error, /open in a Web UI tab/);
    assert.deepEqual(await readFile(files["restore-legacy"]), legacyBytes);
  } finally {
    // The fixture registers its cleanup only once startup returns.
    await starting.catch(() => {});
  }
});
