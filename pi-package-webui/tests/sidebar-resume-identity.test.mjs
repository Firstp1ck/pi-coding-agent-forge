import assert from "node:assert/strict";
import { readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { fakePiCli, startSessionServer } from "./fixtures/settled-session-server.mjs";
import { createSessionContext } from "../public/session-context.mjs";
import {
  evaluateSidebarContextTransition,
  sidebarCatalogKey,
  sidebarContextScopeKey,
} from "../public/sidebar-context-policy.mjs";
import { normalizeWorkspaceOrganizationContext } from "../public/workspace-draft-store.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const appSource = await readFile(path.join(packageRoot, "public", "app.js"), "utf8");

function extractFunction(source, name) {
  const match = new RegExp(`(?:async\\s+)?function\\s+${name}\\s*\\(`).exec(source);
  assert.ok(match, `missing function ${name} in public/app.js`);
  const start = match.index;
  // Walk past the parameter list (which may contain destructuring braces) to find the body `{`.
  let parenDepth = 0;
  let paramEnd = -1;
  for (let i = source.indexOf("(", start); i < source.length; i += 1) {
    if (source[i] === "(") parenDepth += 1;
    else if (source[i] === ")") {
      parenDepth -= 1;
      if (parenDepth === 0) { paramEnd = i; break; }
    }
  }
  assert.ok(paramEnd > start, `unterminated parameter list for ${name}`);
  const openBrace = source.indexOf("{", paramEnd);
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = openBrace; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (inLineComment) {
      if (ch === "\n") inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") { inBlockComment = false; i += 1; }
      continue;
    }
    if (escaped) { escaped = false; continue; }
    if (inSingle) {
      if (ch === "\\") escaped = true;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (ch === "\\") escaped = true;
      else if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && next === "/") { inLineComment = true; i += 1; continue; }
    if (ch === "/" && next === "*") { inBlockComment = true; i += 1; continue; }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inTemplate = true; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

function makeSampleSession({ id, cwd, turns = 2, name }) {
  const baseMs = Date.UTC(2026, 6, 10, 12, 0, 0);
  const lines = [{ type: "session", version: 3, id, timestamp: new Date(baseMs).toISOString(), cwd }];
  let parentId = null;
  for (let i = 0; i < turns; i += 1) {
    const u = `${id}-u-${i}`;
    const a = `${id}-a-${i}`;
    lines.push({
      type: "message",
      id: u,
      parentId,
      timestamp: new Date(baseMs + i * 60_000).toISOString(),
      message: { role: "user", content: `${id} prompt ${i + 1}`, timestamp: baseMs + i * 60_000 },
    });
    lines.push({
      type: "message",
      id: a,
      parentId: u,
      timestamp: new Date(baseMs + i * 60_000 + 5_000).toISOString(),
      message: {
        role: "assistant",
        content: [{ type: "text", text: `${id} answer ${i + 1}` }],
        api: "openai-responses",
        provider: "openai",
        model: "gpt-5",
        usage: { input: 5, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 10, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop",
        timestamp: baseMs + i * 60_000 + 5_000,
      },
    });
    parentId = a;
  }
  if (name) {
    lines.push({
      type: "session_info",
      id: `${id}-info`,
      parentId,
      timestamp: new Date(baseMs + turns * 60_000).toISOString(),
      name,
    });
  }
  return `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`;
}

async function atomicWrite(file, content) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, content, "utf8");
  await rename(tmp, file);
}

test("real Pi HTTP Resume rejects replaced file at open path across sidebar, picker with sessionId, and legacy path-only picker without relabeling or mutating choices", { timeout: 120_000 }, async (t) => {
  const srv = await startSessionServer();
  t.after(srv.close);

  const getTabs = async () => (await srv.jsonFetch("/api/tabs")).json.data;
  const sourceTabId = (await getTabs()).tabs[0].id;

  for (const mode of ["sidebar", "picker"]) {
    const file = path.join(srv.sessions, `${mode}-swap.jsonl`);
    const idA = `${mode}-A`;
    const idB = `${mode}-B`;
    const route = mode === "sidebar"
      ? "/api/tabs/history"
      : `/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`;

    const writeAndList = async (id) => {
      await atomicWrite(file, makeSampleSession({ id, cwd: srv.project, turns: 2, name: `Thread ${id}` }));
      const listed = (await srv.jsonFetch("/api/tabs/history")).json.data.sessions.find((s) => s.path === file);
      assert.equal(listed?.id, id);
    };

    await writeAndList(idA);
    const initial = await srv.jsonFetch(route, {
      method: "POST",
      body: { sessionPath: file, sessionId: idA, includeSnapshot: true },
    });
    assert.equal(initial.status, 200, JSON.stringify(initial.json));
    const liveTabId = initial.json.data.tab.id;
    assert.equal(initial.json.data.tab.organizationTarget?.sessionId, idA);
    assert.equal(initial.json.data.initialSnapshot?.messages?.length, 4, `${mode} fresh open must include initialSnapshot`);
    assert.match(initial.json.data.initialSnapshot?.digest || "", /^[0-9a-f]{64}$/);

    // Wait for real Pi priming and pin A so we can prove choices survive unchanged.
    const stateBefore = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(liveTabId)}`);
    assert.equal(stateBefore.status, 200);
    assert.equal(stateBefore.json.data.sessionId, idA);

    const tabsBeforePin = await getTabs();
    const orgBeforePin = tabsBeforePin.organization;
    const pinRes = await srv.jsonFetch("/api/session-organization", {
      method: "PUT",
      body: {
        boot: orgBeforePin.boot,
        catalogId: orgBeforePin.catalogId,
        workspaceId: orgBeforePin.workspaceId,
        activationGeneration: orgBeforePin.activationGeneration,
        actions: [{
          action: "pin",
          target: { kind: "saved", path: file, sessionId: idA },
          expectedRevision: 1,
        }],
      },
    });
    assert.equal(pinRes.status, 200, JSON.stringify(pinRes.json));

    const tabsBeforeSwap = await getTabs();
    const revBeforeSwap = tabsBeforeSwap.organization.revision;
    const tabCountBeforeSwap = tabsBeforeSwap.tabs.length;

    // Atomically replace A's file with B and refresh history so catalog advertises B.
    await writeAndList(idB);

    // 1. Request B on the mode's route with explicit sessionId -> must reject 409.
    const swappedExplicit = await srv.jsonFetch(route, {
      method: "POST",
      body: { sessionPath: file, sessionId: idB, includeSnapshot: true },
    });
    assert.equal(swappedExplicit.status, 409, `${mode} explicit B must reject 409, got ${JSON.stringify(swappedExplicit.json)}`);
    assert.equal(swappedExplicit.json.data?.initialSnapshot, undefined);

    // 2. Legacy path-only picker request (no sessionId) reads disk header B and must also reject 409.
    const swappedLegacyPicker = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`, {
      method: "POST",
      body: { sessionPath: file, includeSnapshot: true },
    });
    assert.equal(swappedLegacyPicker.status, 409, `${mode} legacy path-only picker must reject 409, got ${JSON.stringify(swappedLegacyPicker.json)}`);

    // Verify live tab A, advertised organizationTarget, org revision, pin/placement, and tab count are all untouched.
    const stateAfter = await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(liveTabId)}`);
    assert.equal(stateAfter.json.data.sessionId, idA);
    const tabsAfterSwap = await getTabs();
    assert.equal(tabsAfterSwap.tabs.length, tabCountBeforeSwap);
    assert.equal(tabsAfterSwap.tabs.find((tab) => tab.id === liveTabId)?.organizationTarget?.sessionId, idA);
    assert.equal(tabsAfterSwap.organization.revision, revBeforeSwap);

    // Restore A on disk -> reusing A succeeds without snapshot and preserves A's pin & revision.
    await writeAndList(idA);
    const reusedA = await srv.jsonFetch(route, {
      method: "POST",
      body: { sessionPath: file, sessionId: idA, includeSnapshot: true },
    });
    assert.equal(reusedA.status, 200, JSON.stringify(reusedA.json));
    assert.equal(reusedA.json.data.tab.id, liveTabId);
    assert.equal(reusedA.json.data.initialSnapshot, undefined, "reusing live A must omit initialSnapshot");
    const orgSnap = (await srv.jsonFetch("/api/session-organization")).json.data;
    assert.equal(orgSnap.revision, revBeforeSwap);
    const recA = orgSnap.records.find((r) => r.sessionId === idA);
    assert.ok(recA?.pinOrder >= 1, "A's pin must remain intact");
    assert.equal(orgSnap.records.some((r) => r.sessionId === idB), false, "B must never receive organization choices");
  }
});

test("real Pi HTTP Resume avoids SessionManager.open on bad files, enforces missing folder/symlink guards, and coalesces concurrent matching opens", { timeout: 120_000 }, async (t) => {
  const srv = await startSessionServer();
  t.after(srv.close);

  const getTabs = async () => (await srv.jsonFetch("/api/tabs")).json.data;
  const sourceTabId = (await getTabs()).tabs[0].id;
  const initialCount = (await getTabs()).tabs.length;

  // 1. Corrupt/bad session file on /api/switch-session must fail 409 read-only without rewriting disk.
  const badFile = path.join(srv.sessions, "corrupt-picker.jsonl");
  const badBytes = "not valid jsonl header\n";
  await writeFile(badFile, badBytes, "utf8");
  const badRes = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`, {
    method: "POST",
    body: { sessionPath: badFile, includeSnapshot: true },
  });
  assert.equal(badRes.status, 409, JSON.stringify(badRes.json));
  assert.equal(await readFile(badFile, "utf8"), badBytes, "bad file must remain untouched (no speculative SessionManager.open)");

  // 2. Missing working folder on /api/switch-session must fail 404 without launching Pi.
  const missingCwdFile = path.join(srv.sessions, "missing-cwd.jsonl");
  await writeFile(missingCwdFile, makeSampleSession({ id: "missing-cwd", cwd: path.join(srv.root, "nonexistent-folder"), turns: 1 }));
  const missingCwdRes = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`, {
    method: "POST",
    body: { sessionPath: missingCwdFile, sessionId: "missing-cwd", includeSnapshot: true },
  });
  assert.equal(missingCwdRes.status, 404, JSON.stringify(missingCwdRes.json));
  assert.match(missingCwdRes.json.error || "", /working folder/i);

  // 3. Symlinked .jsonl file inside session dir must fail 403 on picker.
  const realFile = path.join(srv.sessions, "real-target.jsonl");
  const linkFile = path.join(srv.sessions, "link-target.jsonl");
  await writeFile(realFile, makeSampleSession({ id: "real-target", cwd: srv.project, turns: 1 }));
  await symlink(realFile, linkFile);
  const linkRes = await srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`, {
    method: "POST",
    body: { sessionPath: linkFile, sessionId: "real-target", includeSnapshot: true },
  });
  assert.equal(linkRes.status, 403, JSON.stringify(linkRes.json));

  // Confirm none of the rejected requests created tabs.
  assert.equal((await getTabs()).tabs.length, initialCount);

  // 4. Concurrent matching sidebar + picker opens launch ONCE and share one tab.
  const concurrentFile = path.join(srv.sessions, "concurrent-match.jsonl");
  await writeFile(concurrentFile, makeSampleSession({ id: "concurrent-match", cwd: srv.project, turns: 2 }));
  await srv.jsonFetch("/api/tabs/history");

  const [sideRes, pickRes] = await Promise.all([
    srv.jsonFetch("/api/tabs/history", {
      method: "POST",
      body: { sessionPath: concurrentFile, sessionId: "concurrent-match", includeSnapshot: true },
    }),
    srv.jsonFetch(`/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`, {
      method: "POST",
      body: { sessionPath: concurrentFile, sessionId: "concurrent-match", includeSnapshot: true },
    }),
  ]);
  assert.equal(sideRes.status, 200, JSON.stringify(sideRes.json));
  assert.equal(pickRes.status, 200, JSON.stringify(pickRes.json));
  assert.equal(sideRes.json.data.tab.id, pickRes.json.data.tab.id, "matching concurrent sidebar and picker requests must share one tab");
  assert.equal((await getTabs()).tabs.length, initialCount + 1, "matching concurrent opens must launch only one Pi tab");
  const snapshotCount = [sideRes.json.data.initialSnapshot, pickRes.json.data.initialSnapshot].filter(Boolean).length;
  assert.equal(snapshotCount, 1, "exactly the single fresh launch initiator should receive initialSnapshot");
  await rm(linkFile, { force: true });
});

test("app.js Pi picker sends sessionId, OMP picker omits it, and both picker and sidebar reject mismatched organizationTarget before switching or caching", async () => {
  const sharedContextHelpersSource = [
    "getWorkspaceOrganizationContext",
    "isWorkspaceOrganizationSupported",
    "isSidebarOrganizationShared",
    "workspaceContextOwnershipKey",
    "browserRetiredBootSets",
    "isBrowserBootRetired",
    "captureBrowserContextRequestToken",
    "evaluateIncomingBrowserOrganizationContext",
    "syncResponseTabs",
  ].map((name) => extractFunction(appSource, name)).join("\n");
  const pickerSource = extractFunction(appSource, "openNativeResumeSelector");
  const sidebarSource = extractFunction(appSource, "resumeSavedSession");

  const makeOrgContext = (overrides = {}) => normalizeWorkspaceOrganizationContext({
    boot: "boot-1",
    catalogId: "cat-1",
    workspaceId: "ws-1",
    initialWorkspaceId: "ws-1",
    activationGeneration: 1,
    revision: 1,
    status: "ready",
    readOnly: false,
    ...overrides,
  });

  const runPickerCase = async ({ agentBackend, switchResponse, shared = true, beforeSwitchResolve = null, retiredBoots = [] }) => {
    const requests = [];
    const actions = new Map();
    const errors = [];
    const switched = [];
    const synced = [];
    const cached = [];
    const drifts = [];
    let closedDialog = false;
    let orgRefreshes = 0;
    let onSelectCallback = null;

    const sessionContext = createSessionContext();
    sessionContext.activate("tab-source");
    const initialOrg = shared ? makeOrgContext() : null;
    const ctx = {
      agentBackend,
      nativeResumeRequestSerial: 0,
      draftNavigationRevision: 1,
      historyBoot: "boot-1",
      serverBootIdentity: "boot-1",
      activeTabId: "tab-source",
      tabs: [{ id: "tab-source" }],
      themeCustomizerState: null,
      workspaceOrganizationContext: initialOrg,
      retiredWorkspaceOrganizationBoots: new Set(retiredBoots),
      retiredServerBootIdentities: new Set(retiredBoots),
      highestSidebarActivationByCatalog: initialOrg
        ? new Map([[sidebarCatalogKey(initialOrg), initialOrg.activationGeneration]])
        : new Map(),
      browserBootObservationSeq: 1,
      browserContextObservationSeq: 1,
      browserOnlineObservationSeq: 1,
      evaluateSidebarContextTransition,
      sidebarCatalogKey,
      sidebarContextScopeKey,
      normalizeWorkspaceOrganizationContext,
      handleSessionOrganizationContextDrift(info) { drifts.push(info); },
      activeTabContext: (tabId = ctx.activeTabId) => sessionContext.capture(tabId),
      isCurrentTabContext: (tabContext) => sessionContext.isCurrent(tabContext),
      elements: {
        nativeCommandSearch: { value: "", oninput: null },
        nativeCommandActions: { replaceChildren() { actions.clear(); } },
        nativeCommandBody: { replaceChildren() {} },
      },
      openNativeCommandDialog() {},
      renderNativeLoading() {},
      setNativeCommandError(msg) { if (msg) errors.push(msg); },
      closeNativeCommandDialog() { closedDialog = true; },
      addNativeCommandAction(label, handler) {
        const btn = { label, handler, disabled: false };
        actions.set(label, btn);
        return btn;
      },
      renderNativeSelectorItems(items, opts) {
        onSelectCallback = () => opts.onSelect(items[0]);
      },
      formatRelativeDate: () => "just now",
      sessionOrganizationSync: shared
        ? { refresh: () => { orgRefreshes += 1; return Promise.resolve(); } }
        : null,
      provisionalTranscripts: new Set(),
      provisionalTranscriptDigests: new WeakMap(),
      cacheMessagesForTab(tabId, messages, key) { cached.push({ tabId, messages, key }); },
      applyAuthoritativeTabSnapshot(nextTabs) { ctx.tabs = nextTabs; },
      syncTabMetadata() {},
      applyTabMetadata(tab) { synced.push(tab); },
      async switchTab(id) { switched.push(id); },
      async refreshAll() {},
      addTransientMessage() {},
      async nativeCommandApi(url, opts) {
        requests.push({ url, opts });
        if (url.startsWith("/api/sessions")) {
          return {
            ok: true,
            data: {
              sessions: [{ path: "/sessions/shared.jsonl", id: "sess-B", name: "Session B", cwd: "/proj", messageCount: 2 }],
            },
          };
        }
        if (typeof beforeSwitchResolve === "function") {
          beforeSwitchResolve(ctx);
        }
        return switchResponse;
      },
    };
    vm.runInNewContext(`${sharedContextHelpersSource}\n${pickerSource}\nthis.openNativeResumeSelector = openNativeResumeSelector;`, ctx);
    await ctx.openNativeResumeSelector("current");
    onSelectCallback();
    await actions.get("Resume").handler();
    return { requests, errors, switched, synced, cached, drifts, closedDialog, orgRefreshes };
  };

  // 1. Pi picker sends selected session.id and switches on matching verified target.
  const piOk = await runPickerCase({
    agentBackend: "pi",
    switchResponse: {
      ok: true,
      data: {
        tab: { id: "tab-B", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-B" } },
        initialSnapshot: { messages: [{ role: "user", content: "Hi B" }], digest: "d".repeat(64) },
      },
    },
  });
  const piPost = piOk.requests.find((r) => r.url === "/api/switch-session");
  assert.deepEqual({ ...piPost.opts.body }, { sessionPath: "/sessions/shared.jsonl", sessionId: "sess-B", includeSnapshot: true });
  assert.deepEqual(piOk.switched, ["tab-B"]);
  assert.equal(piOk.synced.length, 1);
  assert.equal(piOk.cached.length, 1);
  assert.equal(piOk.orgRefreshes, 1);

  // 2. OMP picker omits sessionId (explicit non-shared / legacy context).
  const ompOk = await runPickerCase({
    agentBackend: "omp",
    shared: false,
    switchResponse: { ok: true, data: { tab: { id: "tab-omp" } } },
  });
  const ompPost = ompOk.requests.find((r) => r.url === "/api/switch-session");
  assert.deepEqual({ ...ompPost.opts.body }, { sessionPath: "/sessions/shared.jsonl", includeSnapshot: true });
  assert.deepEqual(ompOk.switched, ["tab-omp"]);

  // 3. Pi picker rejects mismatched organizationTarget without syncing, caching snapshot, closing dialog, or switching tabs.
  const piMismatch = await runPickerCase({
    agentBackend: "pi",
    switchResponse: {
      ok: true,
      data: {
        tab: { id: "tab-A", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-A" } },
        initialSnapshot: { messages: [{ role: "user", content: "Wrong A" }], digest: "a".repeat(64) },
      },
    },
  });
  assert.equal(piMismatch.switched.length, 0);
  assert.equal(piMismatch.synced.length, 0);
  assert.equal(piMismatch.cached.length, 0);
  assert.equal(piMismatch.closedDialog, false);
  assert.match(piMismatch.errors[0] || "", /changed/i);

  // 4. Sidebar resumeSavedSession rejects mismatched organizationTarget without applying metadata, caching, or switching tabs.
  const runSidebarCase = async ({ response, retiredBoots = [] }) => {
    const sideEvents = [];
    const sideApplied = [];
    const sideCached = [];
    const sideSwitched = [];
    const sideDrifts = [];
    let sideRefreshed = 0;
    const sessionContext = createSessionContext();
    sessionContext.activate("tab-other");
    const initialOrg = makeOrgContext();
    const sideCtx = {
      openingSession: null,
      draftNavigationRevision: 1,
      historyBoot: "boot-1",
      serverBootIdentity: "boot-1",
      activeTabId: "tab-other",
      tabs: [{ id: "tab-other" }],
      themeCustomizerState: null,
      workspaceOrganizationContext: initialOrg,
      retiredWorkspaceOrganizationBoots: new Set(retiredBoots),
      retiredServerBootIdentities: new Set(retiredBoots),
      highestSidebarActivationByCatalog: new Map([[sidebarCatalogKey(initialOrg), initialOrg.activationGeneration]]),
      browserBootObservationSeq: 1,
      browserContextObservationSeq: 1,
      browserOnlineObservationSeq: 1,
      evaluateSidebarContextTransition,
      sidebarCatalogKey,
      sidebarContextScopeKey,
      normalizeWorkspaceOrganizationContext,
      handleSessionOrganizationContextDrift(info) { sideDrifts.push(info); },
      activeTabContext: (tabId = sideCtx.activeTabId) => sessionContext.capture(tabId),
      isCurrentTabContext: (tabContext) => sessionContext.isCurrent(tabContext),
      scheduleTabsRender() {},
      applyTabMetadata(t) { sideApplied.push(t); },
      applyAuthoritativeTabSnapshot(nextTabs) { sideCtx.tabs = nextTabs; },
      syncTabMetadata() {},
      sessionOrganizationSync: { refresh: () => Promise.resolve() },
      provisionalTranscripts: new Set(),
      provisionalTranscriptDigests: new WeakMap(),
      cacheMessagesForTab(id, m) { sideCached.push({ id, m }); },
      async switchTab(id) { sideSwitched.push(id); },
      addEvent(msg, level) { sideEvents.push({ msg, level }); },
      refreshSavedSessions() { sideRefreshed += 1; return Promise.resolve(); },
      async api() { return response; },
    };
    vm.runInNewContext(`${sharedContextHelpersSource}\n${sidebarSource}\nthis.resumeSavedSession = resumeSavedSession;`, sideCtx);
    await sideCtx.resumeSavedSession({ path: "/sessions/shared.jsonl", id: "sess-B" });
    return { sideEvents, sideApplied, sideCached, sideSwitched, sideDrifts, sideRefreshed };
  };

  const sideMismatch = await runSidebarCase({
    response: {
      ok: true,
      data: {
        tab: { id: "tab-A", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-A" } },
        initialSnapshot: { messages: [{ role: "user", content: "Wrong A" }], digest: "a".repeat(64) },
      },
    },
  });
  assert.equal(sideMismatch.sideApplied.length, 0);
  assert.equal(sideMismatch.sideCached.length, 0);
  assert.equal(sideMismatch.sideSwitched.length, 0);
  assert.equal(sideMismatch.sideRefreshed, 1);
  assert.match(sideMismatch.sideEvents[0]?.msg || "", /changed/i);

  // 5. Real picker context guards drop stale activation, ahead organization drift, and retired historyBoot before side effects.
  const piScopeChanged = await runPickerCase({
    agentBackend: "pi",
    beforeSwitchResolve(ctx) {
      ctx.workspaceOrganizationContext = makeOrgContext({ workspaceId: "ws-2", activationGeneration: 2 });
    },
    switchResponse: {
      ok: true,
      data: {
        tab: { id: "tab-B", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-B" } },
        initialSnapshot: { messages: [{ role: "user", content: "Late B" }], digest: "b".repeat(64) },
      },
    },
  });
  assert.equal(piScopeChanged.synced.length, 0);
  assert.equal(piScopeChanged.cached.length, 0);
  assert.equal(piScopeChanged.switched.length, 0);
  assert.equal(piScopeChanged.closedDialog, false);

  const piAheadOrg = await runPickerCase({
    agentBackend: "pi",
    switchResponse: {
      ok: true,
      data: {
        organization: makeOrgContext({ workspaceId: "ws-2", activationGeneration: 2 }),
        tab: { id: "tab-B", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-B" } },
        initialSnapshot: { messages: [{ role: "user", content: "Ahead B" }], digest: "c".repeat(64) },
      },
    },
  });
  assert.equal(piAheadOrg.synced.length, 0);
  assert.equal(piAheadOrg.cached.length, 0);
  assert.equal(piAheadOrg.switched.length, 0);
  assert.equal(piAheadOrg.closedDialog, false);
  assert.equal(piAheadOrg.drifts.length, 1);
  assert.equal(piAheadOrg.drifts[0].reason, "resume_picker_ahead");

  const piRetiredBoot = await runPickerCase({
    agentBackend: "pi",
    retiredBoots: ["boot-retired-0"],
    switchResponse: {
      ok: true,
      data: {
        historyBoot: "boot-retired-0",
        tab: { id: "tab-B", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-B" } },
      },
    },
  });
  assert.equal(piRetiredBoot.synced.length, 0);
  assert.equal(piRetiredBoot.switched.length, 0);
  assert.equal(piRetiredBoot.closedDialog, false);

  // 6. Real sidebar context guards reject ahead organization drift and retired historyBoot before side effects.
  const sideAheadOrg = await runSidebarCase({
    response: {
      ok: true,
      data: {
        organization: makeOrgContext({ workspaceId: "ws-2", activationGeneration: 2 }),
        tab: { id: "tab-B", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-B" } },
        initialSnapshot: { messages: [{ role: "user", content: "Ahead B" }], digest: "c".repeat(64) },
      },
    },
  });
  assert.equal(sideAheadOrg.sideApplied.length, 0);
  assert.equal(sideAheadOrg.sideCached.length, 0);
  assert.equal(sideAheadOrg.sideSwitched.length, 0);
  assert.equal(sideAheadOrg.sideDrifts.length, 1);
  assert.equal(sideAheadOrg.sideDrifts[0].reason, "resume_picker_ahead");

  const sideRetiredBoot = await runSidebarCase({
    retiredBoots: ["boot-retired-0"],
    response: {
      ok: true,
      data: {
        historyBoot: "boot-retired-0",
        tab: { id: "tab-B", organizationTarget: { kind: "saved", path: "/sessions/shared.jsonl", sessionId: "sess-B" } },
      },
    },
  });
  assert.equal(sideRetiredBoot.sideApplied.length, 0);
  assert.equal(sideRetiredBoot.sideCached.length, 0);
  assert.equal(sideRetiredBoot.sideSwitched.length, 0);
});

test("HTTP concurrent [sidebar, picker, Undo] and [Undo, sidebar, picker] share one tab across real Pi and fake-pi ownership mode, while preserving prior-open protection", { timeout: 120_000 }, async (t) => {
  for (const useFakePi of [false, true]) {
    const srv = await startSessionServer(
      useFakePi
        ? { piBin: fakePiCli, extraEnv: { FAKE_PI_SESSION_OWNERSHIP: "1", FAKE_PI_CONTINUITY_MODE: "1" } }
        : {},
    );
    t.after(srv.close);

    const getTabs = async () => (await srv.jsonFetch("/api/tabs")).json.data;
    const initialTabs = await getTabs();
    const sourceTabId = initialTabs.tabs[0].id;
    if (useFakePi) {
      // Blank tabs without a persisted session file keep synthetic fake-session-* ownership IDs.
      const blankState = (await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(sourceTabId)}`)).json.data;
      assert.match(blankState.sessionId || "", /^fake-session-/);
    }

    for (const mode of ["solo", "resumeFirst", "undoFirst"]) {
      const id = `${useFakePi ? "fake" : "real"}-${mode}`;
      const file = path.join(srv.sessions, `${id}.jsonl`);
      await writeFile(file, makeSampleSession({ id, cwd: srv.project, turns: 1, name: `Thread ${id}` }));
      const listed = (await srv.jsonFetch("/api/tabs/history")).json.data.sessions.find((s) => s.path === file);
      assert.equal(listed?.id, id);

      const post = (route, body) => srv.jsonFetch(route, { method: "POST", body });
      const pickerCall = () => post(`/api/switch-session?tab=${encodeURIComponent(sourceTabId)}`, { sessionPath: file });
      const initial = await pickerCall();
      assert.equal(initial.status, 200, JSON.stringify(initial.json));
      const liveTab = initial.json.data.tab;
      const liveState = (await srv.jsonFetch(`/api/state?tab=${encodeURIComponent(liveTab.id)}`)).json.data;
      assert.equal(liveState.sessionId, id, `${id}: RPC sessionId must match persisted header id`);
      assert.equal(liveTab.organizationTarget?.sessionId, id);

      // Pin the thread before closing so Undo proves pre-close choices are restored once.
      const orgNow = (await getTabs()).organization;
      const orgSnap = (await srv.jsonFetch("/api/session-organization")).json.data;
      const rec = orgSnap.records.find((r) => r.kind === "saved" && r.sessionId === id);
      const pinRes = await srv.jsonFetch("/api/session-organization", {
        method: "PUT",
        body: {
          boot: orgNow.boot,
          catalogId: orgNow.catalogId,
          workspaceId: orgNow.workspaceId,
          activationGeneration: orgNow.activationGeneration,
          actions: [{ action: "pin", target: { kind: "saved", path: file, sessionId: id }, expectedRevision: rec?.revision ?? 0 }],
        },
      });
      assert.equal(pinRes.status, 200, JSON.stringify(pinRes.json));

      const closed = await post("/api/tabs/close", { ids: [liveTab.id] });
      assert.equal(closed.status, 200, JSON.stringify(closed.json));
      await srv.jsonFetch("/api/tabs/history");

      const sidebarCall = () => post("/api/tabs/history", { sessionPath: file, sessionId: id });
      const undoCall = () => post("/api/tabs/reopen", { id: liveTab.id });

      const calls = mode === "solo"
        ? [undoCall]
        : mode === "undoFirst"
          ? [undoCall, sidebarCall, pickerCall]
          : [sidebarCall, pickerCall, undoCall];
      const responses = await Promise.all(calls.map((fn) => fn()));

      const statuses = responses.map((r) => r.status);
      const expectedStatuses = mode === "solo" ? [201] : mode === "undoFirst" ? [201, 200, 200] : [200, 200, 201];
      assert.deepEqual(statuses, expectedStatuses, `${id}: unexpected statuses ${JSON.stringify(responses.map((r) => r.json))}`);

      const returnedTabIds = new Set(responses.map((r) => r.json.data?.tab?.id).filter(Boolean));
      assert.equal(returnedTabIds.size, 1, `${id}: all callers must share one tab ID`);
      const sharedTabId = [...returnedTabIds][0];
      const liveForFile = (await getTabs()).tabs.filter((tab) => tab.sessionFile === file);
      assert.equal(liveForFile.length, 1, `${id}: exactly one live process for saved file`);
      assert.equal(liveForFile[0].id, sharedTabId);

      const undoResp = responses.find((r) => r.status === 201);
      assert.ok(undoResp.json.data.organizationRecord?.pinOrder >= 1, `${id}: Undo must restore pre-close pin`);

      // Close and reopen via sidebar alone, then verify solo Undo rejects 409 ALREADY_OPEN without discarding the open tab.
      const close2 = await post("/api/tabs/close", { ids: [sharedTabId] });
      assert.equal(close2.status, 200);
      await srv.jsonFetch("/api/tabs/history");
      const priorSidebar = await sidebarCall();
      assert.equal(priorSidebar.status, 200);
      const blockedUndo = await post("/api/tabs/reopen", { id: sharedTabId });
      assert.equal(blockedUndo.status, 409, `${id}: Undo after unrelated prior open must reject 409`);
      assert.equal(blockedUndo.json.code, "ALREADY_OPEN");
      const stillOpen = (await getTabs()).tabs.filter((tab) => tab.sessionFile === file);
      assert.equal(stillOpen.length, 1);
      assert.equal(stillOpen[0].id, priorSidebar.json.data.tab.id);
      await post("/api/tabs/close", { ids: [stillOpen[0].id] });
    }
  }
});
