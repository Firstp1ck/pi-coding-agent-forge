import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { expect, test } from "@playwright/test";
import {
  createDisposablePerfServer,
  expectedSettledBadge,
  roundMs,
  summarizeTiming,
} from "./sidebar-performance-fixture.mjs";

// Independent §11 browser sync coverage: two separate desktop focused contexts
// on distinct loopback origins (127.0.0.1 and localhost) with empty storage,
// real /remote-auth PIN unlock, and zero mutations to the live user profile.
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

const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const STREAM_CONVERGENCE_LIMIT_MS = 2_000;
const LOCAL_MOVE_LIMIT_MS = 100;
const WRITE_HOLD_MS = 2_000;
const WATCHER_CONVERGENCE_LIMIT_MS = 17_000;
const WATCHER_MIN_STEADY_INTERVAL_MS = 12_000;

const shelfBody = (page, section) => page.locator(`[data-session-shelf-body="${section}"]`);
const shelfToggle = (page, section) => page.locator(`[data-session-shelf-toggle="${section}"]`);
const shelfCount = (page, section) => shelfToggle(page, section).locator(".session-shelf-count");
const keyedRow = (page, key) => page.locator(`#tabBar [data-sidebar-key=${JSON.stringify(key)}]`);
const savedRow = (page, sessionPath) => keyedRow(page, `saved:${sessionPath}`);
const liveRow = (page, tabId) => keyedRow(page, `tab:${tabId}`);
const rowControl = (row) => row.locator(":scope > .terminal-tab-button");
const rowInSection = (page, section, sessionPath) =>
  shelfBody(page, section).locator(`[data-saved-session=${JSON.stringify(sessionPath)}]`);
const contextMenu = (page) => page.getByRole("menu");

async function apiJson(origin, pathname, body) {
  const response = await fetch(`${origin}${pathname}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const payload = await response.json();
  if (!response.ok || payload?.ok !== true) {
    throw new Error(`${body === undefined ? "GET" : "POST"} ${pathname} failed (${response.status}): ${JSON.stringify(payload)}`);
  }
  return payload.data;
}

function installTrafficMonitor(page) {
  const requests = [];
  const responses = [];
  const responseWaiters = new Set();
  let seq = 0;

  const notify = () => {
    for (const check of [...responseWaiters]) check();
  };

  page.on("request", (request) => {
    let parsed;
    try {
      parsed = new URL(request.url());
    } catch {
      return;
    }
    if (!parsed.pathname.startsWith("/api/")) return;
    // Never capture credentials from /api/remote-auth.
    const postDataText = parsed.pathname === "/api/remote-auth"
      ? null
      : (request.postData() ?? null);
    requests.push({
      seq: ++seq,
      method: request.method().toUpperCase(),
      pathname: parsed.pathname,
      search: parsed.search,
      postDataText,
      at: performance.now(),
    });
  });

  page.on("response", (response) => {
    let parsed;
    try {
      parsed = new URL(response.url());
    } catch {
      return;
    }
    if (!parsed.pathname.startsWith("/api/")) return;
    responses.push({
      seq: ++seq,
      method: response.request().method().toUpperCase(),
      pathname: parsed.pathname,
      search: parsed.search,
      status: response.status(),
      at: performance.now(),
    });
    notify();
  });

  return {
    mark: () => seq,
    requestsSince(after = 0, predicate = () => true) {
      return requests.filter((entry) => entry.seq > after && predicate(entry));
    },
    responsesSince(after = 0, predicate = () => true) {
      return responses.filter((entry) => entry.seq > after && predicate(entry));
    },
    waitForResponse(predicate, { after = 0, timeoutMs = 15_000, description = "API response" } = {}) {
      const find = () => responses.find((entry) => entry.seq > after && predicate(entry));
      const existing = find();
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          responseWaiters.delete(check);
          const tail = responses
            .filter((entry) => entry.seq > after)
            .slice(-8)
            .map((entry) => `${entry.method} ${entry.pathname} -> ${entry.status}`);
          reject(new Error(`Timed out after ${timeoutMs} ms waiting for ${description}. Recent: ${JSON.stringify(tail)}`));
        }, timeoutMs);
        const check = () => {
          const match = find();
          if (!match) return;
          clearTimeout(timer);
          responseWaiters.delete(check);
          resolve(match);
        };
        responseWaiters.add(check);
      });
    },
  };
}

async function seedFocusedDesktopLayout(page) {
  await page.addInitScript(() => {
    if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
    localStorage.setItem("pi-webui-layout-choice-made-v1", "1");
    if (!localStorage.getItem("pi-webui-shell-preferences-v1")) {
      localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({
        v: 1,
        desktopLayout: "focused",
        navigation: "left",
      }));
    }
  });
}

async function openDualDesktopClients(browser, server, { expectedSavedCount, expectLiveStream }) {
  const desktopContext = await browser.newContext({
    viewport: DESKTOP_VIEWPORT,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  const remoteContext = await browser.newContext({
    viewport: DESKTOP_VIEWPORT,
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });

  try {
    expect((await desktopContext.storageState()).origins).toEqual([]);
    expect((await remoteContext.storageState()).origins).toEqual([]);

    const desktopPage = await desktopContext.newPage();
    const remotePage = await remoteContext.newPage();
    const desktopMonitor = installTrafficMonitor(desktopPage);
    const remoteMonitor = installTrafficMonitor(remotePage);

    await seedFocusedDesktopLayout(desktopPage);
    await seedFocusedDesktopLayout(remotePage);

    // Real PIN unlock on localhost in the same page before remote use; never log PIN or cookie.
    const pin = await server.fetchRemotePin();
    await remotePage.goto(`${server.remoteOrigin}/remote-auth?return=%2F`, { waitUntil: "domcontentloaded" });
    await remotePage.locator("#pin").fill(pin);
    await Promise.all([
      remoteMonitor.waitForResponse(
        (res) => res.method === "POST" && res.pathname === "/api/remote-auth" && res.status === 200,
        { timeoutMs: 10_000, description: "POST /api/remote-auth" },
      ),
      remotePage.waitForURL(`${server.remoteOrigin}/`, { timeout: 15_000 }),
      remotePage.locator("#submit").click(),
    ]);
    const remoteCookies = await remoteContext.cookies(server.remoteOrigin);
    expect(
      remoteCookies.some((cookie) => cookie.name === "pi_remote_auth" && cookie.value.length > 0),
      "expected pi_remote_auth cookie on remoteOrigin",
    ).toBe(true);

    await desktopPage.goto(`${server.desktopOrigin}/`, { waitUntil: "domcontentloaded" });

    const waitReady = async (page, monitor, label) => {
      await Promise.all([
        monitor.waitForResponse(
          (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
          { timeoutMs: 15_000, description: `${label} initial GET /api/session-organization` },
        ),
        monitor.waitForResponse(
          (res) => res.method === "GET" && res.pathname === "/api/tabs/history" && res.status === 200,
          { timeoutMs: 15_000, description: `${label} initial GET /api/tabs/history` },
        ),
        ...(expectLiveStream
          ? [monitor.waitForResponse(
              (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200,
              { timeoutMs: 15_000, description: `${label} initial SSE /api/events` },
            )]
          : []),
      ]);
      await expect(page.locator("#tabBar .session-shelves")).toBeVisible({ timeout: 15_000 });
      await expect(shelfBody(page, "top")).toBeVisible({ timeout: 15_000 });
      await expect(shelfCount(page, "settled")).toHaveText(expectedSettledBadge(expectedSavedCount), { timeout: 15_000 });
      if (!expectLiveStream) {
        expect(
          monitor.requestsSince(0, (req) => req.pathname === "/api/events"),
          `${label} should not open /api/events with zero live tabs`,
        ).toEqual([]);
      }
    };

    await Promise.all([
      waitReady(desktopPage, desktopMonitor, "desktop"),
      waitReady(remotePage, remoteMonitor, "remote"),
    ]);

    return {
      desktopContext,
      remoteContext,
      desktopPage,
      remotePage,
      desktopMonitor,
      remoteMonitor,
      async close() {
        await Promise.allSettled([desktopContext.close(), remoteContext.close()]);
      },
    };
  } catch (error) {
    await Promise.allSettled([desktopContext.close(), remoteContext.close()]);
    throw error;
  }
}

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

async function waitForOrganizationPutAck(page, monitor, action) {
  const mark = monitor.mark();
  await action();
  const res = await monitor.waitForResponse(
    (entry) => entry.method === "PUT" && entry.pathname === "/api/session-organization",
    { after: mark, timeoutMs: 10_000, description: "PUT /api/session-organization" },
  );
  expect(res.status, "PUT /api/session-organization HTTP status").toBe(200);
  return res.at;
}

async function pinnedKeys(page) {
  return shelfBody(page, "top")
    .locator(".terminal-tab-pinned[data-sidebar-key]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.sidebarKey));
}

async function waitForTwoAnimationFrames(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

function assertNoUnintendedTraffic(monitor, afterMark, { label, privateMarkers = [] } = {}) {
  const reqs = monitor.requestsSince(afterMark);
  const historyReads = reqs.filter((req) => req.method === "GET" && req.pathname === "/api/tabs/history");
  expect(historyReads, `${label}: unexpected GET /api/tabs/history during sidebar edits`).toEqual([]);

  const disallowedPosts = reqs.filter((req) =>
    req.method === "POST"
    && /^\/api\/(tabs|tabs\/history|tabs\/reopen|prompt|new-session|switch-session)/.test(req.pathname),
  );
  expect(disallowedPosts, `${label}: unexpected session/tab/Pi POST during sidebar edits`).toEqual([]);

  const orgReqs = reqs.filter((req) => req.pathname === "/api/session-organization");
  for (const req of orgReqs) {
    const wire = `${req.search || ""}\n${req.postDataText || ""}`;
    for (const marker of privateMarkers) {
      expect(wire, `${label}: private draft marker leaked into organization request`).not.toContain(marker);
    }
    expect(wire, `${label}: draft identifier leaked into organization request`).not.toMatch(/"draftId"|"draftText"/);
  }
}

test("real live stream syncs Unsettle, ordered Pins, Unpin-to-top, and remote Settle within 2s while preserving client independence and privacy", async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 25, primingDelayMs: 250 });
  let clients = null;

  try {
    await server.startCold();
    await server.verifyLocalhostReachable();

    // Two live tabs let both desktop and remote keep active SSE streams while holding distinct selections.
    const initialTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs;
    expect(initialTabs).toHaveLength(1);
    const createdSecond = await apiJson(server.desktopOrigin, "/api/tabs", { cwd: server.fixture.projectCwd });
    const tab1 = initialTabs[0];
    const tab2 = createdSecond.tab;
    expect(tab2?.id && tab2.id !== tab1.id).toBeTruthy();

    const baselineTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }))
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(baselineTabs).toHaveLength(2);

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(25);
    const [s1, s2] = catalog.sessions;

    clients = await openDualDesktopClients(browser, server, {
      expectedSavedCount: 25,
      expectLiveStream: true,
    });
    const { desktopPage, remotePage, desktopMonitor, remoteMonitor } = clients;

    const DESKTOP_PRIVATE_TEXT = "PRIVATE_DESKTOP_COMPOSER_9182";
    const REMOTE_PRIVATE_TEXT = "PRIVATE_REMOTE_COMPOSER_7364";
    const REMOTE_STANDALONE_DRAFT_TEXT = "PRIVATE_REMOTE_DRAFT_4455";
    const privateMarkers = [DESKTOP_PRIVATE_TEXT, REMOTE_PRIVATE_TEXT, REMOTE_STANDALONE_DRAFT_TEXT];

    // Establish distinct local state on each client before shared edits begin:
    // desktop selects tab1 + expands Settled; remote creates a standalone local draft,
    // selects tab2 + keeps Settled collapsed.
    await rowControl(liveRow(desktopPage, tab1.id)).click();
    await expect(rowControl(liveRow(desktopPage, tab1.id))).toHaveAttribute("aria-selected", "true");
    await desktopPage.locator("#promptInput").fill(DESKTOP_PRIVATE_TEXT);
    await expandSettled(desktopPage);

    await remotePage.locator("#newTabButton").click();
    await remotePage.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await remotePage.locator("#promptInput").fill(REMOTE_STANDALONE_DRAFT_TEXT);
    // Leaving a typed blank draft saves it into this browser's local top list.
    await rowControl(liveRow(remotePage, tab2.id)).click();
    await expect(rowControl(liveRow(remotePage, tab2.id))).toHaveAttribute("aria-selected", "true");
    await expect(remotePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await remotePage.locator("#promptInput").fill(REMOTE_PRIVATE_TEXT);
    await remotePage.locator("#promptInput").focus();
    await expect(shelfToggle(remotePage, "settled")).toHaveAttribute("aria-expanded", "false");
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(0);

    // Wait briefly for tab2's SSE stream to finish connecting on remote before measuring convergence.
    await remoteMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/events" && res.status === 200 && res.search.includes(`tab=${encodeURIComponent(tab2.id)}`),
      { timeoutMs: 10_000, description: "remote SSE /api/events for tab2" },
    );

    const desktopMark = desktopMonitor.mark();
    const remoteMark = remoteMonitor.mark();
    const convergenceTimings = [];

    const recordConvergence = async (step, ackAt, waitOnPeer) => {
      await waitOnPeer();
      const elapsedMs = roundMs(performance.now() - ackAt);
      convergenceTimings.push({ step, elapsedMs });
      return elapsedMs;
    };

    // 1. Desktop Unsettles saved s1; remote converges within 2s without losing focus, selection, draft, or collapsed Settled.
    const ackUnsettleS1 = await waitForOrganizationPutAck(
      desktopPage,
      desktopMonitor,
      () => chooseMenuAction(desktopPage, savedRow(desktopPage, s1.path), "Unsettle"),
    );
    await expect(rowInSection(desktopPage, "top", s1.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "settled", s1.path)).toHaveCount(0);
    await expect(savedRow(desktopPage, s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(shelfCount(desktopPage, "settled")).toHaveText("24");

    await recordConvergence("desktop_unsettle_s1_to_remote", ackUnsettleS1, async () => {
      await expect(rowInSection(remotePage, "top", s1.path)).toHaveCount(1, { timeout: 5_000 });
      await expect(shelfCount(remotePage, "settled")).toHaveText("24", { timeout: 5_000 });
    });
    await expect(savedRow(remotePage, s1.path)).not.toHaveClass(/terminal-tab-pinned/);
    await expect(rowControl(liveRow(remotePage, tab2.id))).toHaveAttribute("aria-selected", "true");
    await expect(remotePage.locator("#promptInput")).toHaveValue(REMOTE_PRIVATE_TEXT);
    await expect(remotePage.locator("#promptInput")).toBeFocused();
    await expect(shelfToggle(remotePage, "settled")).toHaveAttribute("aria-expanded", "false");
    await expect(remotePage.locator("#tabBar [data-draft-id]")).toHaveCount(1);
    await expect(desktopPage.locator("#tabBar [data-draft-id]")).toHaveCount(0);

    // 2. Desktop Pins s1 (already at top) then Pins s2 (from Settled): newest pin first, unique across sections.
    const ackPinS1 = await waitForOrganizationPutAck(
      desktopPage,
      desktopMonitor,
      () => chooseMenuAction(desktopPage, savedRow(desktopPage, s1.path), "Pin"),
    );
    await recordConvergence("desktop_pin_s1_to_remote", ackPinS1, async () => {
      await expect(savedRow(remotePage, s1.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    });
    await expect(shelfCount(remotePage, "settled")).toHaveText("24");

    const ackPinS2 = await waitForOrganizationPutAck(
      desktopPage,
      desktopMonitor,
      () => chooseMenuAction(desktopPage, savedRow(desktopPage, s2.path), "Pin"),
    );
    await recordConvergence("desktop_pin_s2_to_remote", ackPinS2, async () => {
      await expect(savedRow(remotePage, s2.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
      await expect(shelfCount(remotePage, "settled")).toHaveText("23", { timeout: 5_000 });
    });

    const expectedPinOrder = [`saved:${s2.path}`, `saved:${s1.path}`];
    expect(await pinnedKeys(desktopPage)).toEqual(expectedPinOrder);
    expect(await pinnedKeys(remotePage)).toEqual(expectedPinOrder);
    for (const targetPage of [desktopPage, remotePage]) {
      await expect(savedRow(targetPage, s1.path)).toHaveCount(1);
      await expect(savedRow(targetPage, s2.path)).toHaveCount(1);
      await expect(rowInSection(targetPage, "settled", s1.path)).toHaveCount(0);
      await expect(rowInSection(targetPage, "settled", s2.path)).toHaveCount(0);
    }

    // 3. Establish desktop scroll + composer focus before remote edits.
    const desktopScrollTarget = await desktopPage.evaluate(() => {
      const candidates = [
        { selector: '#tabBar', node: document.getElementById("tabBar") },
        { selector: '[data-session-shelf-body="settled"]', node: document.querySelector('[data-session-shelf-body="settled"]') },
      ];
      for (const candidate of candidates) {
        if (!candidate.node) continue;
        const maxScroll = candidate.node.scrollHeight - candidate.node.clientHeight;
        if (maxScroll > 24) {
          const desired = Math.min(160, Math.floor(maxScroll / 2));
          candidate.node.scrollTop = desired;
          return { selector: candidate.selector, scrollTop: candidate.node.scrollTop, maxScroll };
        }
      }
      return null;
    });
    expect(desktopScrollTarget, "expected a scrollable desktop sidebar container with 25 expanded rows").not.toBeNull();
    expect(desktopScrollTarget.scrollTop).toBeGreaterThan(0);
    await desktopPage.locator("#promptInput").focus();
    await expect(desktopPage.locator("#promptInput")).toBeFocused();

    // 4. Remote Unpins s1 to reveal underlying top placement (stays in top, unpinned; s2 stays pinned).
    const ackUnpinS1 = await waitForOrganizationPutAck(
      remotePage,
      remoteMonitor,
      () => chooseMenuAction(remotePage, savedRow(remotePage, s1.path), "Unpin"),
    );
    await recordConvergence("remote_unpin_s1_to_desktop", ackUnpinS1, async () => {
      await expect(savedRow(desktopPage, s1.path)).not.toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    });
    for (const targetPage of [desktopPage, remotePage]) {
      await expect(rowInSection(targetPage, "top", s1.path)).toHaveCount(1);
      await expect(rowInSection(targetPage, "settled", s1.path)).toHaveCount(0);
      await expect(savedRow(targetPage, s1.path)).toHaveCount(1);
      expect(await pinnedKeys(targetPage)).toEqual([`saved:${s2.path}`]);
      await expect(shelfCount(targetPage, "settled")).toHaveText("23");
    }

    // Verify desktop independence: selection, composer text, focus, scroll position, and expansion.
    await expect(rowControl(liveRow(desktopPage, tab1.id))).toHaveAttribute("aria-selected", "true");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_PRIVATE_TEXT);
    await expect(desktopPage.locator("#promptInput")).toBeFocused();
    await expect(shelfToggle(desktopPage, "settled")).toHaveAttribute("aria-expanded", "true");
    const desktopScrollAfterUnpin = await desktopPage.evaluate((selector) => {
      const node = document.querySelector(selector);
      return node ? node.scrollTop : -1;
    }, desktopScrollTarget.selector);
    expect(Math.abs(desktopScrollAfterUnpin - desktopScrollTarget.scrollTop)).toBeLessThanOrEqual(2);

    // 5. Remote repins s1 (newest pin moves above s2), then Settles s1 (moving to Settled and clearing pin atomically).
    const ackRepinS1 = await waitForOrganizationPutAck(
      remotePage,
      remoteMonitor,
      () => chooseMenuAction(remotePage, savedRow(remotePage, s1.path), "Pin"),
    );
    await recordConvergence("remote_repin_s1_to_desktop", ackRepinS1, async () => {
      await expect(savedRow(desktopPage, s1.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    });
    expect(await pinnedKeys(desktopPage)).toEqual([`saved:${s1.path}`, `saved:${s2.path}`]);
    expect(await pinnedKeys(remotePage)).toEqual([`saved:${s1.path}`, `saved:${s2.path}`]);
    await expect(shelfCount(desktopPage, "settled")).toHaveText("23");
    await expect(shelfCount(remotePage, "settled")).toHaveText("23");

    const ackSettleS1 = await waitForOrganizationPutAck(
      remotePage,
      remoteMonitor,
      () => chooseMenuAction(remotePage, savedRow(remotePage, s1.path), "Settle"),
    );
    await recordConvergence("remote_settle_s1_to_desktop", ackSettleS1, async () => {
      await expect(rowInSection(desktopPage, "settled", s1.path)).toHaveCount(1, { timeout: 5_000 });
      await expect(shelfCount(desktopPage, "settled")).toHaveText("24", { timeout: 5_000 });
    });
    await expandSettled(remotePage);
    for (const targetPage of [desktopPage, remotePage]) {
      await expect(rowInSection(targetPage, "top", s1.path)).toHaveCount(0);
      await expect(rowInSection(targetPage, "settled", s1.path)).toHaveCount(1);
      await expect(savedRow(targetPage, s1.path)).not.toHaveClass(/terminal-tab-pinned/);
      await expect(savedRow(targetPage, s1.path)).toHaveCount(1);
      expect(await pinnedKeys(targetPage)).toEqual([`saved:${s2.path}`]);
      await expect(shelfCount(targetPage, "settled")).toHaveText("24");
    }

    // Desktop selection, focus, draft text, and scroll remained undisturbed across all remote edits.
    await expect(rowControl(liveRow(desktopPage, tab1.id))).toHaveAttribute("aria-selected", "true");
    await expect(desktopPage.locator("#promptInput")).toHaveValue(DESKTOP_PRIVATE_TEXT);
    await expect(desktopPage.locator("#promptInput")).toBeFocused();
    const desktopScrollFinal = await desktopPage.evaluate((selector) => {
      const node = document.querySelector(selector);
      return node ? node.scrollTop : -1;
    }, desktopScrollTarget.selector);
    expect(Math.abs(desktopScrollFinal - desktopScrollTarget.scrollTop)).toBeLessThanOrEqual(2);

    const summary = {
      convergenceTimings,
      maxConvergenceMs: Math.max(...convergenceTimings.map((item) => item.elapsedMs)),
      desktopScrollBefore: desktopScrollTarget.scrollTop,
      desktopScrollAfter: desktopScrollFinal,
    };
    await testInfo.attach("live-stream-sync-timings.json", {
      body: JSON.stringify(summary, null, 2),
      contentType: "application/json",
    });
    console.log(`[sidebar-sync:live] ${JSON.stringify(summary)}`);

    for (const item of convergenceTimings) {
      expect(
        item.elapsedMs,
        `${item.step} converged in ${item.elapsedMs} ms (limit ${STREAM_CONVERGENCE_LIMIT_MS} ms)`,
      ).toBeLessThanOrEqual(STREAM_CONVERGENCE_LIMIT_MS);
    }

    assertNoUnintendedTraffic(desktopMonitor, desktopMark, { label: "desktop", privateMarkers });
    assertNoUnintendedTraffic(remoteMonitor, remoteMark, { label: "remote", privateMarkers });

    const finalTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }))
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(finalTabs, "sidebar organization edits must not launch or replace Pi tabs").toEqual(baselineTabs);
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});

test("live stream conflict requires latest state and explicit retry without auto-replay, and lost ack recognizes convergence", async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 10, primingDelayMs: 250 });
  let clients = null;

  try {
    await server.startCold();
    await server.verifyLocalhostReachable();

    const baselineTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }));
    expect(baselineTabs).toHaveLength(1);

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(10);
    const [sConflict, sLostAck] = catalog.sessions;

    clients = await openDualDesktopClients(browser, server, {
      expectedSavedCount: 10,
      expectLiveStream: true,
    });
    const { desktopPage, remotePage, desktopMonitor, remoteMonitor } = clients;
    await expandSettled(desktopPage);
    await expandSettled(remotePage);

    const desktopMark = desktopMonitor.mark();
    const remoteMark = remoteMonitor.mark();

    // Seed sConflict at top (revision 1) on both clients.
    const ackSeed = await waitForOrganizationPutAck(
      desktopPage,
      desktopMonitor,
      () => chooseMenuAction(desktopPage, savedRow(desktopPage, sConflict.path), "Unsettle"),
    );
    await expect(rowInSection(remotePage, "top", sConflict.path)).toHaveCount(1, { timeout: 5_000 });
    const seedConvergeMs = roundMs(performance.now() - ackSeed);

    // --- Conflict: hold desktop's stale Pin PUT while remote commits Settle on the same target ---
    let releaseStalePut;
    const stalePutHeld = new Promise((resolve) => {
      releaseStalePut = resolve;
    });
    let resolveCapturedStalePut;
    const capturedStalePut = new Promise((resolve) => {
      resolveCapturedStalePut = resolve;
    });
    let resolveStalePutHandled;
    const stalePutHandled = new Promise((resolve) => {
      resolveStalePutHandled = resolve;
    });
    let stalePutIntercepted = false;

    const stalePutRoute = async (route) => {
      if (route.request().method() === "PUT" && !stalePutIntercepted) {
        stalePutIntercepted = true;
        resolveCapturedStalePut(route.request().postDataJSON());
        await stalePutHeld;
        await route.continue();
        resolveStalePutHandled();
        return;
      }
      await route.continue();
    };
    await desktopPage.route("**/api/session-organization", stalePutRoute);

    await chooseMenuAction(desktopPage, savedRow(desktopPage, sConflict.path), "Pin");
    const stalePutBody = await capturedStalePut;
    expect(stalePutBody?.actions).toHaveLength(1);
    expect(stalePutBody.actions[0].action).toBe("pin");
    expect(stalePutBody.actions[0].expectedRevision).toBe(1);

    // Remote commits Settle on the same target while desktop's Pin is held in flight.
    await waitForOrganizationPutAck(
      remotePage,
      remoteMonitor,
      () => chooseMenuAction(remotePage, savedRow(remotePage, sConflict.path), "Settle"),
    );
    await expect(rowInSection(remotePage, "settled", sConflict.path)).toHaveCount(1);

    const beforeConflictReleaseMark = desktopMonitor.mark();
    releaseStalePut();
    await stalePutHandled;
    await desktopPage.unroute("**/api/session-organization", stalePutRoute);

    const conflictResponse = await desktopMonitor.waitForResponse(
      (res) => res.method === "PUT" && res.pathname === "/api/session-organization",
      { after: beforeConflictReleaseMark, timeoutMs: 10_000, description: "409 conflict PUT response" },
    );
    expect(conflictResponse.status).toBe(409);

    // Desktop must display the latest server state (Settled, unpinned) and an explicit Retry button.
    await expect(rowInSection(desktopPage, "settled", sConflict.path)).toHaveCount(1);
    await expect(rowInSection(desktopPage, "top", sConflict.path)).toHaveCount(0);
    await expect(savedRow(desktopPage, sConflict.path)).not.toHaveClass(/terminal-tab-pinned/);

    const conflictNotice = desktopPage.locator(".sidebar-organization-notice-conflict");
    await expect(conflictNotice).toHaveCount(1);
    await expect(conflictNotice).toContainText(sConflict.title);
    await expect(conflictNotice).toContainText("Settled");
    const retryButton = conflictNotice.locator("[data-conflict-retry]");
    await expect(retryButton).toBeVisible();
    await expect(retryButton).toHaveText("Retry Pin");

    // Verify no automatic replay PUT occurs before the user explicitly clicks Retry.
    await waitForTwoAnimationFrames(desktopPage);
    await delay(800);
    const autoReplayPuts = desktopMonitor.requestsSince(
      beforeConflictReleaseMark,
      (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
    );
    expect(autoReplayPuts, "conflict must never auto-replay a PUT before explicit retry").toEqual([]);

    // Explicit Retry submits a fresh PUT with latest expectedRevision=2 and converges on remote.
    const retryMark = desktopMonitor.mark();
    const ackRetry = await waitForOrganizationPutAck(
      desktopPage,
      desktopMonitor,
      () => retryButton.click(),
    );
    const retryRequests = desktopMonitor.requestsSince(
      retryMark,
      (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
    );
    expect(retryRequests).toHaveLength(1);
    const retryBody = JSON.parse(retryRequests[0].postDataText);
    expect(retryBody.actions[0].action).toBe("pin");
    expect(retryBody.actions[0].expectedRevision).toBe(2);

    await expect(conflictNotice).toHaveCount(0);
    await expect(savedRow(desktopPage, sConflict.path)).toHaveClass(/terminal-tab-pinned/);
    await expect(savedRow(remotePage, sConflict.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    const retryConvergeMs = roundMs(performance.now() - ackRetry);

    // --- Lost ack: server commits Pin on sLostAck, then network drops the response before desktop sees it ---
    let resolveCommittedInfo;
    const committedInfoPromise = new Promise((resolve, reject) => {
      resolveCommittedInfo = { resolve, reject };
    });
    let resolveLostAckHandled;
    const lostAckHandled = new Promise((resolve) => {
      resolveLostAckHandled = resolve;
    });
    let lostAckIntercepted = false;

    const lostAckRoute = async (route) => {
      if (route.request().method() === "PUT" && !lostAckIntercepted) {
        lostAckIntercepted = true;
        try {
          const upstream = await route.fetch();
          const upstreamStatus = upstream.status();
          const upstreamJson = await upstream.json();
          const committedAt = performance.now();
          resolveCommittedInfo.resolve({ upstreamStatus, upstreamJson, committedAt });
        } catch (error) {
          resolveCommittedInfo.reject(error);
        }
        await route.abort("failed");
        resolveLostAckHandled();
        return;
      }
      await route.continue();
    };
    await desktopPage.route("**/api/session-organization", lostAckRoute);

    const beforeLostAckMark = desktopMonitor.mark();
    await chooseMenuAction(desktopPage, savedRow(desktopPage, sLostAck.path), "Pin");
    const { upstreamStatus, upstreamJson, committedAt } = await committedInfoPromise;
    await lostAckHandled;
    await desktopPage.unroute("**/api/session-organization", lostAckRoute);

    expect(upstreamStatus).toBe(200);
    expect(upstreamJson?.ok).toBe(true);
    const committedRecord = upstreamJson?.data?.results?.[0]?.record;
    expect(committedRecord?.pinOrder).toBeGreaterThan(0);
    expect(committedRecord?.revision).toBeGreaterThan(0);

    // Desktop reconciles via authoritative GET without replaying PUT or creating a conflict notice.
    await desktopMonitor.waitForResponse(
      (res) => res.method === "GET" && res.pathname === "/api/session-organization" && res.status === 200,
      { after: beforeLostAckMark, timeoutMs: 10_000, description: "uncertain_ack recovery GET /api/session-organization" },
    );
    await expect(savedRow(remotePage, sLostAck.path)).toHaveClass(/terminal-tab-pinned/, { timeout: 5_000 });
    const lostAckConvergeMs = roundMs(performance.now() - committedAt);

    await waitForTwoAnimationFrames(desktopPage);
    await delay(500);

    const lostAckPuts = desktopMonitor.requestsSince(
      beforeLostAckMark,
      (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
    );
    expect(lostAckPuts, "lost ack after server commit must recognize convergence without replaying PUT").toHaveLength(1);
    await expect(conflictNotice).toHaveCount(0);

    const expectedFinalPins = [`saved:${sLostAck.path}`, `saved:${sConflict.path}`];
    expect(await pinnedKeys(desktopPage)).toEqual(expectedFinalPins);
    expect(await pinnedKeys(remotePage)).toEqual(expectedFinalPins);

    // Confirm on the server that sLostAck kept its exact original revision and pinOrder (no replay or reordering).
    const serverSnapshot = await apiJson(server.desktopOrigin, "/api/session-organization");
    const serverLostAckRecord = serverSnapshot.records.find(
      (rec) => rec.kind === "saved" && rec.sessionId === sLostAck.id && rec.path === sLostAck.path,
    );
    expect(serverLostAckRecord?.revision).toBe(committedRecord.revision);
    expect(serverLostAckRecord?.pinOrder).toBe(committedRecord.pinOrder);

    const summary = {
      seedConvergeMs,
      retryConvergeMs,
      lostAckConvergeMs,
      committedRevision: committedRecord.revision,
      committedPinOrder: committedRecord.pinOrder,
    };
    await testInfo.attach("conflict-and-lost-ack-timings.json", {
      body: JSON.stringify(summary, null, 2),
      contentType: "application/json",
    });
    console.log(`[sidebar-sync:conflict-lost-ack] ${JSON.stringify(summary)}`);

    expect(seedConvergeMs).toBeLessThanOrEqual(STREAM_CONVERGENCE_LIMIT_MS);
    expect(retryConvergeMs).toBeLessThanOrEqual(STREAM_CONVERGENCE_LIMIT_MS);
    expect(lostAckConvergeMs).toBeLessThanOrEqual(STREAM_CONVERGENCE_LIMIT_MS);

    assertNoUnintendedTraffic(desktopMonitor, desktopMark, { label: "desktop" });
    assertNoUnintendedTraffic(remoteMonitor, remoteMark, { label: "remote" });

    const finalTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs
      .map((tab) => ({ id: tab.id, createdAt: tab.createdAt }));
    expect(finalTabs).toEqual(baselineTabs);
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});

test("zero-live draft fallback moves 10 visible rows locally within 100ms on 2,000 sessions with 2s-held writes and converges on 15s watcher without redundant polls", async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const server = await createDisposablePerfServer({ sessionCount: 2000, primingDelayMs: 250 });
  let clients = null;

  try {
    await server.startCold();
    await server.verifyLocalhostReachable();

    // Close the default live tab so both browsers operate in zero-live / draft fallback mode.
    const initialTabs = (await apiJson(server.desktopOrigin, "/api/tabs")).tabs;
    if (initialTabs.length > 0) {
      await apiJson(server.desktopOrigin, "/api/tabs/close", {
        ids: initialTabs.map((tab) => tab.id),
        allowEmpty: true,
      });
    }
    expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);

    const catalog = await apiJson(server.desktopOrigin, "/api/tabs/history");
    expect(catalog.sessions).toHaveLength(2000);
    const targets = catalog.sessions.slice(0, 10);

    clients = await openDualDesktopClients(browser, server, {
      expectedSavedCount: 2000,
      expectLiveStream: false,
    });
    const { desktopPage, remotePage, desktopMonitor, remoteMonitor } = clients;

    await expandSettled(desktopPage);
    await expandSettled(remotePage);
    for (const target of targets) {
      await expect(rowInSection(desktopPage, "settled", target.path)).toHaveCount(1);
      await expect(rowInSection(remotePage, "settled", target.path)).toHaveCount(1);
    }

    // Install in-page click-to-DOM-and-render timing instrumentation excluding Playwright transport.
    await desktopPage.evaluate(() => {
      const tabBar = document.getElementById("tabBar");
      const results = [];
      const pending = new Map();

      const isMovedToTop = (targetPath) => {
        const inTop = document.querySelector(
          `[data-session-shelf-body="top"] [data-saved-session=${JSON.stringify(targetPath)}]`,
        );
        const inSettled = document.querySelector(
          `[data-session-shelf-body="settled"] [data-saved-session=${JSON.stringify(targetPath)}]`,
        );
        return Boolean(inTop && !inSettled);
      };

      const completeDomPhase = (entry, domAt) => {
        if (entry.domAt !== null) return;
        entry.domAt = domAt;
        entry.domMs = +(domAt - entry.clickAt).toFixed(2);
        requestAnimationFrame(() => {
          const movedNode = document.querySelector(
            `[data-session-shelf-body="top"] [data-saved-session=${JSON.stringify(entry.path)}]`,
          );
          // Reading layout inside rAF forces style + layout recalc before timestamping render completion.
          const rect = movedNode ? movedNode.getBoundingClientRect() : null;
          const renderAt = performance.now();
          entry.visibleAfterRender = Boolean(rect && rect.width > 0 && rect.height > 0);
          entry.renderMs = +(renderAt - entry.clickAt).toFixed(2);
          requestAnimationFrame(() => {
            const paintedAt = performance.now();
            entry.paintedMs = +(paintedAt - entry.clickAt).toFixed(2);
            entry.done = true;
            pending.delete(entry.path);
          });
        });
      };

      const checkPending = () => {
        const now = performance.now();
        for (const entry of pending.values()) {
          if (entry.domAt === null && isMovedToTop(entry.path)) {
            completeDomPhase(entry, now);
          }
        }
      };

      const observer = new MutationObserver(checkPending);
      if (tabBar) observer.observe(tabBar, { childList: true, subtree: true });

      document.addEventListener("click", (event) => {
        const button = event.target instanceof Element ? event.target.closest("[data-saved-unsettle]") : null;
        if (!button) return;
        const targetPath = button.dataset.savedUnsettle;
        if (!targetPath) return;
        const entry = {
          path: targetPath,
          clickAt: performance.now(),
          domAt: null,
          domMs: null,
          renderMs: null,
          paintedMs: null,
          visibleAfterRender: false,
          done: false,
        };
        results.push(entry);
        pending.set(targetPath, entry);
        queueMicrotask(checkPending);
      }, true);

      window.__sidebarMoveMetrics = { results };
    });

    const desktopPhaseMark = desktopMonitor.mark();
    const remotePhaseMark = remoteMonitor.mark();

    let startedPuts = 0;
    let ackedPuts = 0;
    let lastCommitAckAt = 0;
    const heldPutPromises = [];

    const holdPutRoute = async (route) => {
      if (route.request().method() !== "PUT") {
        await route.continue();
        return;
      }
      startedPuts += 1;
      const held = (async () => {
        await delay(WRITE_HOLD_MS);
        await route.continue().catch(() => {});
      })();
      heldPutPromises.push(held);
      await held;
    };
    await desktopPage.route("**/api/session-organization", holdPutRoute);

    // Track PUT completions cleanly as they arrive after the 2s hold.
    const onDesktopResponse = (response) => {
      let parsed;
      try {
        parsed = new URL(response.url());
      } catch {
        return;
      }
      if (response.request().method() === "PUT" && parsed.pathname === "/api/session-organization") {
        ackedPuts += 1;
        lastCommitAckAt = performance.now();
      }
    };
    desktopPage.on("response", onDesktopResponse);

    try {
      for (let i = 0; i < targets.length; i += 1) {
        const target = targets[i];
        const button = shelfBody(desktopPage, "settled").locator(`[data-saved-unsettle=${JSON.stringify(target.path)}]`);
        await expect(button).toBeVisible();
        await button.click();
        await desktopPage.waitForFunction(
          (index) => Boolean(window.__sidebarMoveMetrics?.results?.[index]?.done),
          i,
          { timeout: 5_000 },
        );
      }

      const localDoneSnapshot = {
        startedPutsAtLocalDone: startedPuts,
        ackedPutsAtLocalDone: ackedPuts,
      };
      const moveMetrics = await desktopPage.evaluate(() => window.__sidebarMoveMetrics.results);

      // Wait for all 10 held PUTs to release and commit on the server.
      await Promise.all(heldPutPromises);
      await expect.poll(() => ackedPuts, { timeout: 15_000 }).toBe(targets.length);
      const commitDoneAt = lastCommitAckAt || performance.now();

      await desktopPage.unroute("**/api/session-organization", holdPutRoute);
      desktopPage.off("response", onDesktopResponse);

      const desktopPutResponses = desktopMonitor.responsesSince(
        desktopPhaseMark,
        (res) => res.method === "PUT" && res.pathname === "/api/session-organization",
      );
      expect(desktopPutResponses).toHaveLength(targets.length);
      for (const res of desktopPutResponses) {
        expect(res.status).toBe(200);
      }

      // Wait for remote peer (zero-live 15s watcher) to show all 10 moved rows at top.
      await expect(
        shelfBody(remotePage, "top").locator("[data-saved-session]"),
      ).toHaveCount(targets.length, { timeout: 22_000 });
      const peerConvergedAt = performance.now();
      const peerConvergenceMs = roundMs(peerConvergedAt - commitDoneAt);

      for (const target of targets) {
        await expect(rowInSection(remotePage, "top", target.path)).toHaveCount(1);
        await expect(rowInSection(remotePage, "settled", target.path)).toHaveCount(0);
      }

      // Observe one full steady-state 15s watcher cycle on remote after convergence:
      // expect the next GET /api/tabs tick after ~15s, with zero redundant org or history polls.
      const remoteTabsBeforeSteady = remoteMonitor.responsesSince(
        remotePhaseMark,
        (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
      );
      const lastConvergenceTabsTickAt = remoteTabsBeforeSteady.at(-1)?.at ?? peerConvergedAt;
      const steadyMark = remoteMonitor.mark();
      const nextSteadyTabsTick = await remoteMonitor.waitForResponse(
        (res) => res.method === "GET" && res.pathname === "/api/tabs" && res.status === 200,
        { after: steadyMark, timeoutMs: 20_000, description: "remote steady-state 15s GET /api/tabs tick" },
      );
      await waitForTwoAnimationFrames(remotePage);
      await delay(300);

      const steadyTabsIntervalMs = roundMs(nextSteadyTabsTick.at - lastConvergenceTabsTickAt);
      const steadyOrgReads = remoteMonitor.requestsSince(
        steadyMark,
        (req) => req.method === "GET" && req.pathname === "/api/session-organization",
      );
      const steadyHistoryReads = remoteMonitor.requestsSince(
        steadyMark,
        (req) => req.method === "GET" && req.pathname === "/api/tabs/history",
      );

      const remoteConvergenceOrgReads = remoteMonitor.requestsSince(
        remotePhaseMark,
        (req) => req.method === "GET" && req.pathname === "/api/session-organization",
      );
      const remoteAllTabsPolls = remoteMonitor.requestsSince(
        remotePhaseMark,
        (req) => req.method === "GET" && req.pathname === "/api/tabs",
      );
      const desktopPutRequests = desktopMonitor.requestsSince(
        desktopPhaseMark,
        (req) => req.method === "PUT" && req.pathname === "/api/session-organization",
      );

      const evidence = {
        sessionCount: 2000,
        writeHoldMs: WRITE_HOLD_MS,
        ...localDoneSnapshot,
        domTiming: summarizeTiming(moveMetrics.map((m) => m.domMs)),
        renderTiming: summarizeTiming(moveMetrics.map((m) => m.renderMs)),
        paintedTiming: summarizeTiming(moveMetrics.map((m) => m.paintedMs)),
        perRow: moveMetrics.map((m, idx) => ({
          index: idx + 1,
          domMs: m.domMs,
          renderMs: m.renderMs,
          paintedMs: m.paintedMs,
          visibleAfterRender: m.visibleAfterRender,
        })),
        peerConvergenceMs,
        steadyTabsIntervalMs,
        counts: {
          desktopPuts: desktopPutRequests.length,
          remoteTabsPolls: remoteAllTabsPolls.length,
          remoteOrgReadsTotal: remoteConvergenceOrgReads.length,
          remoteSteadyOrgReads: steadyOrgReads.length,
          remoteSteadyHistoryReads: steadyHistoryReads.length,
        },
      };

      // Preserve complete timing and traffic evidence even if any gate fails below.
      await testInfo.attach("zero-live-fallback-evidence.json", {
        body: JSON.stringify(evidence, null, 2),
        contentType: "application/json",
      });
      console.log(`[sidebar-sync:zero-live] ${JSON.stringify(evidence)}`);

      expect(localDoneSnapshot.startedPutsAtLocalDone, "expected all 10 PUTs to be issued").toBe(targets.length);
      expect(localDoneSnapshot.ackedPutsAtLocalDone, "all 10 local moves must finish before any 2s-held PUT acks").toBe(0);
      expect(moveMetrics).toHaveLength(targets.length);
      for (const item of evidence.perRow) {
        expect(item.visibleAfterRender, `row #${item.index} must be visibly rendered in top`).toBe(true);
        expect(
          item.renderMs,
          `row #${item.index} click-to-render (${item.renderMs} ms) exceeded ${LOCAL_MOVE_LIMIT_MS} ms`,
        ).toBeLessThanOrEqual(LOCAL_MOVE_LIMIT_MS);
        expect(
          item.paintedMs,
          `row #${item.index} click-to-paint (${item.paintedMs} ms) exceeded ${LOCAL_MOVE_LIMIT_MS} ms`,
        ).toBeLessThanOrEqual(LOCAL_MOVE_LIMIT_MS);
      }

      expect(
        peerConvergenceMs,
        `zero-live peer convergence (${peerConvergenceMs} ms) exceeded ${WATCHER_CONVERGENCE_LIMIT_MS} ms`,
      ).toBeLessThanOrEqual(WATCHER_CONVERGENCE_LIMIT_MS);

      expect(
        steadyTabsIntervalMs,
        `steady-state watcher interval (${steadyTabsIntervalMs} ms) was shorter than ${WATCHER_MIN_STEADY_INTERVAL_MS} ms (redundant poll)`,
      ).toBeGreaterThanOrEqual(WATCHER_MIN_STEADY_INTERVAL_MS);
      expect(steadyOrgReads, "unchanged steady-state GET /api/tabs must not trigger redundant GET /api/session-organization").toEqual([]);
      expect(steadyHistoryReads, "unchanged steady-state GET /api/tabs must not trigger GET /api/tabs/history").toEqual([]);
      expect(remoteConvergenceOrgReads.length, "remote org reads should be bounded").toBeGreaterThanOrEqual(1);
      expect(remoteConvergenceOrgReads.length, "remote org reads should be bounded").toBeLessThanOrEqual(3);
      expect(remoteAllTabsPolls.length, "remote GET /api/tabs polls should be bounded").toBeLessThanOrEqual(4);
      expect(desktopPutRequests.length, "desktop should send exactly 10 PUTs for 10 row moves").toBe(targets.length);

      assertNoUnintendedTraffic(desktopMonitor, desktopPhaseMark, { label: "desktop-zero-live" });
      assertNoUnintendedTraffic(remoteMonitor, remotePhaseMark, { label: "remote-zero-live" });
      expect(desktopMonitor.requestsSince(0, (req) => req.pathname === "/api/events")).toEqual([]);
      expect(remoteMonitor.requestsSince(0, (req) => req.pathname === "/api/events")).toEqual([]);
      expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs, "zero-live moves must never launch Pi").toEqual([]);
    } finally {
      desktopPage.off("response", onDesktopResponse);
      await desktopPage.unroute("**/api/session-organization", holdPutRoute).catch(() => {});
    }
  } finally {
    if (clients) await clients.close();
    await server.close();
  }
});
