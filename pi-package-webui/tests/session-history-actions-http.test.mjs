import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { matchRoutePolicy } from "../lib/server/route-policy.mjs";
import { LOCALHOST_ONLY_POST_ROUTES } from "../lib/trust-boundaries.mjs";
import { startSessionServer } from "./fixtures/settled-session-server.mjs";

const SESSION_ACTION_ROUTES = ["/api/tabs/history/delete", "/api/tabs/history/rename", "/api/tabs/history/suggest-title"];

function sessionLines({ id, cwd, name, prompt = "Plan the release" }) {
  const base = Date.UTC(2026, 4, 1, 10, 0, 0);
  const lines = [
    { type: "session", version: 3, id, timestamp: new Date(base).toISOString(), cwd },
    { type: "message", id: `${id}-u`, parentId: null, timestamp: new Date(base + 1_000).toISOString(), message: { role: "user", content: prompt, timestamp: base + 1_000 } },
    {
      type: "message", id: `${id}-a`, parentId: `${id}-u`, timestamp: new Date(base + 2_000).toISOString(),
      message: {
        role: "assistant", content: [{ type: "text", text: "Done." }], api: "openai-responses", provider: "openai", model: "gpt-5",
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop", timestamp: base + 2_000,
      },
    },
  ];
  if (name) lines.push({ type: "session_info", id: `${id}-n`, parentId: `${id}-a`, timestamp: new Date(base + 3_000).toISOString(), name });
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

/** Starts a disposable non-supervised server whose trash helper moves files into a private folder. */
async function startServer(t, { trash = "move" } = {}) {
  const helperRoot = await mkdtemp(path.join(tmpdir(), "webui-test-trash-"));
  t.after(() => rm(helperRoot, { recursive: true, force: true }));
  const trashDir = path.join(helperRoot, "trash");
  await mkdir(trashDir);
  const script = path.join(helperRoot, "trash.mjs");
  await writeFile(script, trash === "fail"
    ? "process.stderr.write('trash refused\\n'); process.exit(4);\n"
    : `import { rename } from "node:fs/promises";
import path from "node:path";
const target = process.argv.at(-1);
await rename(target, path.join(${JSON.stringify(trashDir)}, path.basename(target)));
`);
  const srv = await startSessionServer({
    extraEnv: { PI_WEBUI_TRASH_COMMAND: JSON.stringify([process.execPath, script]) },
  });
  t.after(async () => {
    // Stop Pi children through the server before the fixture terminates it.
    const open = await srv.jsonFetch("/api/tabs").catch(() => null);
    const ids = open?.json?.data?.tabs?.map((tab) => tab.id) || [];
    if (ids.length) await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids, allowEmpty: true } }).catch(() => {});
    await srv.close();
  });
  const tabs = await srv.jsonFetch("/api/tabs");
  const ids = tabs.json.data.tabs.map((tab) => tab.id);
  if (ids.length) await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids, allowEmpty: true } });
  return { ...srv, trashDir };
}

async function history(srv) {
  const response = await srv.jsonFetch("/api/tabs/history");
  assert.equal(response.status, 200, JSON.stringify(response.json));
  return response.json.data;
}

/** Waits until the tab reports its conversation id (Pi's first state can arrive after the open). */
async function knownLiveTab(srv, id) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(id)}`);
    const tab = await liveTab(srv, id);
    if (tab?.sessionId) return tab;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`tab ${id} never reported its session id`);
}

async function liveTab(srv, id) {
  const tabs = await srv.jsonFetch("/api/tabs");
  return tabs.json.data.tabs.find((tab) => tab.id === id);
}

test("session action routes are registered localhost-only POST routes", () => {
  for (const route of SESSION_ACTION_ROUTES) {
    assert.ok(LOCALHOST_ONLY_POST_ROUTES.has(route), `${route} must be localhost-only`);
    const policy = matchRoutePolicy("POST", route);
    assert.equal(policy?.localhostOnly, true);
    assert.equal(policy?.tab, "none", "saved-session actions work without an active tab");
  }
  assert.ok(LOCALHOST_ONLY_POST_ROUTES.has("/api/session-delete"), "the legacy delete route stays registered");
});

test("zero-tab history delete works past 200 entries without launching Pi and rejects stale revisions", { timeout: 120_000 }, async (t) => {
  const srv = await startServer(t);
  const total = 205;
  for (let index = 0; index < total; index += 1) {
    const id = `bulk-${String(index).padStart(3, "0")}`;
    await writeFile(path.join(srv.sessions, `${id}.jsonl`), sessionLines({ id, cwd: srv.project, name: `Bulk ${index}` }));
  }
  const listed = await history(srv);
  assert.equal(listed.sessions.length, total);
  assert.equal(listed.canDelete, true);
  assert.equal(typeof listed.historyVersion, "number");
  const target = listed.sessions.at(-1);
  assert.match(target.revision, /^r1\./);

  const unconfirmed = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { sessionPath: target.path, sessionId: target.id, revision: target.revision } });
  assert.equal(unconfirmed.status, 409);

  // An append between listing and confirmation makes the confirmation stale.
  const stale = listed.sessions[0];
  await appendFile(stale.path, `${JSON.stringify({ type: "session_info", id: "late", parentId: null, timestamp: new Date().toISOString(), name: "Late" })}\n`);
  const staleBytes = await readFile(stale.path);
  const staleDelete = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: stale.path, sessionId: stale.id, revision: stale.revision } });
  assert.equal(staleDelete.status, 409, JSON.stringify(staleDelete.json));
  assert.deepEqual(await readFile(stale.path), staleBytes, "a stale delete leaves the file byte-identical");

  const wrongId = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: target.path, sessionId: "other", revision: target.revision } });
  assert.equal(wrongId.status, 409);

  const deleted = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: target.path, sessionId: target.id, revision: target.revision } });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(deleted.json.data.method, "trash");
  assert.deepEqual(deleted.json.data.closedIds, []);
  assert.deepEqual(deleted.json.data.tabs, [], "deleting saved history must not launch Pi");
  assert.ok(deleted.json.data.historyVersion > listed.historyVersion);
  await assert.rejects(stat(target.path), { code: "ENOENT" });
  assert.deepEqual(await readdir(srv.trashDir), [path.basename(target.path)]);

  const after = await history(srv);
  assert.equal(after.sessions.length, total - 1);
  assert.ok(!after.sessions.some((entry) => entry.id === target.id));
  assert.equal(after.historyVersion, deleted.json.data.historyVersion);
  const tabs = await srv.jsonFetch("/api/tabs");
  assert.equal(tabs.json.data.historyVersion, deleted.json.data.historyVersion, "zero-tab views see the change through /api/tabs");
  assert.deepEqual(tabs.json.data.tabs, []);
});

test("live delete binds the confirmed tab, conversation and activity before stopping it", { timeout: 120_000 }, async (t) => {
  const srv = await startServer(t);
  const file = path.join(srv.sessions, "live.jsonl");
  await writeFile(file, sessionLines({ id: "live", cwd: srv.project, name: "Live thread" }));
  let catalog = await history(srv);
  const opened = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: file, sessionId: "live" } });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const tabId = opened.json.data.tab.id;
  let tab = await knownLiveTab(srv, tabId);
  assert.equal(tab.sessionId, "live");
  assert.match(tab.actionToken, /^a1\./);
  let entry = catalog.sessions.find((item) => item.id === "live");
  const bytes = await readFile(file);

  const historyOnly = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: entry.path, sessionId: "live", revision: entry.revision } });
  assert.equal(historyOnly.status, 409, "a history-only request is never upgraded into stopping a terminal");
  const staleToken = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: entry.path, sessionId: "live", revision: entry.revision, tabId, actionToken: `${tab.actionToken}x` } });
  assert.equal(staleToken.status, 409);
  const wrongTab = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: entry.path, sessionId: "live", revision: entry.revision, tabId: "missing-tab", actionToken: tab.actionToken } });
  assert.equal(wrongTab.status, 409);
  assert.ok(await liveTab(srv, tabId), "rejected requests leave the terminal open");
  assert.deepEqual(await readFile(file), bytes);

  // Live rename goes through Pi and changes the file, so the old revision is stale afterwards.
  const renamed = await srv.jsonFetch("/api/tabs/history/rename", { method: "POST", body: { tabId, actionToken: tab.actionToken, name: "  Renamed   live " } });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.equal(renamed.json.data.name, "Renamed live");
  assert.equal(renamed.json.data.tab.title, "Renamed live");
  const staleRevision = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: entry.path, sessionId: "live", revision: entry.revision, tabId, actionToken: tab.actionToken } });
  assert.equal(staleRevision.status, 409, "a conflict before the stop leaves the terminal open");
  assert.ok(await liveTab(srv, tabId));

  catalog = await history(srv);
  entry = catalog.sessions.find((item) => item.id === "live");
  assert.equal(entry.title, "Renamed live");
  tab = await liveTab(srv, tabId);
  const deleted = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: entry.path, sessionId: "live", revision: entry.revision, tabId, actionToken: tab.actionToken } });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.deepEqual(deleted.json.data.closedIds, [tabId]);
  assert.deepEqual(deleted.json.data.closedSessions, [{ id: tabId, sessionPath: null }]);
  assert.ok(!deleted.json.data.tabs.some((item) => item.id === tabId));
  await assert.rejects(stat(file), { code: "ENOENT" });
  assert.equal((await history(srv)).sessions.length, 0);
});

test("close reports saved paths, rechecks tokens, and coordinates Undo, offline rename and legacy delete", { timeout: 120_000 }, async (t) => {
  const srv = await startServer(t);
  const files = {};
  for (const id of ["alpha", "beta", "gamma"]) {
    files[id] = path.join(srv.sessions, `${id}.jsonl`);
    await writeFile(files[id], sessionLines({ id, cwd: srv.project, name: `Thread ${id}`, prompt: `Question about ${id}` }));
  }
  await history(srv);
  const opened = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: files.alpha, sessionId: "alpha" } });
  const tabId = opened.json.data.tab.id;
  const tab = await knownLiveTab(srv, tabId);
  const bytes = await readFile(files.alpha);

  const stale = await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids: [tabId], allowEmpty: true, actionTokens: { [tabId]: "a1.stale.stale" } } });
  assert.equal(stale.status, 409);
  assert.deepEqual(stale.json.failed.map((item) => item.id), [tabId], "the error lists the failed tab");
  assert.deepEqual(stale.json.closedIds, []);
  assert.ok(await liveTab(srv, tabId), "a stale confirmation keeps the tab open");

  const before = await history(srv);
  const closed = await srv.jsonFetch("/api/tabs/close", { method: "POST", body: { ids: [tabId, "unknown"], allowEmpty: true, actionTokens: { [tabId]: tab.actionToken } } });
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  assert.deepEqual(closed.json.data.closedIds, [tabId]);
  assert.deepEqual(closed.json.data.closedSessions, [{ id: tabId, sessionPath: await realpath(files.alpha) }]);
  assert.deepEqual(closed.json.data.failed, []);
  assert.ok(closed.json.data.historyVersion > before.historyVersion);
  assert.deepEqual(await readFile(files.alpha), bytes, "closing an idle thread keeps its history byte-identical");

  // Deleting the closed conversation removes its Undo descriptor.
  const alpha = (await history(srv)).sessions.find((item) => item.id === "alpha");
  const deleted = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: alpha.path, sessionId: "alpha", revision: alpha.revision } });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  const reopen = await srv.jsonFetch("/api/tabs/reopen", { method: "POST", body: { id: tabId } });
  assert.equal(reopen.status, 404, "Undo must not recreate a deleted conversation");
  await assert.rejects(stat(files.alpha), { code: "ENOENT" });

  // Offline rename of a closed conversation.
  let beta = (await history(srv)).sessions.find((item) => item.id === "beta");
  const renamed = await srv.jsonFetch("/api/tabs/history/rename", { method: "POST", body: { sessionPath: beta.path, sessionId: "beta", revision: beta.revision, name: "Beta renamed" } });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.equal(renamed.json.data.name, "Beta renamed");
  const staleRename = await srv.jsonFetch("/api/tabs/history/rename", { method: "POST", body: { sessionPath: beta.path, sessionId: "beta", revision: beta.revision, name: "Again" } });
  assert.equal(staleRename.status, 409);
  beta = (await history(srv)).sessions.find((item) => item.id === "beta");
  assert.equal(beta.title, "Beta renamed");
  const blankName = await srv.jsonFetch("/api/tabs/history/rename", { method: "POST", body: { sessionPath: beta.path, sessionId: "beta", revision: beta.revision, name: "   " } });
  assert.equal(blankName.status, 400);
  assert.equal((await srv.jsonFetch("/api/tabs")).json.data.tabs.length, 0, "offline rename never launches Pi");

  // Title suggestions take exactly one source and validate it before any model call.
  const both = await srv.jsonFetch("/api/tabs/history/suggest-title", { method: "POST", body: { sessionPath: beta.path, sessionId: "beta", revision: beta.revision, draftText: "draft" } });
  assert.equal(both.status, 400);
  const neither = await srv.jsonFetch("/api/tabs/history/suggest-title", { method: "POST", body: {} });
  assert.equal(neither.status, 400);
  const staleSuggest = await srv.jsonFetch("/api/tabs/history/suggest-title", { method: "POST", body: { sessionPath: beta.path, sessionId: "beta", revision: "r1.stale" } });
  assert.equal(staleSuggest.status, 409);

  // The legacy route keeps its request format and now invalidates history too.
  const gammaTab = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: files.gamma, sessionId: "gamma" } });
  const version = (await history(srv)).historyVersion;
  const legacyOpen = await srv.jsonFetch("/api/session-delete", { method: "POST", body: { tabId: gammaTab.json.data.tab.id, sessionPath: files.gamma, confirmed: true } });
  assert.equal(legacyOpen.status, 400, "the legacy route still refuses open sessions");
  const legacy = await srv.jsonFetch("/api/session-delete", { method: "POST", body: { tabId: gammaTab.json.data.tab.id, sessionPath: beta.path, confirmed: true } });
  assert.equal(legacy.status, 200, JSON.stringify(legacy.json));
  const afterLegacy = await history(srv);
  assert.ok(afterLegacy.historyVersion > version);
  assert.deepEqual(afterLegacy.sessions.map((item) => item.id), ["gamma"]);
});

test("a failed removal after the stop reports the closed tab and keeps the conversation", { timeout: 120_000 }, async (t) => {
  const srv = await startServer(t, { trash: "fail" });
  const file = path.join(srv.sessions, "kept.jsonl");
  const other = path.join(srv.sessions, "other.jsonl");
  await writeFile(file, sessionLines({ id: "kept", cwd: srv.project, name: "Kept thread" }));
  await writeFile(other, sessionLines({ id: "other", cwd: srv.project, name: "Other thread" }));
  await history(srv);
  const opened = await srv.jsonFetch("/api/tabs/history", { method: "POST", body: { sessionPath: file, sessionId: "kept" } });
  const tabId = opened.json.data.tab.id;
  const tab = await knownLiveTab(srv, tabId);
  const entry = (await history(srv)).sessions.find((item) => item.id === "kept");
  const bytes = await readFile(file);

  const failed = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: entry.path, sessionId: "kept", revision: entry.revision, tabId, actionToken: tab.actionToken } });
  assert.equal(failed.status, 500, JSON.stringify(failed.json));
  assert.equal(failed.json.code, "delete_failed_after_stop");
  assert.match(failed.json.error, /terminal was closed, but the conversation was not deleted/i);
  assert.deepEqual(failed.json.closedIds, [tabId]);
  assert.deepEqual(failed.json.closedSessions, [{ id: tabId, sessionPath: entry.path }]);
  assert.ok(!failed.json.tabs.some((item) => item.id === tabId));
  assert.deepEqual(await readFile(file), bytes, "the surviving conversation is untouched");
  const after = await history(srv);
  assert.ok(after.sessions.some((item) => item.id === "kept"), "the kept conversation stays in saved history");
  assert.equal(after.historyVersion, failed.json.historyVersion);

  // A differently cased path is the same conversation on Windows; it resolves instead of being refused as unknown.
  const otherEntry = after.sessions.find((item) => item.id === "other");
  const alias = process.platform === "win32" ? otherEntry.path.toUpperCase() : otherEntry.path;
  const aliasDelete = await srv.jsonFetch("/api/tabs/history/delete", { method: "POST", body: { confirmed: true, sessionPath: alias, sessionId: "other", revision: otherEntry.revision } });
  assert.equal(aliasDelete.status, 500, JSON.stringify(aliasDelete.json));
  assert.equal(aliasDelete.json.code, "delete_failed");
  assert.deepEqual(aliasDelete.json.closedIds, []);
  assert.ok((await stat(other)).isFile(), "a refused trash never falls back to permanent removal");
});
