import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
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
process.stdout.write = (chunk, ...rest) => {
  let parsed = null;
  try { parsed = JSON.parse(String(chunk)); } catch {}
  if (parsed?.type === "response" && parsed.command === "get_state") {
    const file = parsed.data?.sessionFile;
    if (take("work-before-state", file) !== null) {
      line({ type: "agent_start" });
      line({ type: "extension_ui_request", id: "race-question-" + Date.now(), method: "confirm", title: "Race", message: "Late question" });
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
// bounded grace and kill timeouts.
const STUCK_STOP_PRELOAD = `import childProcess from "node:child_process";
import { existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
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

async function startRaceServer(t) {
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
  const srv = await startSessionServer({
    piBin: wrapper,
    nodeArgs: ["--import", pathToFileURL(preload).href],
    extraEnv: {
      RACE_CONTROL_DIR: control,
      RACE_FAKE_PI: fakePiCli,
      RACE_STUCK_STOP_FLAG: path.join(control, "stuck-stop"),
      FAKE_PI_SESSION_OWNERSHIP: "1",
      PI_WEBUI_TRASH_COMMAND: JSON.stringify([process.execPath, "-e", "require('node:fs').rmSync(process.argv.at(-1))"]),
    },
    setup: ({ agent }) => writeFile(path.join(agent, "models.json"), JSON.stringify({
      providers: {
        stub: {
          baseUrl: `http://127.0.0.1:${stubServer.address().port}/v1`,
          api: "openai-completions",
          apiKey: "stub-test-key",
          models: [{ id: "stub-model" }],
        },
      },
    })),
  });
  t.after(async () => {
    await rm(path.join(control, "stuck-stop"), { force: true });
    const open = await srv.jsonFetch("/api/tabs").catch(() => null);
    const ids = open?.json?.data?.tabs?.map((tab) => tab.id) || [];
    if (ids.length) await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids, allowEmpty: true } }).catch(() => {});
    await srv.close();
  });
  const initial = (await srv.jsonFetch("/api/tabs")).json.data.tabs.map((tab) => tab.id);
  if (initial.length) await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids: initial, allowEmpty: true } });

  const flag = (name, sessionPath, value = "") => writeFile(path.join(control, name), `${path.basename(sessionPath)}\n${value}`);
  const post = (pathname, body) => srv.jsonFetch(pathname, { method: "POST", body });
  const history = async () => {
    const response = await srv.jsonFetch("/api/tabs/history");
    assert.equal(response.status, 200, JSON.stringify(response.json));
    return response.json.data;
  };
  const liveTab = async (id) => (await srv.jsonFetch("/api/tabs")).json.data.tabs.find((tab) => tab.id === id);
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
  return { srv, control, stub, flag, post, history, liveTab, savedSession, openLive, liveDelete };
}

test("session actions hold under controlled races, stop failures and title-service errors", { timeout: 300_000 }, async (t) => {
  const ctx = await startRaceServer(t);
  const { srv, control, stub, flag, post, history, liveTab, savedSession, openLive, liveDelete } = ctx;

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
    const { file, entry } = await savedSession("held-delete");
    const tab = await openLive(entry);
    const saved = await post("/api/workspaces", { name: "Race workspace" });
    assert.equal(saved.status, 201, JSON.stringify(saved.json));
    const workspaceId = saved.json.data.workspace.id;

    await rm(path.join(control, "state-held"), { force: true });
    await flag("hold-state", entry.path, "4000");
    const pending = liveDelete(entry, tab);
    await waitFor(() => access(path.join(control, "state-held")).then(() => true, () => false), { message: "the close to reach get_state" });

    const load = await post(`/api/workspaces/${encodeURIComponent(workspaceId)}/load`, { replaceOpenTabs: true, discardCurrent: true });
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
    await rm(path.join(control, "state-held"), { force: true });
    await flag("hold-state", holder.path, "4000");
    const loading = post(`/api/workspaces/${encodeURIComponent(workspaceId)}/load`, { replaceOpenTabs: true, discardCurrent: true });
    await waitFor(() => access(path.join(control, "state-held")).then(() => true, () => false), { message: "the workspace load to close tabs" });
    const duringLoad = await post("/api/tabs/history/delete", { confirmed: true, sessionPath: other.path, sessionId: other.id, revision: other.revision });
    assert.equal(duringLoad.status, 409, JSON.stringify(duringLoad.json));
    assert.match(duringLoad.json.error, /workspace is loading/i);
    const renameDuringLoad = await post("/api/tabs/history/rename", { sessionPath: other.path, sessionId: other.id, revision: other.revision, name: "Nope" });
    assert.equal(renameDuringLoad.status, 409, JSON.stringify(renameDuringLoad.json));
    const loaded = await loading;
    assert.equal(loaded.status, 200, JSON.stringify(loaded.json));
    assert.deepEqual(loaded.json.data.closedIds, [holderTab.id]);
    // The workspace's saved file was deleted above: it opens fresh with a warning, never recreated.
    assert.ok(loaded.json.data.warnings.some((warning) => warning.code === "missing_session_file"), JSON.stringify(loaded.json.data.warnings));
    await assert.rejects(stat(file), { code: "ENOENT" });
    const ids = loaded.json.data.tabs.map((item) => item.id);
    if (ids.length) await post("/api/tabs/close", { ids, allowEmpty: true });
  });

  await t.test("Undo rechecks the file inside its reservation but still restores an unsaved conversation", async () => {
    const { file, entry } = await savedSession("undo-deleted");
    const tab = await openLive(entry);
    assert.equal((await post("/api/tabs/close", { ids: [tab.id], allowEmpty: true })).status, 200);
    await rm(file);
    const refused = await post("/api/tabs/reopen", { id: tab.id });
    assert.equal(refused.status, 404, JSON.stringify(refused.json));
    assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs.length, 0, "a removed conversation is not relaunched");

    // A conversation whose file is already absent when Undo is requested (like a
    // never-saved one) is restored as before.
    const { file: unsavedFile, entry: unsaved } = await savedSession("undo-unsaved");
    const unsavedTab = await openLive(unsaved);
    await rm(unsavedFile);
    assert.equal((await post("/api/tabs/close", { ids: [unsavedTab.id], allowEmpty: true })).status, 200);
    const restored = await post("/api/tabs/reopen", { id: unsavedTab.id });
    assert.equal(restored.status, 201, JSON.stringify(restored.json));
    await post("/api/tabs/close", { ids: [restored.json.data.tab.id], allowEmpty: true });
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
