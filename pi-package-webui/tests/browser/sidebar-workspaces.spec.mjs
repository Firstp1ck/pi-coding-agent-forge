import { performance } from "node:perf_hooks";
import { expect, test } from "@playwright/test";
import {
  DESKTOP_VIEWPORT,
  LOOPBACK_REMOTE_LIMITATION,
  apiJson,
  apiRaw,
  assertNoPrivateTextOnWire,
  createDisposableWorkspaceServer,
  expectedSettledBadge,
  installTrafficMonitor,
  openDesktopAndPhoneClients,
  roundMs,
  seedFocusedDesktopLayout,
} from "./sidebar-workspaces-fixture.mjs";

// Real browser acceptance for plan §§7a–c and §11:
// - Disposable strictly-loopback server (127.0.0.1 + localhost) with synthetic
//   sessions and isolated profile/storage/cache directories.
// - Independent desktop focused context (1440x900) and authorized phone /remote
//   context (390x844 touch, real /remote-auth PIN unlock without logging secrets).
// - Phone shelves belong to a separate worker, so phone assertions use the real
//   available phone UI (composer, thread drawer, standalone drafts, peer switch
//   recovery) and authoritative authenticated server queries for shelf controls
//   not yet rendered on mobile.
test.use({
  video: "off",
  trace: "off",
  screenshot: "off",
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 12_000,
  navigationTimeout: 15_000,
  ...(process.env.PI_WEBUI_TEST_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PI_WEBUI_TEST_CHROMIUM } }
    : {}),
});
test.describe.configure({ mode: "serial", retries: 0 });

const shelfBody = (page, section) => page.locator(`[data-session-shelf-body="${section}"]`);
const shelfToggle = (page, section) => page.locator(`[data-session-shelf-toggle="${section}"]`);
const shelfCount = (page, section) => shelfToggle(page, section).locator(".session-shelf-count");
const keyedRow = (page, key) => page.locator(`#tabBar [data-sidebar-key=${JSON.stringify(key)}]`);
const savedRow = (page, sessionPath) => keyedRow(page, `saved:${sessionPath}`);
const liveRow = (page, tabId) => keyedRow(page, `tab:${tabId}`);
const draftRow = (page, draftId) => page.locator(`#tabBar [data-draft-id=${JSON.stringify(draftId)}]`);
const rowControl = (row) => row.locator(":scope > .terminal-tab-button");
const rowInSection = (page, section, sessionPath) =>
  shelfBody(page, section).locator(`[data-saved-session=${JSON.stringify(sessionPath)}]`);
const liveInSection = (page, section, tabId) =>
  shelfBody(page, section).locator(`[data-tab-id=${JSON.stringify(tabId)}]`);
const contextMenu = (page) => page.getByRole("menu");

async function expandSettled(page) {
  const toggle = shelfToggle(page, "settled");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(shelfBody(page, "settled")).toBeVisible();
}

async function chooseMenuAction(page, row, label) {
  await rowControl(row).click({ button: "right" });
  await expect(contextMenu(page)).toBeVisible();
  await contextMenu(page).getByRole("menuitem", { name: label, exact: true }).click();
  await expect(contextMenu(page)).toBeHidden();
}

async function waitForOrganizationPutAck(monitor, action) {
  const mark = monitor.mark();
  await action();
  const res = await monitor.waitForResponse(
    (entry) => entry.method === "PUT" && entry.pathname === "/api/session-organization",
    { after: mark, timeoutMs: 10_000, description: "PUT /api/session-organization" },
  );
  expect(res.status, "PUT /api/session-organization HTTP status").toBe(200);
  return res;
}

async function pinnedKeys(page) {
  return shelfBody(page, "top")
    .locator(".terminal-tab-pinned[data-sidebar-key]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.sidebarKey));
}

async function selectDesktopLiveTab(page, tabId) {
  await expect(page.locator(`#tabBar [data-tab-id=${JSON.stringify(tabId)}]`)).toHaveCount(1, { timeout: 10_000 });
  const direct = liveRow(page, tabId);
  if ((await direct.count()) > 0 && await direct.isVisible()) {
    await rowControl(direct).click();
    return;
  }
  // Tab may live inside a custom group dropdown in focused shelves.
  const groupItem = page.locator(`#tabBar .terminal-tab-group-item[data-tab-id=${JSON.stringify(tabId)}]`);
  const groupWrapper = page.locator("#tabBar .terminal-tab-group", {
    has: page.locator(`.terminal-tab-group-item[data-tab-id=${JSON.stringify(tabId)}]`),
  });
  await groupWrapper.hover();
  await expect(groupItem).toBeVisible();
  await groupItem.locator(".terminal-tab-group-item-button").click();
}

async function openPhoneTabsDrawer(phonePage) {
  const toggle = phonePage.locator("#terminalTabsToggleButton");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(phonePage.locator("#terminalTabsDrawerContent")).toBeVisible();
}

async function closePhoneTabsDrawer(phonePage) {
  const toggle = phonePage.locator("#terminalTabsToggleButton");
  if ((await toggle.getAttribute("aria-expanded")) === "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
}

async function selectPhoneLiveTab(phonePage, tabId) {
  await openPhoneTabsDrawer(phonePage);
  await expect(phonePage.locator(`#tabBar [data-tab-id=${JSON.stringify(tabId)}]`)).toHaveCount(1, { timeout: 10_000 });
  const groupItem = phonePage.locator(`#tabBar .terminal-tab-group-item[data-tab-id=${JSON.stringify(tabId)}]`);
  if ((await groupItem.count()) > 0) {
    const groupWrapper = phonePage.locator("#tabBar .terminal-tab-group", {
      has: phonePage.locator(`.terminal-tab-group-item[data-tab-id=${JSON.stringify(tabId)}]`),
    });
    if (!(await groupItem.isVisible())) {
      await groupWrapper.locator(".terminal-tab-group-button").tap();
      await expect(groupItem).toBeVisible();
    }
    await groupItem.locator(".terminal-tab-group-item-button").tap();
  } else {
    const tabButton = phonePage.locator(`#tabBar .terminal-tab[data-tab-id=${JSON.stringify(tabId)}] > .terminal-tab-button`);
    await expect(tabButton).toBeVisible();
    await tabButton.click();
  }
  await closePhoneTabsDrawer(phonePage);
}

async function waitForDesktopSidebarReady(desktopPage, desktopMonitor, mark, { label, expectedSettledCount } = {}) {
  await Promise.all([
    desktopMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
      { after: mark, timeoutMs: 15_000, description: `${label} GET /api/tabs` },
    ),
    desktopMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: mark, timeoutMs: 15_000, description: `${label} GET /api/session-organization` },
    ),
    desktopMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/tabs/history" && res.status === 200,
      { after: mark, timeoutMs: 15_000, description: `${label} GET /api/tabs/history` },
    ),
  ]);
  await expect(desktopPage.locator("#tabBar .session-shelves")).toBeVisible({ timeout: 15_000 });
  if (typeof expectedSettledCount === "number") {
    await expect(shelfCount(desktopPage, "settled")).toHaveText(expectedSettledBadge(expectedSettledCount), { timeout: 15_000 });
  }
}

async function gotoDesktopAndWaitReady(desktopPage, desktopMonitor, origin, { expectedSettledCount } = {}) {
  const mark = desktopMonitor.mark();
  await desktopPage.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
  await waitForDesktopSidebarReady(desktopPage, desktopMonitor, mark, {
    label: "desktop initial",
    expectedSettledCount,
  });
}

async function reloadDesktopPage(desktopPage, desktopMonitor, { expectedSettledCount } = {}) {
  const mark = desktopMonitor.mark();
  await desktopPage.reload({ waitUntil: "domcontentloaded" });
  await waitForDesktopSidebarReady(desktopPage, desktopMonitor, mark, {
    label: "desktop reload",
    expectedSettledCount,
  });
}

async function reloadPhonePage(phonePage, phoneMonitor) {
  const mark = phoneMonitor.mark();
  await phonePage.reload({ waitUntil: "domcontentloaded" });
  await Promise.all([
    phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
      { after: mark, timeoutMs: 15_000, description: "phone reload GET /api/tabs" },
    ),
    phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: mark, timeoutMs: 15_000, description: "phone reload GET /api/session-organization" },
    ),
  ]);
  await expect(phonePage.locator("#promptInput")).toBeVisible({ timeout: 15_000 });
}

async function createPhoneStandaloneDraft(phonePage, draftText) {
  await openPhoneTabsDrawer(phonePage);
  await phonePage.locator("#newTabButton").click();
  await expect(phonePage.locator("#newThreadDialog")).toBeVisible();
  await phonePage.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
  await expect(phonePage.locator("#newThreadDialog")).toBeHidden();
  await closePhoneTabsDrawer(phonePage);
  await phonePage.locator("#promptInput").fill(draftText);
}

async function saveNamedWorkspaceViaUi(page, monitor, name) {
  const mark = monitor.mark();
  await expect(page.locator("#workspaceSaveButton")).toBeEnabled();
  await page.locator("#workspaceMenuButton").click();
  await page.locator("#workspaceSaveButton").click();
  await expect(page.locator("#textPromptDialog")).toBeVisible();
  await page.locator("#textPromptInput").fill(name);
  await page.locator("#textPromptConfirmButton").click();
  const res = await monitor.waitForResponse(
    (entry) => entry.method === "POST" && entry.pathname === "/api/workspaces",
    { after: mark, timeoutMs: 10_000, description: `POST /api/workspaces (${name})` },
  );
  expect(res.status, `Save workspace ${name} status`).toBe(201);
  await expect(page.locator("#textPromptDialog")).toBeHidden();
  return res;
}

async function openLoadWorkspacePickerViaPalette(page, monitor) {
  const mark = monitor.mark();
  await page.locator("#commandPaletteButton").click();
  const search = page.locator(".tools-launcher-search");
  await expect(search).toBeVisible();
  await search.fill("Workspace: Load");
  const action = page.locator(".tools-launcher-list .tools-launcher-action", { hasText: /Workspace: Load/ }).first();
  await expect(action).toBeVisible();
  await action.click();
  await expect(page.locator("#workspaceLoadDialog")).toBeVisible();
  await monitor.waitForResponse(
    (entry) => entry.method === "GET" && entry.pathname === "/api/workspaces" && entry.status === 200,
    { after: mark, timeoutMs: 10_000, description: "GET /api/workspaces for load dialog" },
  );
}

async function openSavedRowViaDesktopUi(page, monitor, sessionPath) {
  const mark = monitor.mark();
  await rowControl(savedRow(page, sessionPath)).click();
  const res = await monitor.waitForResponse(
    (entry) => entry.method === "POST" && entry.pathname === "/api/tabs/history" && entry.status >= 200 && entry.status < 300,
    { after: mark, timeoutMs: 15_000, description: `POST /api/tabs/history (${sessionPath})` },
  );
  return res;
}

async function waitForTabForSession(origin, sessionId) {
  let matched = null;
  await expect.poll(async () => {
    const data = await apiJson(origin, "/api/tabs");
    matched = (data.tabs || []).find(
      (tab) => tab.organizationTarget?.kind === "saved" && tab.organizationTarget.sessionId === sessionId,
    ) || null;
    return matched?.id || null;
  }, { timeout: 15_000 }).not.toBeNull();
  return matched;
}

function sortedPinSessionIdsFromOrgSnapshot(snapshot) {
  return (snapshot.records || [])
    .filter((rec) => rec.kind === "saved" && typeof rec.pinOrder === "number")
    .sort((a, b) => b.pinOrder - a.pinOrder)
    .map((rec) => rec.sessionId);
}

function savedUnsettledSessionIdsFromOrgSnapshot(snapshot) {
  return (snapshot.records || [])
    .filter((rec) => rec.kind === "saved" && rec.place === "top" && !(typeof rec.pinOrder === "number"))
    .map((rec) => rec.sessionId)
    .sort();
}

test("A -> B -> named A -> automatic draft on same cwd preserves named vs dirty choices, groups, pin over Settled, private browser drafts, peer capture, reload, and restart with zero excess launches", async ({ browser }, testInfo) => {
  test.setTimeout(110_000);
  const tStart = performance.now();
  const server = await createDisposableWorkspaceServer({ sessionCount: 12, primingDelayMs: 60 });
  let clients = null;
  let freshContext = null;

  try {
    await server.start({ includeCwd: true });
    await server.verifyLocalhostReachable();

    // Start from a clean zero-tab state before building workspaces with real user actions.
    await server.closeAllTabs();
    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(12);
    const [
      sOpenA1,
      sOpenA2,
      sSavedUnsettledA,
      sPinnedUnsettledA,
      sPinOverSettledA,
      sDirtyPinnedA,
      sDirtySavedUnsettledA,
      sOpenB1,
      sSavedUnsettledB,
      sPinnedB,
      sUnrelatedSettled,
    ] = catalog.sessions;

    // All test sessions deliberately share the exact same projectCwd.
    for (const session of catalog.sessions) {
      expect(session.cwd).toBe(server.projectCwd);
    }

    // Open desktop + authorized phone before creating workspace content.
    clients = await openDesktopAndPhoneClients(browser, server, {
      expectedSavedCount: 12,
      expectLiveStream: false,
    });
    const { desktopPage, phonePage, desktopMonitor, phoneMonitor, phoneApiJson } = clients;
    const wireStartDesktop = desktopMonitor.mark();
    const wireStartPhone = phoneMonitor.mark();

    const DESKTOP_NAMED_A_STANDALONE = "PRIVATE_DESKTOP_NAMED_A_STANDALONE_101";
    const DESKTOP_NAMED_A_COMPOSER = "PRIVATE_DESKTOP_NAMED_A_COMPOSER_102";
    const DESKTOP_DIRTY_A_COMPOSER = "PRIVATE_DESKTOP_DIRTY_A_COMPOSER_103";
    const PHONE_NAMED_A_STANDALONE = "PRIVATE_PHONE_NAMED_A_STANDALONE_201";
    const PHONE_NAMED_A_COMPOSER = "PRIVATE_PHONE_NAMED_A_COMPOSER_202";
    const PHONE_DIRTY_A_COMPOSER = "PRIVATE_PHONE_DIRTY_A_COMPOSER_203";
    const privateMarkers = [
      DESKTOP_NAMED_A_STANDALONE,
      DESKTOP_NAMED_A_COMPOSER,
      DESKTOP_DIRTY_A_COMPOSER,
      PHONE_NAMED_A_STANDALONE,
      PHONE_NAMED_A_COMPOSER,
      PHONE_DIRTY_A_COMPOSER,
    ];

    await expandSettled(desktopPage);

    // ------------------------------------------------------------------
    // 1. Build and explicitly save "Workspace B" (same cwd) first so we can
    //    switch Dirty A -> Workspace B via the real picker later.
    // ------------------------------------------------------------------
    const startsBeforeB = (await server.starts()).length;
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sOpenB1.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sSavedUnsettledB.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinnedB.path), "Pin"));
    // Metadata-only Unsettle & Pin must launch zero Pi processes.
    expect((await server.starts()).length).toBe(startsBeforeB);

    await openSavedRowViaDesktopUi(desktopPage, desktopMonitor, sOpenB1.path);
    const tabB1Init = await waitForTabForSession(server.desktopOrigin, sOpenB1.id);
    expect((await server.starts()).length).toBe(startsBeforeB + 1);
    await expect(liveRow(desktopPage, tabB1Init.id)).toBeVisible();

    await saveNamedWorkspaceViaUi(desktopPage, desktopMonitor, "Workspace B");
    expect((await apiJson(server.desktopOrigin, "/api/workspaces")).automaticDraft).toBeNull();

    // Clear working copy to build Workspace A cleanly without disturbing Workspace B's saved revision.
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinnedB.path), "Unpin"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sSavedUnsettledB.path), "Settle"));
    await server.closeAllTabs();
    await expect(liveRow(desktopPage, tabB1Init.id)).toHaveCount(0);

    // ------------------------------------------------------------------
    // 2. Build Named "Workspace A" (open grouped Unsettled tabs, saved-only
    //    Unsettled row, ordered pins incl. pin over Settled, unrelated Settled,
    //    and distinct private drafts on desktop + authorized phone).
    // ------------------------------------------------------------------
    const startsBeforeA = (await server.starts()).length;
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sOpenA1.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sOpenA2.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sSavedUnsettledA.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinnedUnsettledA.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinnedUnsettledA.path), "Pin"));
    // Pin over underlying Settled placement (never Unsettled first): newest pin first.
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinOverSettledA.path), "Pin"));
    expect((await server.starts()).length).toBe(startsBeforeA);

    await openSavedRowViaDesktopUi(desktopPage, desktopMonitor, sOpenA1.path);
    const tabA1Init = await waitForTabForSession(server.desktopOrigin, sOpenA1.id);
    const openA2Mark = desktopMonitor.mark();
    await openSavedRowViaDesktopUi(desktopPage, desktopMonitor, sOpenA2.path);
    const tabA2Init = await waitForTabForSession(server.desktopOrigin, sOpenA2.id);
    expect((await server.starts()).length).toBe(startsBeforeA + 2);

    // Wait for tabA2Init's post-open priming and organization refresh to settle so
    // a sidebar redraw cannot detach the row mid-drag under parallel load.
    await Promise.all([
      desktopMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/state" && res.status === 200 && res.search.includes(`tab=${encodeURIComponent(tabA2Init.id)}`),
        { after: openA2Mark, timeoutMs: 15_000, description: "tabA2Init GET /api/state" },
      ),
      desktopMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
        { after: openA2Mark, timeoutMs: 15_000, description: "tabA2Init GET /api/session-organization" },
      ),
    ]);
    await expect(desktopPage.locator("#chat")).toHaveAttribute("aria-busy", "false");
    await expect(liveRow(desktopPage, tabA1Init.id)).toBeVisible();
    await expect(liveRow(desktopPage, tabA2Init.id)).toBeVisible();

    // Group the two open Unsettled tabs via real drag-and-drop.
    await liveRow(desktopPage, tabA2Init.id).dragTo(liveRow(desktopPage, tabA1Init.id));
    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);

    // Desktop private drafts: one pinned standalone draft + unsent composer text on sOpenA1.
    await desktopPage.locator("#newTabButton").click();
    await desktopPage.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await desktopPage.locator("#promptInput").fill(DESKTOP_NAMED_A_STANDALONE);
    await selectDesktopLiveTab(desktopPage, tabA1Init.id);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const desktopStandaloneId = await desktopPage.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    expect(desktopStandaloneId).toBeTruthy();
    await chooseMenuAction(desktopPage, draftRow(desktopPage, desktopStandaloneId), "Pin");
    await expect(draftRow(desktopPage, desktopStandaloneId)).toHaveClass(/terminal-tab-pinned/);
    await desktopPage.locator("#promptInput").fill(DESKTOP_NAMED_A_COMPOSER);

    // Phone private drafts: reload/sync phone onto live A tabs, verify desktop's standalone draft
    // is private to desktop, then create phone's own standalone draft + composer text on sOpenA1.
    await reloadPhonePage(phonePage, phoneMonitor);
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(0);
    await closePhoneTabsDrawer(phonePage);

    await createPhoneStandaloneDraft(phonePage, PHONE_NAMED_A_STANDALONE);
    await selectPhoneLiveTab(phonePage, tabA1Init.id);
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await closePhoneTabsDrawer(phonePage);
    await phonePage.locator("#promptInput").fill(PHONE_NAMED_A_COMPOSER);
    // Ensure phone's SSE stream is connected on tabA1Init so it receives workspace_saved and switch events.
    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200 && res.search.includes(`tab=${encodeURIComponent(tabA1Init.id)}`),
      { timeoutMs: 10_000, description: "phone SSE /api/events for tabA1Init" },
    );

    // Desktop must remain completely unaware of phone's standalone draft and composer text.
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_NAMED_A_COMPOSER);

    // Save Named "Workspace A" explicitly via UI.
    const phoneSaveEventWait = phoneMonitor.mark();
    await saveNamedWorkspaceViaUi(desktopPage, desktopMonitor, "Workspace A");
    expect((await apiJson(server.desktopOrigin, "/api/workspaces")).automaticDraft).toBeNull();
    // Wait for phone's org context / named snapshot to observe the save via SSE or list.
    await expect.poll(async () => {
      const ws = await phoneApiJson("/api/workspaces");
      return ws.workspaces.some((w) => w.name === "Workspace A");
    }, { timeout: 10_000 }).toBe(true);
    expect(phoneSaveEventWait).toBeGreaterThanOrEqual(0);

    // Verify Named A pin order on both desktop UI and authoritative phone query.
    expect(await pinnedKeys(desktopPage)).toEqual([
      `draft:${desktopStandaloneId}`,
      `saved:${sPinOverSettledA.path}`,
      `saved:${sPinnedUnsettledA.path}`,
    ]);
    expect(sortedPinSessionIdsFromOrgSnapshot(await phoneApiJson("/api/session-organization"))).toEqual([
      sPinOverSettledA.id,
      sPinnedUnsettledA.id,
    ]);

    // ------------------------------------------------------------------
    // 3. Dirty A: change choices + composer text AFTER saving Named A.
    // ------------------------------------------------------------------
    const startsBeforeDirty = (await server.starts()).length;
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sDirtyPinnedA.path), "Pin"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sDirtySavedUnsettledA.path), "Unsettle"));
    expect((await server.starts()).length).toBe(startsBeforeDirty);
    await desktopPage.locator("#promptInput").fill(DESKTOP_DIRTY_A_COMPOSER);
    await phonePage.locator("#promptInput").fill(PHONE_DIRTY_A_COMPOSER);

    expect(await pinnedKeys(desktopPage)).toEqual([
      `draft:${desktopStandaloneId}`,
      `saved:${sDirtyPinnedA.path}`,
      `saved:${sPinOverSettledA.path}`,
      `saved:${sPinnedUnsettledA.path}`,
    ]);

    // ------------------------------------------------------------------
    // 4. Cancel check + Automatic save notice, then Switch Dirty A -> Workspace B.
    // ------------------------------------------------------------------
    await openLoadWorkspacePickerViaPalette(desktopPage, desktopMonitor);
    await desktopPage.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace Workspace B" }).click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeVisible();
    await expect(desktopPage.locator("#workspaceReplaceAutoSaveNotice")).toBeVisible();
    await expect(desktopPage.locator("#workspaceReplaceAutoSaveNotice")).toContainText("Automatic draft");
    await expect(desktopPage.locator("#workspaceReplaceAutoSaveNotice")).toContainText("Load workspace");

    // Cancel leaves every thread, pin, draft, and automatic draft unchanged.
    await desktopPage.locator("#workspaceReplaceCancelButton").click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeHidden();
    await expect(desktopPage.locator("#workspaceLoadDialog")).toBeVisible();
    await desktopPage.locator("#workspaceLoadDialogCloseButton").click();
    await expect(desktopPage.locator("#workspaceLoadDialog")).toBeHidden();

    expect((await server.starts()).length).toBe(startsBeforeDirty);
    expect((await apiJson(server.desktopOrigin, "/api/workspaces")).automaticDraft).toBeNull();
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_DIRTY_A_COMPOSER);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_DIRTY_A_COMPOSER);
    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);

    // Now confirm Switch Dirty A -> Workspace B.
    const startsBeforeSwitchToB = (await server.starts()).length;
    await openLoadWorkspacePickerViaPalette(desktopPage, desktopMonitor);
    await desktopPage.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace Workspace B" }).click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeVisible();
    const loadBMark = desktopMonitor.mark();
    await desktopPage.locator("#workspaceReplaceSwitchButton").click();
    const loadBRes = await desktopMonitor.waitForResponse(
      (res) => res.method === "POST" && /^\/api\/workspaces\/[^/]+\/load$/.test(res.pathname),
      { after: loadBMark, timeoutMs: 15_000, description: "POST load Workspace B" },
    );
    expect(loadBRes.status).toBe(200);
    await expect(desktopPage.locator("#undoToast")).toBeVisible();
    await expect(desktopPage.locator("#undoToastMessage")).toContainText("Previous workspace saved to Automatic draft in Load workspace.");

    // Verify Workspace B on desktop: ONLY sOpenB1 launched (1 launch; zero for saved rows or Settled).
    const tabB1 = await waitForTabForSession(server.desktopOrigin, sOpenB1.id);
    const startsAfterSwitchToB = await server.starts();
    expect(startsAfterSwitchToB.length - startsBeforeSwitchToB).toBe(1);
    expect(startsAfterSwitchToB.at(-1).sessionFile).toBe(sOpenB1.path);

    await expect(liveRow(desktopPage, tabB1.id)).toBeVisible();
    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(0);
    await expect(rowInSection(desktopPage, "top", sSavedUnsettledB.path)).toHaveCount(1);
    expect(await pinnedKeys(desktopPage)).toEqual([`saved:${sPinnedB.path}`]);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(0);
    await expect(desktopPage.locator("#promptInput")).toHaveValue("");

    // Workspace boundary checks on B (desktop UI + authoritative phone API):
    // 1. Inactive-only Unsettled (sSavedUnsettledA, sDirtySavedUnsettledA, sOpenA1, sOpenA2, sPinnedUnsettledA)
    //    must be excluded from B's sidebar shelves, yet still present in full history picker.
    await expandSettled(desktopPage);
    await expect(savedRow(desktopPage, sSavedUnsettledA.path)).toHaveCount(0);
    await expect(savedRow(desktopPage, sDirtySavedUnsettledA.path)).toHaveCount(0);
    // 2. Pin-over-Settled in A (sPinOverSettledA, sDirtyPinnedA) stays visible in B's Settled shelf (not excluded, not pinned).
    await expect(rowInSection(desktopPage, "settled", sPinOverSettledA.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, sPinOverSettledA.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(rowInSection(desktopPage, "settled", sDirtyPinnedA.path)).toHaveCount(1);
    // 3. Unrelated Settled history stays untouched in Settled.
    await expect(rowInSection(desktopPage, "settled", sUnrelatedSettled.path)).toHaveCount(1);

    // Phone peer checks on B: captured outgoing drafts, switched to B's live tab, empty composer & 0 drafts on B.
    await expect.poll(async () => (await phonePage.locator("#promptInput").inputValue()), { timeout: 10_000 }).toBe("");
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator(`#tabBar [data-tab-id=${JSON.stringify(tabB1.id)}]`)).toHaveCount(1, { timeout: 10_000 });
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(0);
    await closePhoneTabsDrawer(phonePage);

    const phoneOrgB = await phoneApiJson("/api/session-organization");
    expect(sortedPinSessionIdsFromOrgSnapshot(phoneOrgB)).toEqual([sPinnedB.id]);
    expect(savedUnsettledSessionIdsFromOrgSnapshot(phoneOrgB)).toEqual([sOpenB1.id, sSavedUnsettledB.id].sort());
    const excludedIdsOnB = (phoneOrgB.excludedSavedIdentities || []).map((entry) => entry.sessionId);
    expect(excludedIdsOnB).toContain(sSavedUnsettledA.id);
    expect(excludedIdsOnB).toContain(sDirtySavedUnsettledA.id);
    expect(excludedIdsOnB).not.toContain(sPinOverSettledA.id);
    expect(excludedIdsOnB).not.toContain(sUnrelatedSettled.id);
    const phoneHistoryB = await phoneApiJson("/api/tabs/history");
    expect(phoneHistoryB.sessions.map((s) => s.id)).toContain(sSavedUnsettledA.id);
    expect(phoneHistoryB.sessions.map((s) => s.id)).toContain(sDirtySavedUnsettledA.id);
    const phoneWorkspacesOnB = await phoneApiJson("/api/workspaces");
    expect(phoneWorkspacesOnB.automaticDraft?.revisionId).toBeTruthy();
    const dirtyAutoRevisionId = phoneWorkspacesOnB.automaticDraft.revisionId;

    // ------------------------------------------------------------------
    // 5. Switch unchanged B -> Named "Workspace A":
    //    - Must NOT overwrite Dirty A's automatic draft.
    //    - Restores Named A's exact choices, group, and BOTH browsers' Named A drafts.
    // ------------------------------------------------------------------
    const startsBeforeNamedA = (await server.starts()).length;
    await openLoadWorkspacePickerViaPalette(desktopPage, desktopMonitor);
    await expect(desktopPage.locator("#workspaceLoadDialogList .workspace-automatic-draft-section")).toHaveCount(1);
    await desktopPage.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace Workspace A" }).click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeVisible();
    const loadNamedAMark = desktopMonitor.mark();
    await desktopPage.locator("#workspaceReplaceSwitchButton").click();
    const loadNamedARes = await desktopMonitor.waitForResponse(
      (res) => res.method === "POST" && /^\/api\/workspaces\/[^/]+\/load$/.test(res.pathname),
      { after: loadNamedAMark, timeoutMs: 15_000, description: "POST load Named Workspace A" },
    );
    expect(loadNamedARes.status).toBe(200);

    // Only the 2 open members of Named A launched (zero launches for saved-only Unsettled or pins).
    const tabA1Named = await waitForTabForSession(server.desktopOrigin, sOpenA1.id);
    const tabA2Named = await waitForTabForSession(server.desktopOrigin, sOpenA2.id);
    const startsAfterNamedA = await server.starts();
    expect(startsAfterNamedA.length - startsBeforeNamedA).toBe(2);
    expect(startsAfterNamedA.slice(-2).map((entry) => entry.sessionFile).sort()).toEqual([sOpenA1.path, sOpenA2.path].sort());

    // Automatic draft must still be Dirty A's untouched revision!
    expect((await phoneApiJson("/api/workspaces")).automaticDraft?.revisionId).toBe(dirtyAutoRevisionId);

    // Named A group, pins, saved Unsettled, and private drafts on desktop:
    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sSavedUnsettledA.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, sDirtySavedUnsettledA.path)).toHaveCount(0);
    await expect(rowInSection(desktopPage, "settled", sDirtyPinnedA.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, sDirtyPinnedA.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(rowInSection(desktopPage, "settled", sUnrelatedSettled.path)).toHaveCount(1);

    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const desktopNamedDraftId = await desktopPage.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    await expect(draftRow(desktopPage, desktopNamedDraftId)).toContainText(DESKTOP_NAMED_A_STANDALONE);
    expect(await pinnedKeys(desktopPage)).toEqual([
      `draft:${desktopNamedDraftId}`,
      `saved:${sPinOverSettledA.path}`,
      `saved:${sPinnedUnsettledA.path}`,
    ]);
    await selectDesktopLiveTab(desktopPage, tabA1Named.id);
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_NAMED_A_COMPOSER);

    // Phone checks on Named A: Named A private composer text + standalone draft restored!
    await expect.poll(async () => {
      const data = await phoneApiJson("/api/session-organization");
      return sortedPinSessionIdsFromOrgSnapshot(data);
    }, { timeout: 10_000 }).toEqual([sPinOverSettledA.id, sPinnedUnsettledA.id]);
    await selectPhoneLiveTab(phonePage, tabA1Named.id);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_NAMED_A_COMPOSER, { timeout: 10_000 });
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const phoneNamedDraftId = await phonePage.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    await phonePage.locator(`#tabBar [data-draft-id=${JSON.stringify(phoneNamedDraftId)}] > .terminal-tab-button`).click();
    await closePhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_NAMED_A_STANDALONE);
    await selectPhoneLiveTab(phonePage, tabA1Named.id);
    expect(tabA2Named.id).toBeTruthy();

    // ------------------------------------------------------------------
    // 6. Switch unchanged Named A -> Automatic draft (Dirty A):
    //    Restores dirty pins, dirty saved Unsettled, group, and BOTH browsers'
    //    dirty outgoing private drafts (captured on phone peer during A -> B!).
    // ------------------------------------------------------------------
    const startsBeforeAuto = (await server.starts()).length;
    await openLoadWorkspacePickerViaPalette(desktopPage, desktopMonitor);
    await desktopPage.locator("#workspaceLoadDialogList .workspace-automatic-draft-section .workspace-load-dialog-item-load").click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeVisible();
    const loadAutoMark = desktopMonitor.mark();
    await desktopPage.locator("#workspaceReplaceSwitchButton").click();
    const loadAutoRes = await desktopMonitor.waitForResponse(
      (res) => res.method === "POST" && res.pathname === "/api/workspaces/automatic_draft/load",
      { after: loadAutoMark, timeoutMs: 15_000, description: "POST /api/workspaces/automatic_draft/load" },
    );
    expect(loadAutoRes.status).toBe(200);
    const loadAutoReq = desktopMonitor.requestsSince(
      loadAutoMark,
      (req) => req.method === "POST" && req.pathname === "/api/workspaces/automatic_draft/load",
    ).at(-1);
    const loadAutoBody = loadAutoReq?.postDataText ? JSON.parse(loadAutoReq.postDataText) : null;
    const workspacesAfterAutoLoad = await phoneApiJson("/api/workspaces");
    expect(
      workspacesAfterAutoLoad.automaticDraft?.revisionId,
      `Leaving unchanged Named A to load automatic_draft must not overwrite automaticDraft (sent localDraftsDirty=${JSON.stringify(loadAutoBody?.localDraftsDirty)}, hasLocalDraftsHint=${JSON.stringify(loadAutoBody?.hasLocalDraftsHint)})`,
    ).toBe(dirtyAutoRevisionId);

    const tabA1Auto = await waitForTabForSession(server.desktopOrigin, sOpenA1.id);
    const tabA2Auto = await waitForTabForSession(server.desktopOrigin, sOpenA2.id);
    const startsAfterAuto = await server.starts();
    expect(startsAfterAuto.length - startsBeforeAuto).toBe(2);
    expect(startsAfterAuto.slice(-2).map((entry) => entry.sessionFile).sort()).toEqual([sOpenA1.path, sOpenA2.path].sort());

    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sSavedUnsettledA.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sDirtySavedUnsettledA.path)).toHaveCount(1);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const desktopAutoDraftId = await desktopPage.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    expect(await pinnedKeys(desktopPage)).toEqual([
      `draft:${desktopAutoDraftId}`,
      `saved:${sDirtyPinnedA.path}`,
      `saved:${sPinOverSettledA.path}`,
      `saved:${sPinnedUnsettledA.path}`,
    ]);
    await selectDesktopLiveTab(desktopPage, tabA1Auto.id);
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_DIRTY_A_COMPOSER);

    // Phone peer checks on Automatic draft: PHONE_DIRTY_A_COMPOSER restored!
    await selectPhoneLiveTab(phonePage, tabA1Auto.id);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_DIRTY_A_COMPOSER, { timeout: 10_000 });
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await closePhoneTabsDrawer(phonePage);
    expect(sortedPinSessionIdsFromOrgSnapshot(await phoneApiJson("/api/session-organization"))).toEqual([
      sDirtyPinnedA.id,
      sPinOverSettledA.id,
      sPinnedUnsettledA.id,
    ]);
    expect(tabA2Auto.id).toBeTruthy();

    // ------------------------------------------------------------------
    // 7. Fresh page reload (desktop + phone) AND fresh empty-storage browser.
    // ------------------------------------------------------------------
    const startsBeforeReload = (await server.starts()).length;
    await reloadDesktopPage(desktopPage, desktopMonitor, { expectedSettledCount: 5 });
    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sSavedUnsettledA.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sDirtySavedUnsettledA.path)).toHaveCount(1);
    await selectDesktopLiveTab(desktopPage, tabA1Auto.id);
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_DIRTY_A_COMPOSER);
    expect(await pinnedKeys(desktopPage)).toEqual([
      `draft:${desktopAutoDraftId}`,
      `saved:${sDirtyPinnedA.path}`,
      `saved:${sPinOverSettledA.path}`,
      `saved:${sPinnedUnsettledA.path}`,
    ]);

    await reloadPhonePage(phonePage, phoneMonitor);
    await selectPhoneLiveTab(phonePage, tabA1Auto.id);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_DIRTY_A_COMPOSER);
    expect((await server.starts()).length).toBe(startsBeforeReload);

    // Fresh browser context with completely empty storage sees shared choices + group, ZERO private drafts.
    // Deterministically hold the real history and organization requests so initial group layout renders first,
    // then release each real response in turn to prove final convergence once both catalogs are ready.
    freshContext = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    expect((await freshContext.storageState()).origins).toEqual([]);
    const freshPage = await freshContext.newPage();
    const freshMonitor = installTrafficMonitor(freshPage);
    const freshWireStart = freshMonitor.mark();
    await seedFocusedDesktopLayout(freshPage);

    let releaseFreshHistory = () => {};
    let releaseFreshOrg = () => {};
    const freshHistoryGate = new Promise((resolve) => { releaseFreshHistory = resolve; });
    const freshOrgGate = new Promise((resolve) => { releaseFreshOrg = resolve; });
    let resolveFreshHistorySeen;
    const freshHistorySeen = new Promise((resolve) => { resolveFreshHistorySeen = resolve; });
    let resolveFreshOrgSeen;
    const freshOrgSeen = new Promise((resolve) => { resolveFreshOrgSeen = resolve; });
    let heldFreshHistory = false;
    let heldFreshOrg = false;

    const holdFreshHistoryRoute = async (route) => {
      if (route.request().method() === "GET" && new URL(route.request().url()).pathname === "/api/tabs/history" && !heldFreshHistory) {
        heldFreshHistory = true;
        resolveFreshHistorySeen();
        await freshHistoryGate;
      }
      await route.continue();
    };
    const holdFreshOrgRoute = async (route) => {
      if (route.request().method() === "GET" && new URL(route.request().url()).pathname === "/api/session-organization" && !heldFreshOrg) {
        heldFreshOrg = true;
        resolveFreshOrgSeen();
        await freshOrgGate;
      }
      await route.continue();
    };

    try {
      await freshPage.route("**/api/tabs/history", holdFreshHistoryRoute);
      await freshPage.route("**/api/session-organization*", holdFreshOrgRoute);

      const freshLoadMark = freshMonitor.mark();
      await freshPage.goto(`${server.desktopOrigin}/`, { waitUntil: "domcontentloaded" });
      await freshMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
        { after: freshLoadMark, timeoutMs: 15_000, description: "fresh desktop GET /api/tabs" },
      );
      await expect(freshPage.locator("#tabBar .session-shelves")).toBeVisible({ timeout: 15_000 });
      await expect(freshPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);
      await Promise.all([freshHistorySeen, freshOrgSeen]);

      // Before real history and organization responses arrive, the initial group is already rendered
      // while saved pins are still empty and Settled reports loading.
      await expect(shelfCount(freshPage, "settled")).toHaveText("…");
      expect(await pinnedKeys(freshPage)).toEqual([]);

      // Release real history first while keeping organization held: all 10 non-live saved rows
      // render in Settled by default and saved pins remain empty until organization resolves.
      const historyReleaseMark = freshMonitor.mark();
      releaseFreshHistory();
      await freshMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/tabs/history" && res.status === 200,
        { after: historyReleaseMark, timeoutMs: 15_000, description: "fresh desktop GET /api/tabs/history" },
      );
      await expect(shelfCount(freshPage, "settled")).toHaveText(expectedSettledBadge(10), { timeout: 15_000 });
      expect(await pinnedKeys(freshPage)).toEqual([]);
      await expect(rowInSection(freshPage, "top", sSavedUnsettledA.path)).toHaveCount(0);
      await expect(rowInSection(freshPage, "top", sDirtySavedUnsettledA.path)).toHaveCount(0);

      // Release real organization response: shared pins, top rows, and workspace exclusions converge.
      const orgReleaseMark = freshMonitor.mark();
      releaseFreshOrg();
      await freshMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
        { after: orgReleaseMark, timeoutMs: 15_000, description: "fresh desktop GET /api/session-organization" },
      );
      await freshPage.unroute("**/api/tabs/history", holdFreshHistoryRoute);
      await freshPage.unroute("**/api/session-organization*", holdFreshOrgRoute);

      await expect(shelfCount(freshPage, "settled")).toHaveText(expectedSettledBadge(5), { timeout: 15_000 });
      await expect(freshPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);
      await expect(rowInSection(freshPage, "top", sSavedUnsettledA.path)).toHaveCount(1);
      await expect(rowInSection(freshPage, "top", sDirtySavedUnsettledA.path)).toHaveCount(1);
      expect(await pinnedKeys(freshPage)).toEqual([
        `saved:${sDirtyPinnedA.path}`,
        `saved:${sPinOverSettledA.path}`,
        `saved:${sPinnedUnsettledA.path}`,
      ]);
      await expect(freshPage.locator("#tabBar [data-draft-id]")).toHaveCount(0);
      await expect(freshPage.locator("#promptInput")).toHaveValue("");
      expect((await server.starts()).length).toBe(startsBeforeReload);
      assertNoPrivateTextOnWire(freshMonitor, freshWireStart, { label: "fresh desktop", privateMarkers });
    } finally {
      releaseFreshHistory();
      releaseFreshOrg();
    }
    await freshContext.close();
    freshContext = null;

    // ------------------------------------------------------------------
    // 8. Real SIGINT server restart: preserves active Dirty A saved choices,
    //    named workspaces, and automatic draft; zero auto-launches on restart;
    //    then loading Named A after restart restores Named A cleanly.
    // ------------------------------------------------------------------
    const startsBeforeRestart = (await server.starts()).length;
    await server.restart({ signal: "SIGINT", includeCwd: false });
    expect((await server.starts()).length).toBe(startsBeforeRestart);

    await reloadDesktopPage(desktopPage, desktopMonitor, { expectedSettledCount: 5 });
    await expect(rowInSection(desktopPage, "top", sSavedUnsettledA.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sDirtySavedUnsettledA.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sOpenA1.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sOpenA2.path)).toHaveCount(1);
    expect(await pinnedKeys(desktopPage)).toEqual([
      `draft:${desktopAutoDraftId}`,
      `saved:${sDirtyPinnedA.path}`,
      `saved:${sPinOverSettledA.path}`,
      `saved:${sPinnedUnsettledA.path}`,
    ]);
    // Verify Unpin over Settled reveals underlying Settled placement after restart!
    await expandSettled(desktopPage);
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sDirtyPinnedA.path), "Unpin"));
    await expect(rowInSection(desktopPage, "settled", sDirtyPinnedA.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, sDirtyPinnedA.path)).not.toHaveClass(/terminal-tab-pinned/);

    // Re-authenticate phone? Wait: remote-auth PIN rotates per server boot!
    // Re-unlock phone on the restarted boot so phone verifies post-restart persistence too.
    const pinAfterRestart = await server.fetchRemotePin();
    await phonePage.goto(`${server.remoteOrigin}/remote-auth?return=%2F`, { waitUntil: "domcontentloaded" });
    await phonePage.locator("#pin").fill(pinAfterRestart);
    await Promise.all([
      phonePage.waitForURL(`${server.remoteOrigin}/`, { timeout: 15_000 }),
      phonePage.locator("#submit").click(),
    ]);
    await expect(phonePage.locator("#promptInput")).toBeVisible({ timeout: 15_000 });
    const postRestartWorkspaces = await phoneApiJson("/api/workspaces");
    expect(postRestartWorkspaces.workspaces.map((w) => w.name).sort()).toEqual(["Workspace A", "Workspace B"]);
    expect(postRestartWorkspaces.automaticDraft?.revisionId).toBe(dirtyAutoRevisionId);

    // Load Named A after restart via UI -> only 2 launches for its open tabs, Named A choices + drafts intact!
    const startsBeforePostRestartNamedA = (await server.starts()).length;
    await openLoadWorkspacePickerViaPalette(desktopPage, desktopMonitor);
    await desktopPage.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace Workspace A" }).click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeVisible();
    const postRestartLoadMark = desktopMonitor.mark();
    await desktopPage.locator("#workspaceReplaceSwitchButton").click();
    const postRestartLoadRes = await desktopMonitor.waitForResponse(
      (res) => res.method === "POST" && /^\/api\/workspaces\/[^/]+\/load$/.test(res.pathname),
      { after: postRestartLoadMark, timeoutMs: 15_000, description: "POST post-restart load Workspace A" },
    );
    expect(postRestartLoadRes.status).toBe(200);

    const tabA1PostRestart = await waitForTabForSession(server.desktopOrigin, sOpenA1.id);
    const startsAfterPostRestartNamedA = await server.starts();
    expect(startsAfterPostRestartNamedA.length - startsBeforePostRestartNamedA).toBe(2);
    await expect(desktopPage.locator("#tabBar .terminal-tab-custom-group")).toHaveCount(1);
    await selectDesktopLiveTab(desktopPage, tabA1PostRestart.id);
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_NAMED_A_COMPOSER);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const postRestartDraftId = await desktopPage.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    await rowControl(draftRow(desktopPage, postRestartDraftId)).click();
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_NAMED_A_STANDALONE);
    expect(sortedPinSessionIdsFromOrgSnapshot(await phoneApiJson("/api/session-organization"))).toEqual([
      sPinOverSettledA.id,
      sPinnedUnsettledA.id,
    ]);

    // Verify ZERO private text or draft identifiers appeared on any organization or workspace request.
    assertNoPrivateTextOnWire(desktopMonitor, wireStartDesktop, { label: "desktop", privateMarkers });
    assertNoPrivateTextOnWire(phoneMonitor, wireStartPhone, { label: "phone", privateMarkers });

    const elapsedMs = roundMs(performance.now() - tStart);
    await testInfo.attach("workspace-flow-summary.json", {
      body: JSON.stringify({
        elapsedMs,
        totalPiLaunches: (await server.starts()).length,
        loopbackLimitation: LOOPBACK_REMOTE_LIMITATION,
      }, null, 2),
      contentType: "application/json",
    });
    console.log(`[sidebar-workspaces:main-flow] elapsedMs=${elapsedMs} totalPiLaunches=${(await server.starts()).length}`);
  } finally {
    if (freshContext) await freshContext.close().catch(() => {});
    if (clients) await clients.close();
    await server.close();
  }
});

test("zero-tab dashboard saves and restores draft-only and saved-unsettled workspaces with cancel, automatic draft notice, and zero Pi launches", async ({ browser }, testInfo) => {
  test.setTimeout(75_000);
  const tStart = performance.now();
  const server = await createDisposableWorkspaceServer({ sessionCount: 8, primingDelayMs: 60 });
  let desktopContext = null;

  try {
    await server.start({ includeCwd: false });
    expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);
    const startsBaseline = (await server.starts()).length;

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(8);
    const [sAlphaUnsettled, sAlphaPin, sDirtyUnsettled, sDirtyPin, sBetaUnsettled] = catalog.sessions;

    desktopContext = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const page = await desktopContext.newPage();
    const monitor = installTrafficMonitor(page);
    await seedFocusedDesktopLayout(page);
    await gotoDesktopAndWaitReady(page, monitor, server.desktopOrigin, { expectedSettledCount: 8 });
    await expandSettled(page);

    const ZERO_ALPHA_DRAFT = "PRIVATE_ZERO_TAB_ALPHA_DRAFT_301";
    const ZERO_DIRTY_DRAFT = "PRIVATE_ZERO_TAB_DIRTY_DRAFT_302";
    const privateMarkers = [ZERO_ALPHA_DRAFT, ZERO_DIRTY_DRAFT];
    const wireMark = monitor.mark();

    // 1. Build a zero-tab workspace ("Zero Beta") with one saved Unsettled row and save it.
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sBetaUnsettled.path), "Unsettle"));
    await expect(page.locator("#workspaceSaveButton")).toBeEnabled();
    await saveNamedWorkspaceViaUi(page, monitor, "Zero Beta");

    // Reset to Settled so "Zero Alpha" starts cleanly.
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sBetaUnsettled.path), "Settle"));

    // 2. Build "Zero Alpha" with saved Unsettled + pin over Settled + pinned local standalone draft (still 0 live tabs!).
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sAlphaUnsettled.path), "Unsettle"));
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sAlphaPin.path), "Pin"));
    await page.locator("#promptInput").fill(ZERO_ALPHA_DRAFT);
    await page.locator("#newTabButton").click();
    await page.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await expect(page.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const alphaDraftId = await page.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    await chooseMenuAction(page, draftRow(page, alphaDraftId), "Pin");
    await expect(draftRow(page, alphaDraftId)).toHaveClass(/terminal-tab-pinned/);

    await saveNamedWorkspaceViaUi(page, monitor, "Zero Alpha");
    await expect(page.locator("#undoToastMessage")).toContainText("Visible in this client version only.");

    // Dirty Zero Alpha: add another saved Unsettled row, pin another row, and edit local draft text.
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sDirtyUnsettled.path), "Unsettle"));
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sDirtyPin.path), "Pin"));
    await rowControl(draftRow(page, alphaDraftId)).click();
    await page.locator("#promptInput").fill(ZERO_DIRTY_DRAFT);

    // 3. Open the zero-tab Workspace Dashboard and verify saved workspaces render there.
    await page.locator("#workspaceDashboardToggleButton").click();
    await expect(page.locator("#workspaceDashboard")).toBeVisible();
    const dashboardSaved = page.locator("#workspaceDashboard .workspace-saved-workspaces");
    await expect(dashboardSaved).toBeVisible();
    await expect(dashboardSaved.getByRole("button", { name: "Load workspace Zero Beta" })).toBeVisible();
    await expect(dashboardSaved.getByRole("button", { name: "Load workspace Zero Alpha" })).toBeVisible();
    await expect(dashboardSaved.locator(".workspace-automatic-draft-section")).toHaveCount(0);

    // 4. Cancel switching from zero-tab dashboard: dialog shows automatic notice, hides current tabs section,
    //    and Cancel leaves dirty state intact with no automatic draft.
    await dashboardSaved.getByRole("button", { name: "Load workspace Zero Beta" }).click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
    await expect(page.locator("#workspaceReplaceAutoSaveNotice")).toBeVisible();
    await expect(page.locator("#workspaceReplaceAutoSaveNotice")).toContainText("Automatic draft");
    await expect(page.locator("#workspaceReplaceCurrentTabsSection")).toBeHidden();
    await page.locator("#workspaceReplaceCancelButton").click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeHidden();
    expect((await apiJson(server.desktopOrigin, "/api/workspaces")).automaticDraft).toBeNull();
    await expect(rowInSection(page, "top", sDirtyUnsettled.path)).toHaveCount(1);

    // 5. Confirm switch from zero-tab dashboard to "Zero Beta".
    const loadBetaMark = monitor.mark();
    await dashboardSaved.getByRole("button", { name: "Load workspace Zero Beta" }).click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
    await page.locator("#workspaceReplaceSwitchButton").click();
    const loadBetaRes = await monitor.waitForResponse(
      (res) => res.method === "POST" && /^\/api\/workspaces\/[^/]+\/load$/.test(res.pathname),
      { after: loadBetaMark, timeoutMs: 15_000, description: "POST load Zero Beta" },
    );
    expect(loadBetaRes.status).toBe(200);
    await expect(page.locator("#undoToastMessage")).toContainText("Previous workspace saved to Automatic draft in Load workspace.");

    await expect(rowInSection(page, "top", sBetaUnsettled.path)).toHaveCount(1);
    await expect(savedRow(page, sAlphaUnsettled.path)).toHaveCount(0);
    await expect(savedRow(page, sDirtyUnsettled.path)).toHaveCount(0);
    await expect(page.locator("#tabBar [data-draft-id]")).toHaveCount(0);

    // Zero-tab dashboard must now render the Automatic draft block live without reload!
    await expect(
      dashboardSaved.locator(".workspace-automatic-draft-section"),
      "Zero-tab dashboard should update to display the newly created Automatic draft section",
    ).toHaveCount(1, { timeout: 5_000 });

    // 6. Load Automatic draft directly from the zero-tab dashboard and verify dirty zero-tab state + draft restore.
    const loadAutoMark = monitor.mark();
    await dashboardSaved.locator(".workspace-automatic-draft-section .workspace-saved-workspace-load").click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
    await page.locator("#workspaceReplaceSwitchButton").click();
    const loadAutoRes = await monitor.waitForResponse(
      (res) => res.method === "POST" && res.pathname === "/api/workspaces/automatic_draft/load",
      { after: loadAutoMark, timeoutMs: 15_000, description: "POST load automatic_draft from zero-tab dashboard" },
    );
    expect(loadAutoRes.status).toBe(200);

    await expect(rowInSection(page, "top", sAlphaUnsettled.path)).toHaveCount(1);
    await expect(rowInSection(page, "top", sDirtyUnsettled.path)).toHaveCount(1);
    await expect(page.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const restoredDraftId = await page.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    expect(await pinnedKeys(page)).toEqual([
      `draft:${restoredDraftId}`,
      `saved:${sDirtyPin.path}`,
      `saved:${sAlphaPin.path}`,
    ]);

    // Close dashboard back to conversation view and confirm dirty local draft text survived with zero duplicate blanks.
    await page.locator("#workspaceDashboardToggleButton").click();
    await rowControl(draftRow(page, restoredDraftId)).click();
    await expect(page.locator("#promptInput")).toHaveValue(ZERO_DIRTY_DRAFT);

    // Entire zero-tab workflow must have launched ZERO Pi processes.
    expect((await server.starts()).length).toBe(startsBaseline);
    expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);
    assertNoPrivateTextOnWire(monitor, wireMark, { label: "zero-tab desktop", privateMarkers });

    const elapsedMs = roundMs(performance.now() - tStart);
    await testInfo.attach("zero-tab-dashboard-summary.json", {
      body: JSON.stringify({ elapsedMs, totalPiLaunches: (await server.starts()).length }, null, 2),
      contentType: "application/json",
    });
    console.log(`[sidebar-workspaces:zero-tab] elapsedMs=${elapsedMs} totalPiLaunches=${(await server.starts()).length}`);
  } finally {
    if (desktopContext) await desktopContext.close().catch(() => {});
    await server.close();
  }
});

test("missed switch event recovers on authorized phone without duplicate drafts, and stale events, delayed A->B->A edits, and stale Undo are rejected", async ({ browser }, testInfo) => {
  test.setTimeout(95_000);
  const tStart = performance.now();
  const server = await createDisposableWorkspaceServer({ sessionCount: 8, primingDelayMs: 60 });
  let clients = null;

  try {
    await server.start({ includeCwd: true });
    await server.verifyLocalhostReachable();
    await server.closeAllTabs();

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    const [sOpenA, sPinA, sSavedB, sPinB, sStaleTarget] = catalog.sessions;

    clients = await openDesktopAndPhoneClients(browser, server, {
      expectedSavedCount: 8,
      expectLiveStream: false,
    });
    const { desktopPage, phonePage, phoneContext, desktopMonitor, phoneMonitor, phoneApiJson } = clients;
    const wireStartDesktop = desktopMonitor.mark();
    const wireStartPhone = phoneMonitor.mark();

    const PHONE_A1_NAMED_TEXT = "PRIVATE_PHONE_A1_NAMED_401";
    const PHONE_A1_OFFLINE_EDIT = "PRIVATE_PHONE_A1_OFFLINE_EDIT_402";
    const PHONE_A1_STANDALONE = "PRIVATE_PHONE_A1_STANDALONE_403";
    const DESKTOP_A2_COMPOSER = "PRIVATE_DESKTOP_A2_COMPOSER_404";
    const privateMarkers = [
      PHONE_A1_NAMED_TEXT,
      PHONE_A1_OFFLINE_EDIT,
      PHONE_A1_STANDALONE,
      DESKTOP_A2_COMPOSER,
    ];

    await expandSettled(desktopPage);

    // 1. Save zero-tab Workspace B first.
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sSavedB.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinB.path), "Pin"));
    await saveNamedWorkspaceViaUi(desktopPage, desktopMonitor, "Zero B");
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinB.path), "Unpin"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sSavedB.path), "Settle"));

    // 2. Build Workspace A (activation A1): open sOpenA + pin sPinA.
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sOpenA.path), "Unsettle"));
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sPinA.path), "Pin"));
    await openSavedRowViaDesktopUi(desktopPage, desktopMonitor, sOpenA.path);
    const tabA1 = await waitForTabForSession(server.desktopOrigin, sOpenA.id);
    await expect(liveRow(desktopPage, tabA1.id)).toBeVisible();

    // Sync phone onto A1, create phone standalone draft + composer text on sOpenA.
    await reloadPhonePage(phonePage, phoneMonitor);
    await createPhoneStandaloneDraft(phonePage, PHONE_A1_STANDALONE);
    await selectPhoneLiveTab(phonePage, tabA1.id);
    await phonePage.locator("#promptInput").fill(PHONE_A1_NAMED_TEXT);
    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200 && res.search.includes(`tab=${encodeURIComponent(tabA1.id)}`),
      { timeoutMs: 10_000, description: "phone SSE for tabA1" },
    );

    // Save Named A while both devices are online.
    await saveNamedWorkspaceViaUi(desktopPage, desktopMonitor, "Named A");
    const tabsA1 = await apiJson(server.desktopOrigin, "/api/tabs");
    const orgA1 = tabsA1.organization;
    expect(orgA1?.workspaceId).toBeTruthy();
    expect(orgA1?.activationGeneration).toBeGreaterThan(0);

    // 3. Phone goes offline so it genuinely misses BOTH webui_tab_closing and webui_workspace_loaded
    //    when desktop switches A1 -> Zero B! Phone also edits its local composer before reconnect.
    await phonePage.locator("#promptInput").fill(PHONE_A1_OFFLINE_EDIT);
    await phoneContext.setOffline(true);

    // Also hold an in-flight desktop PUT from A1 via Playwright route so it lands AFTER A1 -> Zero B!
    let releaseDelayedA1Put;
    const delayedA1PutHeld = new Promise((resolve) => { releaseDelayedA1Put = resolve; });
    let resolveCapturedA1Put;
    const capturedA1Put = new Promise((resolve) => { resolveCapturedA1Put = resolve; });
    let resolveA1PutDone;
    const a1PutDone = new Promise((resolve) => { resolveA1PutDone = resolve; });
    let interceptedA1Put = false;
    const holdA1PutRoute = async (route) => {
      if (route.request().method() === "PUT" && !interceptedA1Put) {
        interceptedA1Put = true;
        resolveCapturedA1Put(route.request().postDataJSON());
        await delayedA1PutHeld;
        await route.continue();
        resolveA1PutDone();
        return;
      }
      await route.continue();
    };
    await desktopPage.route("**/api/session-organization", holdA1PutRoute);

    // Trigger a real user Pin edit on sStaleTarget in A1; hold its PUT in flight.
    await chooseMenuAction(desktopPage, savedRow(desktopPage, sStaleTarget.path), "Pin");
    const heldA1Body = await capturedA1Put;
    expect(heldA1Body.workspaceId).toBe(orgA1.workspaceId);
    expect(heldA1Body.activationGeneration).toBe(orgA1.activationGeneration);

    // Switch A1 -> Zero B via server (simulating peer/other tab switching while desktop's A1 PUT is in flight).
    const workspacesBeforeB = await apiJson(server.desktopOrigin, "/api/workspaces");
    const zeroB = workspacesBeforeB.workspaces.find((w) => w.name === "Zero B");
    const namedA = workspacesBeforeB.workspaces.find((w) => w.name === "Named A");
    expect(zeroB?.id).toBeTruthy();
    expect(namedA?.id).toBeTruthy();

    const switchToB = await apiJson(server.desktopOrigin, `/api/workspaces/${encodeURIComponent(zeroB.id)}/load`, {
      body: {
        boot: orgA1.boot,
        catalogId: orgA1.catalogId,
        workspaceId: orgA1.workspaceId,
        activationGeneration: orgA1.activationGeneration,
        replaceOpenTabs: true,
        autoSaveCurrent: true,
        confirmedTabs: tabsA1.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
        targetRevisionId: zeroB.revisionId,
        hasLocalDraftsHint: true,
        localDraftsDirty: true,
      },
    });
    const orgB = switchToB.organization;
    expect(orgB.activationGeneration).toBeGreaterThan(orgA1.activationGeneration);
    expect(orgB.sourceNamedWorkspaceId).toBe(zeroB.id);
    expect(switchToB.tabs).toEqual([]);
    expect(switchToB.savedAutomaticDraft).toBe(true);

    // Now release desktop's delayed A1 PUT while Zero B is active -> MUST return 409 and leave Zero B untouched!
    const beforeReleaseMark = desktopMonitor.mark();
    releaseDelayedA1Put();
    await a1PutDone;
    await desktopPage.unroute("**/api/session-organization", holdA1PutRoute);
    const delayedPutResponse = await desktopMonitor.waitForResponse(
      (res) => res.method === "PUT" && res.pathname === "/api/session-organization",
      { after: beforeReleaseMark, timeoutMs: 10_000, description: "delayed A1 PUT response while B active" },
    );
    expect(delayedPutResponse.status).toBe(409);

    // Desktop reconciles onto Zero B cleanly: sPinB pinned, sStaleTarget NOT pinned, 0 live tabs.
    await expect.poll(() => pinnedKeys(desktopPage), { timeout: 10_000 }).toEqual([`saved:${sPinB.path}`]);
    await expect(rowInSection(desktopPage, "top", sSavedB.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, sStaleTarget.path)).not.toHaveClass(/terminal-tab-pinned/);

    // 4. Bring authorized phone back online after missing the switch event to zero-tab B!
    const phoneReconnectMark = phoneMonitor.mark();
    await phoneContext.setOffline(false);
    // Trigger foreground recovery on phone (simulating user returning to the browser tab).
    await phonePage.evaluate(() => {
      window.dispatchEvent(new Event("online"));
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
      { after: phoneReconnectMark, timeoutMs: 15_000, description: "phone recovery GET /api/tabs on Zero B" },
    );

    // Phone must converge to zero-tab Zero B with NO leaked A1 composer text and NO duplicate blank drafts!
    await expect(phonePage.locator("#promptInput")).toHaveValue("", { timeout: 10_000 });
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#tabBar [data-tab-id]")).toHaveCount(0);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(0);
    await closePhoneTabsDrawer(phonePage);
    expect(sortedPinSessionIdsFromOrgSnapshot(await phoneApiJson("/api/session-organization"))).toEqual([sPinB.id]);

    // 5. Switch Zero B -> Automatic draft (returns to A's workspaceId with a NEW activation generation A2!).
    await openLoadWorkspacePickerViaPalette(desktopPage, desktopMonitor);
    await desktopPage.locator("#workspaceLoadDialogList .workspace-automatic-draft-section .workspace-load-dialog-item-load").click();
    await expect(desktopPage.locator("#workspaceReplaceDialog")).toBeVisible();
    const loadA2Mark = desktopMonitor.mark();
    await desktopPage.locator("#workspaceReplaceSwitchButton").click();
    const loadA2Res = await desktopMonitor.waitForResponse(
      (res) => res.method === "POST" && res.pathname === "/api/workspaces/automatic_draft/load",
      { after: loadA2Mark, timeoutMs: 15_000, description: "POST return A -> B -> A (automatic draft)" },
    );
    expect(loadA2Res.status).toBe(200);

    const tabA2 = await waitForTabForSession(server.desktopOrigin, sOpenA.id);
    const tabsA2 = await apiJson(server.desktopOrigin, "/api/tabs");
    const orgA2 = tabsA2.organization;
    expect(orgA2.workspaceId).toBe(orgA1.workspaceId);
    expect(orgA2.activationGeneration).toBeGreaterThan(orgA1.activationGeneration);

    // Verify phone recovers the offline outgoing draft captured during the missed switch!
    await reloadPhonePage(phonePage, phoneMonitor);
    await selectPhoneLiveTab(phonePage, tabA2.id);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_A1_OFFLINE_EDIT, { timeout: 10_000 });
    await openPhoneTabsDrawer(phonePage);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await closePhoneTabsDrawer(phonePage);

    // 6. Delayed edit from FIRST A (orgA1) arriving AFTER A -> B -> A (now orgA2):
    //    Same boot, same catalogId, same workspaceId, STALE activationGeneration -> MUST return 409 STALE_ACTIVATION!
    const orgBeforeStaleA1Put = await apiJson(server.desktopOrigin, "/api/session-organization");
    const staleA1Put = await apiRaw(server.desktopOrigin, "/api/session-organization", {
      method: "PUT",
      body: {
        boot: orgA1.boot,
        catalogId: orgA1.catalogId,
        workspaceId: orgA1.workspaceId,
        activationGeneration: orgA1.activationGeneration,
        actions: [{
          action: "pin",
          target: { kind: "saved", path: sStaleTarget.path, sessionId: sStaleTarget.id },
          expectedRevision: 0,
        }],
      },
    });
    expect(staleA1Put.status).toBe(409);
    expect(staleA1Put.payload?.code).toBe("STALE_ACTIVATION");
    const orgAfterStaleA1Put = await apiJson(server.desktopOrigin, "/api/session-organization");
    expect(orgAfterStaleA1Put.revision).toBe(orgBeforeStaleA1Put.revision);
    expect(sortedPinSessionIdsFromOrgSnapshot(orgAfterStaleA1Put)).toEqual([sPinA.id]);

    // 7. Deliver stale A1 SSE events (webui_workspace_saved + webui_session_organization_changed +
    //    webui_workspace_loaded carrying orgA1's stale activationGeneration and empty workspaces/null automaticDraft)
    //    while desktop is active on A2 with unsent text. Desktop must ignore them and stay editable!
    await selectDesktopLiveTab(desktopPage, tabA2.id);
    await desktopPage.locator("#promptInput").fill(DESKTOP_A2_COMPOSER);

    const staleSseBody = [
      `data: ${JSON.stringify({
        type: "webui_workspace_saved",
        boot: orgA1.boot,
        workspaceId: orgA1.workspaceId,
        revisionId: "stale-rev-from-a1",
        organization: { ...orgA1, revision: 1 },
        workspaces: [],
        automaticDraft: null,
      })}`,
      `data: ${JSON.stringify({
        type: "webui_session_organization_changed",
        boot: orgA1.boot,
        catalogId: orgA1.catalogId,
        workspaceId: orgA1.workspaceId,
        activationGeneration: orgA1.activationGeneration,
        revision: 1,
      })}`,
      `data: ${JSON.stringify({
        type: "webui_workspace_loaded",
        boot: orgA1.boot,
        organization: { ...orgA1, revision: 1 },
        workspaces: [],
        automaticDraft: null,
        closedIds: [tabA2.id],
        tabs: [],
      })}`,
      "",
    ].join("\n\n");

    let staleSseDelivered = false;
    const staleSseRoute = async (route) => {
      if (!staleSseDelivered) {
        staleSseDelivered = true;
        await route.fulfill({
          status: 200,
          contentType: "text/event-stream; charset=utf-8",
          body: staleSseBody,
        });
        return;
      }
      await route.continue();
    };
    await desktopPage.route("**/api/events*", staleSseRoute);
    // Trigger an SSE reconnect on desktop by temporarily toggling offline/online or clicking the active tab.
    await desktopPage.evaluate(() => {
      window.dispatchEvent(new Event("online"));
    });
    // Force a fresh SSE connection to receive the one-shot stale stream by switching to a blank draft and back to tabA2.
    await desktopPage.locator("#newTabButton").click();
    await desktopPage.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await selectDesktopLiveTab(desktopPage, tabA2.id);
    await expect.poll(() => staleSseDelivered, { timeout: 10_000 }).toBe(true);
    await desktopPage.unroute("**/api/events*", staleSseRoute);

    // Verify A2 remained completely intact after stale A1 SSE frames:
    await expect(liveRow(desktopPage, tabA2.id)).toBeVisible();
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_A2_COMPOSER);
    expect(await pinnedKeys(desktopPage)).toEqual([`saved:${sPinA.path}`]);

    // A2 must still be editable after rejecting stale A1 events and edits!
    await expandSettled(desktopPage);
    await waitForOrganizationPutAck(desktopMonitor, () => chooseMenuAction(desktopPage, savedRow(desktopPage, sStaleTarget.path), "Pin"));
    expect(await pinnedKeys(desktopPage)).toEqual([`saved:${sStaleTarget.path}`, `saved:${sPinA.path}`]);
    await expect.poll(
      async () => sortedPinSessionIdsFromOrgSnapshot(await phoneApiJson("/api/session-organization")),
      { timeout: 10_000 },
    ).toEqual([sStaleTarget.id, sPinA.id]);

    // 8. Stale Undo ticket from A2 must be rejected with 409 after switching to Zero B (zero Pi launches).
    const closeForUndo = await apiJson(server.desktopOrigin, "/api/tabs/close", {
      body: { ids: [tabA2.id], allowEmpty: true },
    });
    expect(closeForUndo.closedIds).toContain(tabA2.id);
    const tabsBeforeFinalB = await apiJson(server.desktopOrigin, "/api/tabs");
    const orgA2BeforeB = tabsBeforeFinalB.organization;
    await apiJson(server.desktopOrigin, `/api/workspaces/${encodeURIComponent(zeroB.id)}/load`, {
      body: {
        boot: orgA2BeforeB.boot,
        catalogId: orgA2BeforeB.catalogId,
        workspaceId: orgA2BeforeB.workspaceId,
        activationGeneration: orgA2BeforeB.activationGeneration,
        replaceOpenTabs: true,
        autoSaveCurrent: true,
        confirmedTabs: [],
        targetRevisionId: zeroB.revisionId,
      },
    });
    const startsBeforeStaleUndo = (await server.starts()).length;
    const staleUndo = await apiRaw(server.desktopOrigin, "/api/tabs/reopen", {
      body: { id: tabA2.id },
    });
    expect(staleUndo.status).toBe(409);
    expect((await server.starts()).length).toBe(startsBeforeStaleUndo);

    assertNoPrivateTextOnWire(desktopMonitor, wireStartDesktop, { label: "desktop", privateMarkers });
    assertNoPrivateTextOnWire(phoneMonitor, wireStartPhone, { label: "phone", privateMarkers });

    const elapsedMs = roundMs(performance.now() - tStart);
    await testInfo.attach("missed-stale-recovery-summary.json", {
      body: JSON.stringify({ elapsedMs, staleUndoStatus: staleUndo.status }, null, 2),
      contentType: "application/json",
    });
    console.log(`[sidebar-workspaces:missed-stale] elapsedMs=${elapsedMs} staleUndoStatus=${staleUndo.status}`);
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});

test("viewing an unchanged standalone draft in a loaded named workspace must not mark localDraftsDirty or overwrite automatic_draft on switch", async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const tStart = performance.now();
  const server = await createDisposableWorkspaceServer({ sessionCount: 6, primingDelayMs: 60 });
  let desktopContext = null;

  try {
    await server.start({ includeCwd: true });
    await server.closeAllTabs();
    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    const [sOpenA, sDirtyPinA, sSavedB] = catalog.sessions;

    desktopContext = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    const page = await desktopContext.newPage();
    const monitor = installTrafficMonitor(page);
    await seedFocusedDesktopLayout(page);
    await gotoDesktopAndWaitReady(page, monitor, server.desktopOrigin, { expectedSettledCount: 6 });
    await expandSettled(page);

    // Save zero-tab Workspace B, then build Named A with one live tab + one standalone draft.
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sSavedB.path), "Unsettle"));
    await saveNamedWorkspaceViaUi(page, monitor, "ViewDraft B");
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sSavedB.path), "Settle"));

    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sOpenA.path), "Unsettle"));
    await openSavedRowViaDesktopUi(page, monitor, sOpenA.path);
    const tabAInit = await waitForTabForSession(server.desktopOrigin, sOpenA.id);
    await page.locator("#newTabButton").click();
    await page.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await page.locator("#promptInput").fill("PRIVATE_UNCHANGED_VIEW_DRAFT_501");
    await selectDesktopLiveTab(page, tabAInit.id);
    await expect(page.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await saveNamedWorkspaceViaUi(page, monitor, "ViewDraft A");

    // Dirty A and switch to B so Dirty A occupies the automatic_draft slot.
    await waitForOrganizationPutAck(monitor, () => chooseMenuAction(page, savedRow(page, sDirtyPinA.path), "Pin"));
    await openLoadWorkspacePickerViaPalette(page, monitor);
    await page.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace ViewDraft B" }).click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
    const toBMark = monitor.mark();
    await page.locator("#workspaceReplaceSwitchButton").click();
    expect((await monitor.waitForResponse(
      (res) => res.method === "POST" && /^\/api\/workspaces\/[^/]+\/load$/.test(res.pathname),
      { after: toBMark, timeoutMs: 15_000, description: "load ViewDraft B" },
    )).status).toBe(200);
    const autoDraftRev = (await apiJson(server.desktopOrigin, "/api/workspaces")).automaticDraft?.revisionId;
    expect(autoDraftRev).toBeTruthy();

    // Load Named A (unchanged), click its standalone draft strictly to inspect it,
    // then return to the live tab without editing a single character.
    await openLoadWorkspacePickerViaPalette(page, monitor);
    await page.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace ViewDraft A" }).click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
    const toAMark = monitor.mark();
    await page.locator("#workspaceReplaceSwitchButton").click();
    expect((await monitor.waitForResponse(
      (res) => res.method === "POST" && /^\/api\/workspaces\/[^/]+\/load$/.test(res.pathname),
      { after: toAMark, timeoutMs: 15_000, description: "load ViewDraft A" },
    )).status).toBe(200);

    const tabARestored = await waitForTabForSession(server.desktopOrigin, sOpenA.id);
    await expect(page.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const restoredDraftId = await page.locator("#tabBar [data-draft-id]").first().getAttribute("data-draft-id");
    await rowControl(draftRow(page, restoredDraftId)).click();
    await expect(page.locator("#promptInput")).toHaveValue("PRIVATE_UNCHANGED_VIEW_DRAFT_501");
    await selectDesktopLiveTab(page, tabARestored.id);

    // Leaving unchanged Named A to load automatic_draft must keep localDraftsDirty === false
    // and must NOT overwrite Dirty A's automatic_draft revision!
    await openLoadWorkspacePickerViaPalette(page, monitor);
    await page.locator("#workspaceLoadDialogList .workspace-automatic-draft-section .workspace-load-dialog-item-load").click();
    await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
    const toAutoMark = monitor.mark();
    await page.locator("#workspaceReplaceSwitchButton").click();
    expect((await monitor.waitForResponse(
      (res) => res.method === "POST" && res.pathname === "/api/workspaces/automatic_draft/load",
      { after: toAutoMark, timeoutMs: 15_000, description: "load automatic_draft after read-only draft view" },
    )).status).toBe(200);

    const req = monitor.requestsSince(
      toAutoMark,
      (entry) => entry.method === "POST" && entry.pathname === "/api/workspaces/automatic_draft/load",
    ).at(-1);
    const sentBody = req?.postDataText ? JSON.parse(req.postDataText) : null;
    const afterWorkspaces = await apiJson(server.desktopOrigin, "/api/workspaces");

    expect(sentBody?.localDraftsDirty, "Viewing an unchanged standalone draft must not set localDraftsDirty").toBe(false);
    expect(
      afterWorkspaces.automaticDraft?.revisionId,
      "Leaving unchanged Named A after viewing a standalone draft must not overwrite automatic_draft",
    ).toBe(autoDraftRev);

    const elapsedMs = roundMs(performance.now() - tStart);
    await testInfo.attach("read-only-draft-view-summary.json", {
      body: JSON.stringify({ elapsedMs, autoDraftRev }, null, 2),
      contentType: "application/json",
    });
  } finally {
    if (desktopContext) await desktopContext.close().catch(() => {});
    await server.close();
  }
});
