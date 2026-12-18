import { expect, test } from "@playwright/test";
import {
  apiJson,
  assertNoPrivateTextOnWire,
  createDisposableWorkspaceServer,
  expectedSettledBadge,
  openDesktopAndPhoneClients,
} from "./sidebar-workspaces-fixture.mjs";

// Independent §11 desktop + authorized phone sync coverage across Classic phone
// drawer (#tabBar), mobile-v2 Sessions (#mobileSessionsList), live SSE both
// directions, offline/missed events + foreground recovery, and Desktop Classic
// / Top bar returning to Focused without overwriting.
// Never records auth secrets, PINs, cookies, traces, screenshots, or video.
test.use({
  video: "off",
  trace: "off",
  screenshot: "off",
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 10_000,
  navigationTimeout: 15_000,
  ...(process.env.PI_WEBUI_TEST_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PI_WEBUI_TEST_CHROMIUM } }
    : {}),
});
test.describe.configure({ mode: "serial", retries: 0 });

const shelfBody = (page, rootSelector, section) =>
  page.locator(`${rootSelector} [data-session-shelf-body="${section}"]`);
const shelfToggle = (page, rootSelector, section) =>
  page.locator(`${rootSelector} [data-session-shelf-toggle="${section}"]`);
const shelfCount = (page, rootSelector, section) =>
  shelfToggle(page, rootSelector, section).locator(".session-shelf-count");
const keyedRow = (page, rootSelector, key) =>
  page.locator(`${rootSelector} [data-sidebar-key=${JSON.stringify(key)}]`);
const savedRow = (page, rootSelector, sessionPath) =>
  keyedRow(page, rootSelector, `saved:${sessionPath}`);
const liveRow = (page, rootSelector, tabId) =>
  keyedRow(page, rootSelector, `tab:${tabId}`);
const rowControl = (row) => row.locator(":scope > .terminal-tab-button");
const rowInSection = (page, rootSelector, section, sessionPath) =>
  shelfBody(page, rootSelector, section).locator(`[data-saved-session=${JSON.stringify(sessionPath)}]`);
const liveRowInSection = (page, rootSelector, section, tabId) =>
  shelfBody(page, rootSelector, section).locator(`[data-tab-id=${JSON.stringify(tabId)}]`);
const contextMenu = (page) => page.getByRole("menu");

async function pinnedKeys(page, rootSelector) {
  return shelfBody(page, rootSelector, "top")
    .locator(".terminal-tab-pinned[data-sidebar-key]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.sidebarKey));
}

async function expandSettled(page, rootSelector) {
  const toggle = shelfToggle(page, rootSelector, "settled");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(shelfBody(page, rootSelector, "settled")).toBeVisible();
}

async function chooseDesktopMenuAction(page, row, label) {
  await rowControl(row).click({ button: "right" });
  await expect(contextMenu(page)).toBeVisible();
  await contextMenu(page).getByRole("menuitem", { name: label, exact: true }).click();
  await expect(contextMenu(page)).toBeHidden();
}

async function choosePhoneMenuAction(page, row, label) {
  const trigger = row.locator("[data-sidebar-menu-trigger]");
  await expect(trigger).toBeVisible();
  await trigger.click();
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

async function setDocumentVisibility(page, state) {
  await page.evaluate((nextState) => {
    window.__sidebarPhoneSyncVisibility = nextState;
    if (!window.__sidebarPhoneSyncVisibilityPatched) {
      window.__sidebarPhoneSyncVisibilityPatched = true;
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => window.__sidebarPhoneSyncVisibility,
      });
    }
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);
}

async function triggerForegroundCatchUp(page, monitor, label) {
  const mark = monitor.mark();
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });
  await monitor.waitForResponse(
    (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
    { after: mark, timeoutMs: 10_000, description: `${label} foreground GET /api/session-organization` },
  );
}

async function openPhoneClassicDrawer(phonePage) {
  const drawer = phonePage.locator("#terminalTabsDrawerContent");
  if (!(await drawer.isVisible())) {
    await phonePage.locator("#terminalTabsToggleButton").click();
  }
  await expect(drawer).toBeVisible({ timeout: 10_000 });
  await expect(phonePage.locator("#tabBar .session-shelves")).toBeVisible({ timeout: 10_000 });
}

async function openMobileV2Sessions(phonePage) {
  await phonePage
    .getByRole("navigation", { name: "Phone destinations" })
    .getByRole("button", { name: "Sessions", exact: true })
    .click();
  await expect(phonePage.locator("#mobileSessionsRoute")).toBeVisible({ timeout: 10_000 });
  await expect(phonePage.locator("#mobileSessionsList .session-shelves")).toBeVisible({ timeout: 10_000 });
}

async function openMobileV2Chat(phonePage) {
  await phonePage
    .getByRole("navigation", { name: "Phone destinations" })
    .getByRole("button", { name: "Chat", exact: true })
    .click();
  await expect(phonePage.locator("#mobileSessionsRoute")).toBeHidden({ timeout: 10_000 });
  await expect(phonePage.locator("#promptInput")).toBeVisible({ timeout: 10_000 });
  // Wait for mobileNavigate("chat")'s own route-focus rAF before caller focuses a composer field.
  await phonePage.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openDesktopSettings(desktopPage) {
  if (await desktopPage.locator("#focusedWorkspace").isVisible()) {
    const gear = desktopPage
      .locator("#focusedWorkspace .terminal-sidebar-actions")
      .getByRole("button", { name: "Settings", exact: true });
    if (await gear.isVisible()) {
      await gear.click();
    } else {
      await desktopPage
        .getByRole("navigation", { name: "Workspace destinations" })
        .getByRole("button", { name: "All tools", exact: true })
        .click();
      const dialog = desktopPage.locator("#shellToolsLauncher");
      await expect(dialog).toBeVisible();
      await desktopPage.getByRole("searchbox", { name: "Search all tools" }).fill("Settings");
      await dialog.getByRole("button", { name: "Settings", exact: true }).click();
      await expect(dialog).toBeHidden();
    }
    await expect(desktopPage.locator("#focusedWorkspace")).toHaveAttribute("data-destination", "settings");
  } else if (!(await desktopPage.locator("#desktopShellSelect").isVisible())) {
    await desktopPage.locator("#sidePanelSectionToggleControls").click();
  }
  await expect(desktopPage.locator("#desktopShellSelect")).toBeVisible({ timeout: 10_000 });
}

async function returnDesktopToConversation(desktopPage) {
  const backButton = desktopPage.getByRole("button", { name: "Back to conversation", exact: true });
  if (await backButton.isVisible()) {
    await backButton.click();
  } else {
    const convButton = desktopPage
      .getByRole("navigation", { name: "Workspace destinations" })
      .getByRole("button", { name: "Conversation", exact: true });
    if (await convButton.isVisible()) await convButton.click();
  }
  await expect(desktopPage.locator("#promptInput")).toBeVisible({ timeout: 10_000 });
}

async function scrollSidebarContainer(page, rootSelector) {
  const target = await page.evaluate((rootSel) => {
    const root = document.querySelector(rootSel);
    if (!root) return null;
    const candidates = [
      { selector: rootSel, node: root },
      { selector: `${rootSel} [data-session-shelf-body="settled"]`, node: root.querySelector('[data-session-shelf-body="settled"]') },
      { selector: `${rootSel} [data-session-shelf-body="top"]`, node: root.querySelector('[data-session-shelf-body="top"]') },
    ];
    for (const candidate of candidates) {
      if (!candidate.node) continue;
      const maxScroll = candidate.node.scrollHeight - candidate.node.clientHeight;
      if (maxScroll > 20) {
        const desired = Math.min(160, Math.floor(maxScroll / 2));
        candidate.node.scrollTop = desired;
        return { selector: candidate.selector, scrollTop: candidate.node.scrollTop, maxScroll };
      }
    }
    return null;
  }, rootSelector);
  expect(target, `expected a scrollable sidebar container under ${rootSelector}`).not.toBeNull();
  expect(target.scrollTop).toBeGreaterThan(0);
  return target;
}

async function readScrollTop(page, selector) {
  return page.evaluate((sel) => {
    const node = document.querySelector(sel);
    return node ? node.scrollTop : -1;
  }, selector);
}

function assertNoUnintendedSyncTraffic(monitor, afterMark, { label, privateMarkers = [], allowHistoryReads = false } = {}) {
  const reqs = monitor.requestsSince(afterMark);
  if (!allowHistoryReads) {
    const historyReads = reqs.filter((req) => req.method === "GET" && req.pathname === "/api/tabs/history");
    expect(historyReads, `${label}: unexpected GET /api/tabs/history during sidebar edits`).toEqual([]);
  }
  const disallowedPosts = reqs.filter(
    (req) =>
      req.method === "POST"
      && /^\/api\/(tabs|tabs\/history|tabs\/reopen|prompt|new-session|switch-session)/.test(req.pathname),
  );
  expect(disallowedPosts, `${label}: unexpected session/tab/Pi POST during sidebar edits`).toEqual([]);
  assertNoPrivateTextOnWire(monitor, afterMark, { label, privateMarkers });
}

test("zero live terminals: desktop focused and authorized phone Classic drawer sync Unsettle, ordered Pins, Unpin-to-top, and remote Settle with zero Pi launches and independent local state", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposableWorkspaceServer({ sessionCount: 22, primingDelayMs: 50 });
  let clients = null;

  try {
    await server.start();
    await server.verifyLocalhostReachable();
    await server.closeAllTabs();

    const baselineStarts = (await server.starts()).length;
    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(22);
    const [s1, s2, s3] = catalog.sessions;

    clients = await openDesktopAndPhoneClients(browser, server, {
      expectedSavedCount: 22,
      expectLiveStream: false,
    });
    const { desktopPage, phonePage, desktopMonitor, phoneMonitor } = clients;

    expect(
      desktopMonitor.requestsSince(0, (req) => req.pathname === "/api/events"),
      "desktop should not open /api/events with zero live tabs",
    ).toEqual([]);
    expect(
      phoneMonitor.requestsSince(0, (req) => req.pathname === "/api/events"),
      "phone should not open /api/events with zero live tabs",
    ).toEqual([]);

    // Wait for phone's initial history catalog before marking edit traffic.
    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/tabs/history" && res.status === 200,
      { timeoutMs: 15_000, description: "phone initial GET /api/tabs/history" },
    );

    const DESKTOP_SAVED_DRAFT = "PRIVATE_DESKTOP_ZERO_SAVED_8101";
    const PHONE_SAVED_DRAFT = "PRIVATE_PHONE_ZERO_SAVED_8103";
    const privateMarkers = [DESKTOP_SAVED_DRAFT, PHONE_SAVED_DRAFT];

    // Desktop local state: one saved and selected standalone draft, Settled expanded and scrolled, prompt focused.
    await desktopPage.locator("#promptInput").fill(DESKTOP_SAVED_DRAFT);
    await desktopPage.locator("#newTabButton").click();
    await desktopPage.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    const desktopDraftRow = desktopPage.locator("#tabBar [data-draft-id]").first();
    await rowControl(desktopDraftRow).click();
    await expect(rowControl(desktopDraftRow)).toHaveAttribute("aria-selected", "true");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_SAVED_DRAFT);
    await expandSettled(desktopPage, "#tabBar");
    const desktopScroll = await scrollSidebarContainer(desktopPage, "#tabBar");

    // Phone Classic local state: distinct private standalone draft saved by opening the drawer, Settled kept collapsed.
    await phonePage.locator("#promptInput").fill(PHONE_SAVED_DRAFT);
    await openPhoneClassicDrawer(phonePage);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText(expectedSettledBadge(22));
    await expect(shelfToggle(phonePage, "#tabBar", "settled")).toHaveAttribute("aria-expanded", "false");
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toContainText(PHONE_SAVED_DRAFT);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toContainText(DESKTOP_SAVED_DRAFT);

    const desktopMark = desktopMonitor.mark();
    const phoneMark = phoneMonitor.mark();

    // 1. Desktop Unsettles saved s1, Pins s1, then Pins s2 (newest pin first).
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s1.path), "Unsettle"),
    );
    await expect(rowInSection(desktopPage, "#tabBar", "top", s1.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "#tabBar", "settled", s1.path)).toHaveCount(0);
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("21");

    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s1.path), "Pin"),
    );
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s2.path), "Pin"),
    );

    const expectedDesktopPins = [`saved:${s2.path}`, `saved:${s1.path}`];
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual(expectedDesktopPins);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("20");
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, "#tabBar", s2.path)).toHaveCount(1);

    // Preserve desktop prompt focus and scroll before phone edits.
    await desktopPage.locator("#promptInput").focus();
    await expect(desktopPage.locator("#promptInput")).toBeFocused();
    const desktopScrollBeforePhone = await readScrollTop(desktopPage, desktopScroll.selector);

    // 2. Phone Classic drawer catches up via foreground sync (zero live tabs -> no SSE, no 15s sleep).
    await triggerForegroundCatchUp(phonePage, phoneMonitor, "phone-zero-tabs");
    await expect(savedRow(phonePage, "#tabBar", s2.path)).toHaveClass(/terminal-tab-pinned/);
    await expect(savedRow(phonePage, "#tabBar", s1.path)).toHaveClass(/terminal-tab-pinned/);
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual(expectedDesktopPins);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("20");
    await expect(savedRow(phonePage, "#tabBar", s1.path)).toHaveCount(1);
    await expect(savedRow(phonePage, "#tabBar", s2.path)).toHaveCount(1);
    // Phone local state stays independent: Settled remains collapsed and private draft remains intact.
    await expect(shelfToggle(phonePage, "#tabBar", "settled")).toHaveAttribute("aria-expanded", "false");
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await expect(phonePage.locator("#tabBar [data-draft-id]")).toContainText(PHONE_SAVED_DRAFT);

    // 3. Phone Classic drawer Unpins s1 -> reveals underlying top placement; s2 remains pinned.
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s1.path), "Unpin"),
    );
    await expect(rowInSection(phonePage, "#tabBar", "top", s1.path)).toHaveCount(1);
    await expect(savedRow(phonePage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(savedRow(phonePage, "#tabBar", s1.path)).toHaveCount(1);
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual([`saved:${s2.path}`]);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("20");

    // 4. Phone Classic drawer Repins s1 (moves above s2), then Settles s1 (moves to Settled and clears pin atomically).
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s1.path), "Pin"),
    );
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual([`saved:${s1.path}`, `saved:${s2.path}`]);

    await waitForOrganizationPutAck(phoneMonitor, () =>
      savedRow(phonePage, "#tabBar", s1.path).locator('[data-settlement-action="settle"]').click(),
    );
    await expect(rowInSection(phonePage, "#tabBar", "top", s1.path)).toHaveCount(0);
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual([`saved:${s2.path}`]);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("21");
    await expect(shelfToggle(phonePage, "#tabBar", "settled")).toHaveAttribute("aria-expanded", "false");

    // 5. Desktop catches up via foreground sync and preserves selection, drafts, scroll, focus, and expansion.
    await triggerForegroundCatchUp(desktopPage, desktopMonitor, "desktop-zero-tabs");
    await expect(rowInSection(desktopPage, "#tabBar", "top", s1.path)).toHaveCount(0);
    await expect(rowInSection(desktopPage, "#tabBar", "settled", s1.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, "#tabBar", s2.path)).toHaveClass(/terminal-tab-pinned/);
    await expect(savedRow(desktopPage, "#tabBar", s2.path)).toHaveCount(1);
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual([`saved:${s2.path}`]);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("21");

    await expect(shelfToggle(desktopPage, "#tabBar", "settled")).toHaveAttribute("aria-expanded", "true");
    await expect(rowControl(desktopPage.locator("#tabBar [data-draft-id]").first())).toHaveAttribute("aria-selected", "true");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_SAVED_DRAFT);
    await expect(desktopPage.locator("#promptInput")).toBeFocused();
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toContainText(DESKTOP_SAVED_DRAFT);
    const desktopScrollAfterPhone = await readScrollTop(desktopPage, desktopScroll.selector);
    expect(Math.abs(desktopScrollAfterPhone - desktopScrollBeforePhone)).toBeLessThanOrEqual(2);

    // Expand phone Settled explicitly to verify uniqueness of s1 on phone too, and close drawer to confirm phone composer intact.
    await expandSettled(phonePage, "#tabBar");
    await expect(rowInSection(phonePage, "#tabBar", "settled", s1.path)).toHaveCount(1);
    await expect(savedRow(phonePage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(savedRow(phonePage, "#tabBar", s1.path)).toHaveCount(1);
    await phonePage.locator("#terminalTabsToggleButton").click();
    await expect(phonePage.locator("#terminalTabsDrawerContent")).toBeHidden();
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_SAVED_DRAFT);

    // Zero Pi launches, zero live tabs, zero unintended history/tab POSTs, zero private wire leaks.
    expect((await server.starts()).length, "metadata-only edits must launch zero Pi processes").toBe(baselineStarts);
    expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);
    assertNoUnintendedSyncTraffic(desktopMonitor, desktopMark, { label: "desktop-zero", privateMarkers });
    assertNoUnintendedSyncTraffic(phoneMonitor, phoneMark, { label: "phone-zero", privateMarkers });
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});

test("live tabs + real SSE both directions: desktop focused and phone mobile-v2 Sessions sync saved and live rows without disturbing selection, drafts, expansion, scroll, or focus", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposableWorkspaceServer({ sessionCount: 22, primingDelayMs: 50 });
  let clients = null;

  try {
    await server.start();
    await server.verifyLocalhostReachable();

    const initialTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs;
    expect(initialTabs).toHaveLength(1);
    const createdSecond = await apiJson(server.desktopOrigin, "/api/tabs", { body: { cwd: server.projectCwd } });
    const tab1 = initialTabs[0];
    const tab2 = createdSecond.tab;
    expect(tab2?.id && tab2.id !== tab1.id).toBeTruthy();

    const baselineTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }))
      .sort((a, b) => a.id.localeCompare(b.id));
    const baselineStarts = (await server.starts()).length;

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(22);
    const [s1, s2, s3] = catalog.sessions;

    clients = await openDesktopAndPhoneClients(browser, server, {
      expectedSavedCount: 22,
      expectLiveStream: true,
    });
    const { desktopPage, phonePage, desktopMonitor, phoneMonitor } = clients;

    // Switch authorized phone context to mobile-v2 Sessions layout (retaining real pi_remote_auth cookie).
    const v2NavMark = phoneMonitor.mark();
    await phonePage.goto(`${server.remoteOrigin}/?mobileShell=v2`, { waitUntil: "domcontentloaded" });
    await Promise.all([
      phoneMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
        { after: v2NavMark, timeoutMs: 15_000, description: "phone v2 GET /api/tabs" },
      ),
      phoneMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
        { after: v2NavMark, timeoutMs: 15_000, description: "phone v2 GET /api/session-organization" },
      ),
      phoneMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200,
        { after: v2NavMark, timeoutMs: 15_000, description: "phone v2 SSE /api/events" },
      ),
    ]);
    await expect(phonePage.locator("#promptInput")).toBeVisible({ timeout: 15_000 });

    const DESKTOP_LIVE_COMPOSER = "PRIVATE_DESKTOP_LIVE_TEXT_9201";
    const PHONE_LIVE_COMPOSER = "PRIVATE_PHONE_V2_LIVE_TEXT_9202";
    const PHONE_V2_DRAFT = "PRIVATE_PHONE_V2_DRAFT_9203";
    const privateMarkers = [DESKTOP_LIVE_COMPOSER, PHONE_LIVE_COMPOSER, PHONE_V2_DRAFT];

    // Desktop local state: select tab1, fill composer, expand Settled, scroll sidebar.
    await rowControl(liveRow(desktopPage, "#tabBar", tab1.id)).click();
    await expect(rowControl(liveRow(desktopPage, "#tabBar", tab1.id))).toHaveAttribute("aria-selected", "true");
    await desktopPage.locator("#promptInput").fill(DESKTOP_LIVE_COMPOSER);
    await expandSettled(desktopPage, "#tabBar");
    const desktopScroll = await scrollSidebarContainer(desktopPage, "#tabBar");

    // Phone mobile-v2 local state: open Sessions, create a private standalone draft, select tab2, fill composer, return to Sessions with Settled collapsed.
    await openMobileV2Sessions(phonePage);
    await expect(shelfCount(phonePage, "#mobileSessionsList", "settled")).toHaveText(expectedSettledBadge(22), { timeout: 15_000 });
    await phonePage.locator("#mobileNewCurrentDirectoryButton").click();
    await expect(phonePage.locator("#newThreadDialog")).toBeVisible();
    await phonePage.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await expect(phonePage.locator("#newThreadDialog")).toBeHidden();
    await phonePage.locator("#promptInput").fill(PHONE_V2_DRAFT);

    await openMobileV2Sessions(phonePage);
    await expect(phonePage.locator("#mobileSessionsList [data-draft-id]")).toHaveCount(1);
    const phoneSseMark = phoneMonitor.mark();
    await rowControl(liveRow(phonePage, "#mobileSessionsList", tab2.id)).click();
    await expect(phonePage.locator("#mobileSessionsRoute")).toBeHidden();
    await phoneMonitor.waitForResponse(
      (res) =>
        res.method === "GET"
        && res.pathname === "/api/events"
        && res.status === 200
        && res.search.includes(`tab=${encodeURIComponent(tab2.id)}`),
      { after: phoneSseMark, timeoutMs: 10_000, description: "phone v2 SSE /api/events for tab2" },
    );
    await phonePage.locator("#promptInput").fill(PHONE_LIVE_COMPOSER);

    await openMobileV2Sessions(phonePage);
    await expect(shelfToggle(phonePage, "#mobileSessionsList", "settled")).toHaveAttribute("aria-expanded", "false");
    await expect(rowControl(liveRow(phonePage, "#mobileSessionsList", tab2.id))).toHaveAttribute("aria-current", "page");
    await expect(phonePage.locator("#mobileSessionsList [data-draft-id]")).toHaveCount(1);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(0);

    const desktopMark = desktopMonitor.mark();
    const phoneMark = phoneMonitor.mark();

    // Direction 1 (Desktop -> Phone mobile-v2 via real SSE): Unsettle s1, Pin s1, Pin s2, and Pin live tab1.
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s1.path), "Unsettle"),
    );
    await expect(rowInSection(phonePage, "#mobileSessionsList", "top", s1.path)).toHaveCount(1, { timeout: 5_000 });
    await expect(shelfCount(phonePage, "#mobileSessionsList", "settled")).toHaveText("21", { timeout: 5_000 });

    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s1.path), "Pin"),
    );
    await expect(savedRow(phonePage, "#mobileSessionsList", s1.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });

    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s2.path), "Pin"),
    );
    await expect(savedRow(phonePage, "#mobileSessionsList", s2.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    await expect(shelfCount(phonePage, "#mobileSessionsList", "settled")).toHaveText("20", { timeout: 5_000 });
    expect(await pinnedKeys(phonePage, "#mobileSessionsList")).toEqual([`saved:${s2.path}`, `saved:${s1.path}`]);

    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, liveRow(desktopPage, "#tabBar", tab1.id), "Pin"),
    );
    await expect(liveRow(phonePage, "#mobileSessionsList", tab1.id)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    expect(await pinnedKeys(phonePage, "#mobileSessionsList")).toEqual([
      `tab:${tab1.id}`,
      `saved:${s2.path}`,
      `saved:${s1.path}`,
    ]);
    // Phone local state remained independent through SSE updates.
    await expect(shelfToggle(phonePage, "#mobileSessionsList", "settled")).toHaveAttribute("aria-expanded", "false");
    await expect(rowControl(liveRow(phonePage, "#mobileSessionsList", tab2.id))).toHaveAttribute("aria-current", "page");
    await expect(phonePage.locator("#mobileSessionsList [data-draft-id]")).toHaveCount(1);

    // Hold desktop scroll + prompt focus before phone SSE edits.
    await desktopPage.locator("#promptInput").focus();
    await expect(desktopPage.locator("#promptInput")).toBeFocused();
    const desktopScrollBeforePhone = await readScrollTop(desktopPage, desktopScroll.selector);

    // Direction 2 (Phone mobile-v2 -> Desktop via real SSE): Unpin s1 (reveals top), Repin s1, Settle s1, and Settle live tab1.
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#mobileSessionsList", s1.path), "Unpin"),
    );
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    await expect(rowInSection(desktopPage, "#tabBar", "top", s1.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "#tabBar", "settled", s1.path)).toHaveCount(0);
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual([`tab:${tab1.id}`, `saved:${s2.path}`]);

    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#mobileSessionsList", s1.path), "Pin"),
    );
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual([
      `saved:${s1.path}`,
      `tab:${tab1.id}`,
      `saved:${s2.path}`,
    ]);

    await waitForOrganizationPutAck(phoneMonitor, () =>
      savedRow(phonePage, "#mobileSessionsList", s1.path).locator('[data-settlement-action="settle"]').click(),
    );
    await expect(rowInSection(desktopPage, "#tabBar", "settled", s1.path)).toHaveCount(1, { timeout: 5_000 });
    await expect(rowInSection(desktopPage, "#tabBar", "top", s1.path)).toHaveCount(0);
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("21");

    await waitForOrganizationPutAck(phoneMonitor, () =>
      liveRow(phonePage, "#mobileSessionsList", tab1.id).locator('[data-settlement-action="settle"]').click(),
    );
    await expect(liveRowInSection(desktopPage, "#tabBar", "settled", tab1.id)).toHaveCount(1, { timeout: 5_000 });
    await expect(liveRow(desktopPage, "#tabBar", tab1.id)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(liveRow(desktopPage, "#tabBar", tab1.id)).toHaveCount(1);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("22");
    await expect(shelfCount(phonePage, "#mobileSessionsList", "settled")).toHaveText("22");
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual([`saved:${s2.path}`]);
    expect(await pinnedKeys(phonePage, "#mobileSessionsList")).toEqual([`saved:${s2.path}`]);

    // Desktop selection, draft text, focus, expansion, and scroll remained intact across all remote SSE updates.
    await expect(rowControl(liveRow(desktopPage, "#tabBar", tab1.id))).toHaveAttribute("aria-selected", "true");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_LIVE_COMPOSER);
    await expect(desktopPage.locator("#promptInput")).toBeFocused();
    await expect(shelfToggle(desktopPage, "#tabBar", "settled")).toHaveAttribute("aria-expanded", "true");
    const desktopScrollAfterPhone = await readScrollTop(desktopPage, desktopScroll.selector);
    expect(Math.abs(desktopScrollAfterPhone - desktopScrollBeforePhone)).toBeLessThanOrEqual(2);

    // Phone returning to Chat preserves tab2 selection and private composer text; an incoming SSE edit must not steal focus or route.
    await openMobileV2Chat(phonePage);
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_LIVE_COMPOSER);
    await phonePage.locator("#promptInput").focus();
    await expect(phonePage.locator("#promptInput")).toBeFocused();

    const phoneFocusSseMark = phoneMonitor.mark();
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s3.path), "Pin"),
    );
    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: phoneFocusSseMark, timeoutMs: 5_000, description: "phone v2 SSE catch-up GET /api/session-organization while typing" },
    );
    await expect(phonePage.locator("#mobileSessionsRoute")).toBeHidden();
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_LIVE_COMPOSER);
    await expect(phonePage.locator("#promptInput")).toBeFocused();
    await openMobileV2Sessions(phonePage);
    expect(await pinnedKeys(phonePage, "#mobileSessionsList")).toEqual([`saved:${s3.path}`, `saved:${s2.path}`]);
    await expect(shelfCount(phonePage, "#mobileSessionsList", "settled")).toHaveText("21");
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("21");

    // Zero extra Pi launches, identical live tabs, zero unintended requests, zero private leaks.
    expect((await server.starts()).length, "live sidebar sync must not start extra Pi processes").toBe(baselineStarts);
    const finalTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }))
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(finalTabs).toEqual(baselineTabs);
    assertNoUnintendedSyncTraffic(desktopMonitor, desktopMark, { label: "desktop-live", privateMarkers });
    assertNoUnintendedSyncTraffic(phoneMonitor, phoneMark, { label: "phone-live-v2", privateMarkers });
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});

test("missed SSE events, offline edit + foreground recovery, and Desktop Classic/Top bar returning to Focused without overwriting", async ({ browser }) => {
  test.setTimeout(75_000);
  const server = await createDisposableWorkspaceServer({ sessionCount: 16, primingDelayMs: 50 });
  let clients = null;

  try {
    await server.start();
    await server.verifyLocalhostReachable();

    const baselineTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }));
    expect(baselineTabs).toHaveLength(1);
    const tab1 = baselineTabs[0];
    const baselineStarts = (await server.starts()).length;

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(16);
    const [s1, s2, s3, s4, s5, s6] = catalog.sessions;

    clients = await openDesktopAndPhoneClients(browser, server, {
      expectedSavedCount: 16,
      expectLiveStream: true,
    });
    const { desktopContext, phoneContext, desktopPage, phonePage, desktopMonitor, phoneMonitor } = clients;

    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/tabs/history" && res.status === 200,
      { timeoutMs: 15_000, description: "phone initial GET /api/tabs/history" },
    );

    const DESKTOP_PRIVATE_TEXT = "PRIVATE_DESKTOP_RECONNECT_7701";
    const PHONE_PRIVATE_TEXT = "PRIVATE_PHONE_RECONNECT_7702";
    const privateMarkers = [DESKTOP_PRIVATE_TEXT, PHONE_PRIVATE_TEXT];

    await desktopPage.locator("#promptInput").fill(DESKTOP_PRIVATE_TEXT);
    await expandSettled(desktopPage, "#tabBar");

    await phonePage.locator("#promptInput").fill(PHONE_PRIVATE_TEXT);
    await openPhoneClassicDrawer(phonePage);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("16");

    const desktopMark = desktopMonitor.mark();
    const phoneMark = phoneMonitor.mark();

    // --- Part 1: Missed SSE events while phone is backgrounded + visibilitychange foreground recovery ---
    const abortPhoneEvents = (route) => route.abort("failed");
    await phonePage.route("**/api/events*", abortPhoneEvents);
    await setDocumentVisibility(phonePage, "hidden");
    // Drop the existing EventSource connection while hidden; abortPhoneEvents prevents reconnect until foreground.
    await phoneContext.setOffline(true);

    // Desktop commits edits while phone is hidden and disconnected from SSE.
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s1.path), "Unsettle"),
    );
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s1.path), "Pin"),
    );
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s2.path), "Pin"),
    );
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual([`saved:${s2.path}`, `saved:${s1.path}`]);

    // Restore network while still hidden (foreground reconcile waits for visibility), confirm phone still missed edits.
    await phoneContext.setOffline(false);
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual([]);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("16");

    // Unblock phone SSE and return phone to visible -> genuine visibilitychange foreground recovery.
    await phonePage.unroute("**/api/events*", abortPhoneEvents);
    const phoneFgMark = phoneMonitor.mark();
    await setDocumentVisibility(phonePage, "visible");

    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: phoneFgMark, timeoutMs: 10_000, description: "phone visibility foreground GET /api/session-organization" },
    );
    await expect(savedRow(phonePage, "#tabBar", s2.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    await expect(savedRow(phonePage, "#tabBar", s1.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual([`saved:${s2.path}`, `saved:${s1.path}`]);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("14");

    // --- Part 2: Phone network drop during edit + offline desktop edit -> online recovery without auto-replay + explicit Retry ---
    await expandSettled(phonePage, "#tabBar");
    // Simulate connectivity dropping right as phone initiates Pin s4 (PUT + immediate uncertain_ack GET both fail).
    const abortPhoneOrg = (route) => route.abort("failed");
    await phonePage.route("**/api/session-organization*", abortPhoneOrg);
    await choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s4.path), "Pin");

    const phoneConflictNotice = phonePage.locator("#tabBar .sidebar-organization-notice-conflict");
    await expect(phoneConflictNotice).toBeVisible({ timeout: 10_000 });
    const phoneRetryBtn = phoneConflictNotice.locator("[data-conflict-retry]");
    await expect(phoneRetryBtn).toBeVisible();

    // Phone goes fully offline while desktop commits Pin s3.
    await phoneContext.setOffline(true);
    await waitForOrganizationPutAck(desktopMonitor, () =>
      chooseDesktopMenuAction(desktopPage, savedRow(desktopPage, "#tabBar", s3.path), "Pin"),
    );
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual([`saved:${s3.path}`, `saved:${s2.path}`, `saved:${s1.path}`]);
    // Phone has not yet received s3 while offline.
    await expect(savedRow(phonePage, "#tabBar", s3.path)).not.toHaveClass(/terminal-tab-pinned/);

    // Phone returns online -> browser online event reconciles authoritative state [s3, s2, s1] without replaying s4.
    await phonePage.unroute("**/api/session-organization*", abortPhoneOrg);
    const phoneOnlineMark = phoneMonitor.mark();
    await phoneContext.setOffline(false);
    await phoneMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: phoneOnlineMark, timeoutMs: 10_000, description: "phone online recovery GET /api/session-organization" },
    );
    await expect(phonePage.locator("#serverOfflinePanel")).toBeHidden({ timeout: 10_000 });
    await expect(savedRow(phonePage, "#tabBar", s3.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual([`saved:${s3.path}`, `saved:${s2.path}`, `saved:${s1.path}`]);
    expect(
      phoneMonitor.requestsSince(
        phoneOnlineMark,
        (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
      ),
      "phone online recovery must not auto-replay failed offline PUT",
    ).toEqual([]);

    // Explicit Retry on phone now commits s4 cleanly on top of [s3, s2, s1] and converges on desktop via SSE.
    await waitForOrganizationPutAck(phoneMonitor, () => phoneRetryBtn.click());
    await expect(phoneConflictNotice).toHaveCount(0);
    const expectedAfterOfflineRetry = [`saved:${s4.path}`, `saved:${s3.path}`, `saved:${s2.path}`, `saved:${s1.path}`];
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual(expectedAfterOfflineRetry);
    await expect(savedRow(desktopPage, "#tabBar", s4.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual(expectedAfterOfflineRetry);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("12");

    // --- Part 3: Desktop switches to Classic during missed edits, recovers and returns to Focused without overwriting ---
    await openDesktopSettings(desktopPage);
    await desktopPage.locator("#desktopShellSelect").selectOption("classic");
    await expect(desktopPage.locator("#focusedWorkspace")).toBeHidden();
    await expect(desktopPage.locator("#tabBar .session-shelves")).toHaveCount(0);
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_PRIVATE_TEXT);

    await desktopContext.setOffline(true);

    // Phone commits Unpin s1 (reveals top), Unpin s2 (reveals underlying Settled), and Pin s5 while desktop is offline in Classic.
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s1.path), "Unpin"),
    );
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s2.path), "Unpin"),
    );
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s5.path), "Pin"),
    );
    const expectedAfterClassicPhoneEdits = [`saved:${s5.path}`, `saved:${s4.path}`, `saved:${s3.path}`];
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual(expectedAfterClassicPhoneEdits);

    const classicReturnMark = desktopMonitor.mark();
    await desktopContext.setOffline(false);
    await desktopMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: classicReturnMark, timeoutMs: 10_000, description: "desktop Classic online GET /api/session-organization" },
    );

    // Return desktop from Classic to Focused Sidebar and verify authoritative state with zero PUT overwrites.
    await openDesktopSettings(desktopPage);
    await desktopPage.locator("#desktopShellSelect").selectOption("focused");
    await expect(desktopPage.locator("#focusedWorkspace")).toBeVisible();
    await returnDesktopToConversation(desktopPage);
    await expect(desktopPage.locator("#tabBar .session-shelves")).toBeVisible();

    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual(expectedAfterClassicPhoneEdits);
    await expect(rowInSection(desktopPage, "#tabBar", "top", s1.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, "#tabBar", s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(rowInSection(desktopPage, "#tabBar", "settled", s2.path)).toHaveCount(1);
    await expect(savedRow(desktopPage, "#tabBar", s2.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("12");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_PRIVATE_TEXT);
    expect(
      desktopMonitor.requestsSince(
        classicReturnMark,
        (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
      ),
      "returning from Desktop Classic to Focused must never PUT/overwrite phone edits",
    ).toEqual([]);

    // --- Part 4: Desktop switches to Focused Top bar with blocked SSE during missed edits, returns to Sidebar first, then foreground-recovers without overwriting ---
    await openDesktopSettings(desktopPage);
    await desktopPage.locator("#focusedNavigationSelect").selectOption("top");
    await returnDesktopToConversation(desktopPage);
    await expect(desktopPage.locator("#focusedWorkspace")).toHaveAttribute("data-navigation", "top");
    await expect(desktopPage.locator("#tabBar .session-shelves")).toHaveCount(0);

    // Put desktop offline while in Top bar so desktop genuinely misses phone's edits and cannot poll until recovery.
    await desktopContext.setOffline(true);

    // Phone commits Settle s1 (from Top -> Settled) and Pin s6 (from Settled -> Top).
    await waitForOrganizationPutAck(phoneMonitor, () =>
      savedRow(phonePage, "#tabBar", s1.path).locator('[data-settlement-action="settle"]').click(),
    );
    await waitForOrganizationPutAck(phoneMonitor, () =>
      choosePhoneMenuAction(phonePage, savedRow(phonePage, "#tabBar", s6.path), "Pin"),
    );
    const expectedAfterTopBarPhoneEdits = [`saved:${s6.path}`, `saved:${s5.path}`, `saved:${s4.path}`, `saved:${s3.path}`];
    expect(await pinnedKeys(phonePage, "#tabBar")).toEqual(expectedAfterTopBarPhoneEdits);
    await expect(shelfCount(phonePage, "#tabBar", "settled")).toHaveText("12");

    // Return desktop to Focused Sidebar WHILE STILL OFFLINE to prove mounting shelves with stale state never PUTs/overwrites.
    const topReturnMark = desktopMonitor.mark();
    await openDesktopSettings(desktopPage);
    await desktopPage.locator("#focusedNavigationSelect").selectOption("left");
    await returnDesktopToConversation(desktopPage);
    await expect(desktopPage.locator("#focusedWorkspace")).toHaveAttribute("data-navigation", "left");
    await expect(desktopPage.locator("#tabBar .session-shelves")).toBeVisible();
    // Desktop genuinely missed the edits while offline in Top bar and still holds pre-edit pins before recovery.
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual(expectedAfterClassicPhoneEdits);

    expect(
      desktopMonitor.requestsSince(
        topReturnMark,
        (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
      ),
      "returning from Desktop Top bar to Focused Sidebar with stale state must never PUT/overwrite",
    ).toEqual([]);

    // Bring desktop back online -> foreground/online recovery converges cleanly to phone's edits with zero PUTs.
    await desktopContext.setOffline(false);
    await desktopMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: topReturnMark, timeoutMs: 10_000, description: "desktop Top bar return online GET /api/session-organization" },
    );
    await expect(desktopPage.locator("#serverOfflinePanel")).toBeHidden({ timeout: 10_000 });
    await expect(savedRow(desktopPage, "#tabBar", s6.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    await expect(rowInSection(desktopPage, "#tabBar", "settled", s1.path)).toHaveCount(1, { timeout: 5_000 });
    await expect(rowInSection(desktopPage, "#tabBar", "top", s1.path)).toHaveCount(0);
    expect(await pinnedKeys(desktopPage, "#tabBar")).toEqual(expectedAfterTopBarPhoneEdits);
    await expect(shelfCount(desktopPage, "#tabBar", "settled")).toHaveText("12");
    await expect(rowControl(liveRow(desktopPage, "#tabBar", tab1.id))).toHaveAttribute("aria-selected", "true");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_PRIVATE_TEXT);
    expect(
      desktopMonitor.requestsSince(
        topReturnMark,
        (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
      ),
      "foreground recovery after Top bar return must not overwrite server state",
    ).toEqual([]);

    // Confirm phone composer draft also survived the entire reconnect/layout sequence.
    await phonePage.locator("#terminalTabsToggleButton").click();
    await expect(phonePage.locator("#terminalTabsDrawerContent")).toBeHidden();
    await expect(phonePage.locator("#promptInput")).toHaveValue(PHONE_PRIVATE_TEXT);

    // Zero extra Pi launches, identical live tabs, zero unintended session POSTs, zero private wire leaks.
    expect((await server.starts()).length, "reconnect and layout recovery must launch zero extra Pi processes").toBe(baselineStarts);
    const finalTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }));
    expect(finalTabs).toEqual(baselineTabs);
    // Allow history reads only if desktop Classic/Top -> Focused re-initializes the saved catalog; still forbid any Pi/history POST and any wire leak.
    assertNoUnintendedSyncTraffic(desktopMonitor, desktopMark, { label: "desktop-reconnect", privateMarkers, allowHistoryReads: true });
    assertNoUnintendedSyncTraffic(phoneMonitor, phoneMark, { label: "phone-reconnect", privateMarkers });
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});
