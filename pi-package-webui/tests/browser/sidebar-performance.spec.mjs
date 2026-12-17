import { performance } from "node:perf_hooks";
import { expect, newReturningContext, test } from "./returning-browser-fixture.mjs";
import {
  AUTHORITATIVE_FAKE_PI_MARKER,
  HISTORY_PAGE_SIZE,
  LOOPBACK_REMOTE_LIMITATION,
  SESSION_SELECTOR_LIMIT,
  SIDEBAR_PERF_OPT_IN_ENV,
  assertHistoryCatalogPayload,
  assertProvisionalPaintBoundary,
  assertResumePickerPayload,
  createApiRecorderCore,
  createDisposablePerfServer,
  expectedSettledBadge,
  isResumedTabAuthoritativeResponse,
  parsePerfConfig,
  roundMs,
  summarizeTiming,
} from "./sidebar-performance-fixture.mjs";

const perfConfig = parsePerfConfig();

test.use({
  video: "off",
  trace: "off",
  screenshot: "only-on-failure",
  serviceWorkers: "block",
  reducedMotion: "reduce",
  ...(process.env.PI_WEBUI_TEST_CHROMIUM
    ? { launchOptions: { executablePath: process.env.PI_WEBUI_TEST_CHROMIUM } }
    : {}),
});

/**
 * Records completed `/api/*` HTTP responses with monotonic sequence markers so
 * reconnect and resume assertions cannot accidentally match pre-action traffic.
 * Metadata is stored synchronously on `response` (independent of async JSON
 * body parsing) so paint-boundary checks avoid body-parsing races.
 */
function installApiRecorder(page) {
  const recorder = createApiRecorderCore();

  const interestingPaths = new Set([
    "/api/tabs",
    "/api/tabs/history",
    "/api/sessions",
    "/api/switch-session",
    "/api/commands",
    "/api/state",
    "/api/messages",
    "/api/remote-auth",
  ]);

  page.on("response", (response) => {
    let parsedUrl;
    try {
      parsedUrl = new URL(response.url());
    } catch {
      return;
    }
    if (!interestingPaths.has(parsedUrl.pathname)) return;
    recorder.recordResponse({
      pathname: parsedUrl.pathname,
      method: response.request().method(),
      status: response.status(),
      tabParam: parsedUrl.searchParams.get("tab") || "",
      receivedAt: performance.now(),
      payloadPromise: response.json(),
    });
  });

  return recorder;
}

async function seedPerfContext(context) {
  await context.addInitScript(() => {
    if (!localStorage.getItem("pi-webui-shell-preferences-v1")) {
      localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({
        v: 1,
        desktopLayout: "focused",
        navigation: "left",
      }));
    }
    if (!localStorage.getItem("pi-webui-session-shelves-v1")) {
      localStorage.setItem("pi-webui-session-shelves-v1", JSON.stringify({
        v: 1,
        settled: [],
        expanded: { inbox: true, working: true, settled: true },
      }));
    }
    const origFetch = window.fetch.bind(window);
    window.__sidebarPerfFetchLog = [];
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
      const t0 = performance.now();
      const response = await origFetch(input, init);
      const t1 = performance.now();
      try {
        const parsed = new URL(url, window.location.href);
        if (parsed.pathname.startsWith("/api/")) {
          window.__sidebarPerfFetchLog.push({
            method,
            pathname: parsed.pathname,
            tabParam: parsed.searchParams.get("tab") || "",
            status: response.status,
            durationMs: +(t1 - t0).toFixed(1),
            endMs: +t1.toFixed(1),
          });
        }
      } catch {
        // Ignore non-parseable URLs.
      }
      return response;
    };
  });
}

async function waitForTwoAnimationFrames(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function latestFetchDuration(page, pathname, method = "GET") {
  return page.evaluate(({ targetPath, targetMethod }) => {
    const log = Array.isArray(window.__sidebarPerfFetchLog) ? window.__sidebarPerfFetchLog : [];
    for (let i = log.length - 1; i >= 0; i -= 1) {
      if (log[i].pathname === targetPath && log[i].method === targetMethod && log[i].status === 200) {
        return log[i].durationMs;
      }
    }
    return null;
  }, { targetPath: pathname, targetMethod: method });
}

async function waitForSidebarSavedRowsUsable(page, { expectedCount, expectedTop, timeoutMs = 30_000 }) {
  const settledToggle = page.locator('[data-session-shelf-toggle="settled"]');
  const settledCount = settledToggle.locator(".session-shelf-count");
  const settledBody = page.locator('[data-session-shelf-body="settled"]');
  const savedRows = settledBody.locator("[data-saved-session]");
  const moreButton = settledBody.locator('[data-history-more="true"]');

  await expect(page.locator("#tabBar .session-shelves")).toBeVisible({ timeout: timeoutMs });
  await expect(settledToggle).toBeVisible({ timeout: timeoutMs });
  if ((await settledToggle.getAttribute("aria-expanded")) !== "true") {
    await settledToggle.click();
  }
  await expect(settledToggle).toHaveAttribute("aria-expanded", "true", { timeout: timeoutMs });
  await expect(settledCount).toHaveText(expectedSettledBadge(expectedCount), { timeout: timeoutMs });
  await expect(settledToggle).not.toContainText("…");
  await expect(settledToggle).not.toContainText("!");
  await expect(settledBody).toBeVisible({ timeout: timeoutMs });
  await expect(savedRows).toHaveCount(Math.min(HISTORY_PAGE_SIZE, expectedCount), { timeout: timeoutMs });
  await expect(moreButton).toHaveCount(expectedCount > HISTORY_PAGE_SIZE ? 1 : 0, { timeout: timeoutMs });
  if (expectedCount > HISTORY_PAGE_SIZE) {
    await expect(moreButton).toBeVisible({ timeout: timeoutMs });
  }

  const firstRow = savedRows.first();
  await expect(firstRow).toBeVisible({ timeout: timeoutMs });
  await expect(firstRow).toBeEnabled({ timeout: timeoutMs });
  await expect(firstRow).toHaveAttribute("data-saved-session", expectedTop.path, { timeout: timeoutMs });
  await expect(firstRow).toContainText(expectedTop.title, { timeout: timeoutMs });
  await waitForTwoAnimationFrames(page);
}

async function openPhoneResumePickerToUsableRows(
  page,
  recorder,
  { afterMark, expectedCount, expectedProjectCwd, expectedTop, timeoutMs = 30_000, stage = "phone /remote GET /api/sessions" },
) {
  const actionsPanel = page.locator("#composerActionsPanel");
  if (await actionsPanel.isHidden()) {
    await page.locator("#composerActionsButton").click();
    await expect(actionsPanel).toBeVisible({ timeout: timeoutMs });
  }
  await page.locator("#optionsMenuButton").click();
  await expect(page.locator("#optionsSessionSubmenuButton")).toBeVisible({ timeout: timeoutMs });
  await page.locator("#optionsSessionSubmenuButton").click();
  await expect(page.locator("#optionsResumeButton")).toBeVisible({ timeout: timeoutMs });
  await page.locator("#optionsResumeButton").click();

  const sessionsRes = await recorder.waitFor(
    (entry) => entry.pathname === "/api/sessions" && entry.method === "GET" && entry.status === 200,
    { after: afterMark, timeoutMs, description: "GET /api/sessions (phone /resume picker)" },
  );

  const pickerCheck = assertResumePickerPayload(sessionsRes.payload, {
    expectedCount,
    expectedProjectCwd,
    expectedTop,
    limit: SESSION_SELECTOR_LIMIT,
    stage,
  });

  const dialog = page.locator("#nativeCommandDialog");
  const options = page.locator('#nativeSelectorList [role="option"].native-selector-item');
  await expect(dialog).toBeVisible({ timeout: timeoutMs });
  await expect(options).toHaveCount(pickerCheck.expectedPickerCount, { timeout: timeoutMs });
  const firstOption = options.first();
  await expect(firstOption).toBeVisible({ timeout: timeoutMs });
  await expect(firstOption).toBeEnabled({ timeout: timeoutMs });
  await expect(firstOption).toContainText(expectedTop.title, { timeout: timeoutMs });
  await waitForTwoAnimationFrames(page);

  return pickerCheck;
}

async function verifyPhoneRemoteFullHistory(
  phoneContext,
  remoteOrigin,
  { expectedBootIdentity, expectedCount, expectedProjectCwd, expectedTop, requiredIds, stage, timeoutMs = 30_000 },
) {
  const response = await phoneContext.request.get(`${remoteOrigin}/api/tabs/history`, { timeout: timeoutMs });
  expect(response.status(), `${stage}: expected HTTP 200 from GET /api/tabs/history`).toBe(200);
  const payload = await response.json();
  return assertHistoryCatalogPayload(payload, {
    expectedBootIdentity,
    expectedCount,
    expectedProjectCwd,
    expectedTop,
    requiredIds,
    stage,
  });
}

async function closePhoneResumePickerIfOpen(page) {
  const dialog = page.locator("#nativeCommandDialog");
  if (await dialog.isVisible()) {
    await page.locator("#nativeCommandActions").getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
  }
}

async function measureResumeProvisionalAndReconcile(
  page,
  recorder,
  { target, primingDelayMs, triggerResume, expectedResumePath, expectDialogClosed = false, timeoutMs = 30_000 },
) {
  const resumeMark = recorder.mark();
  const fetchLogMark = await page.evaluate(() => (Array.isArray(window.__sidebarPerfFetchLog) ? window.__sidebarPerfFetchLog.length : 0));
  const t0 = performance.now();
  await triggerResume();

  const resumeRes = await recorder.waitFor(
    (entry) => entry.pathname === expectedResumePath && entry.method === "POST" && entry.status === 200,
    { after: resumeMark, timeoutMs, description: `POST ${expectedResumePath} (Resume click)` },
  );

  const resumedTabId = resumeRes.payload?.data?.tab?.id;
  const snapshotMessages = resumeRes.payload?.data?.initialSnapshot?.messages;
  expect(typeof resumedTabId === "string" && resumedTabId.length > 0, `${expectedResumePath} must return resumed tab id`).toBe(true);
  expect(Array.isArray(snapshotMessages) && snapshotMessages.length >= 2, `${expectedResumePath} must return initialSnapshot messages`).toBe(true);

  const chat = page.locator("#chat");
  await page.waitForFunction(
    ({ userMarker, replyMarker, checkDialogClosed }) => {
      const isElementVisible = (el) => {
        if (!el || !el.isConnected) return false;
        if (typeof el.checkVisibility === "function" && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
          if (node.hidden || node.inert || node.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(node);
          if (
            style.display === "none"
            || style.visibility === "hidden"
            || style.visibility === "collapse"
            || Number.parseFloat(style.opacity) === 0
          ) {
            return false;
          }
        }
        return true;
      };
      const hasVisibleMarker = (chatNode, marker) => {
        if (!isElementVisible(chatNode)) return false;
        const chatRect = chatNode.getBoundingClientRect();
        const bubbles = [...chatNode.querySelectorAll(".message")];
        if (bubbles.length > 0) {
          return bubbles.some((bubble) => {
            if (!isElementVisible(bubble)) return false;
            const rect = bubble.getBoundingClientRect();
            const intersectsChat = rect.bottom > chatRect.top
              && rect.top < chatRect.bottom
              && rect.right > chatRect.left
              && rect.left < chatRect.right;
            return intersectsChat && (bubble.innerText || "").includes(marker);
          });
        }
        return (chatNode.innerText || "").includes(marker);
      };

      const chatNode = document.getElementById("chat");
      const promptNode = document.getElementById("promptInput");
      const dialog = document.getElementById("nativeCommandDialog");
      return Boolean(
        hasVisibleMarker(chatNode, userMarker)
        && hasVisibleMarker(chatNode, replyMarker)
        && isElementVisible(promptNode)
        && !promptNode.disabled
        && (!checkDialogClosed || (!dialog?.open && !isElementVisible(dialog))),
      );
    },
    { userMarker: target.userMarker, replyMarker: target.replyMarker, checkDialogClosed: expectDialogClosed },
    { timeout: timeoutMs },
  );

  // Wait two animation frames and sample all provisional paint-boundary assertions
  // atomically inside the second frame callback so reconciliation by paint cannot hide.
  const paintBoundary = await page.evaluate(
    ({ userMarker, replyMarker, authoritativeMarker, checkDialogClosed, tabId, sinceFetchIndex }) => {
      const isElementVisible = (el) => {
        if (!el || !el.isConnected) return false;
        if (typeof el.checkVisibility === "function" && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
          if (node.hidden || node.inert || node.getAttribute("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(node);
          if (
            style.display === "none"
            || style.visibility === "hidden"
            || style.visibility === "collapse"
            || Number.parseFloat(style.opacity) === 0
          ) {
            return false;
          }
        }
        return true;
      };
      const hasVisibleMarker = (chatNode, marker) => {
        if (!isElementVisible(chatNode)) return false;
        const chatRect = chatNode.getBoundingClientRect();
        const bubbles = [...chatNode.querySelectorAll(".message")];
        if (bubbles.length > 0) {
          return bubbles.some((bubble) => {
            if (!isElementVisible(bubble)) return false;
            const rect = bubble.getBoundingClientRect();
            const intersectsChat = rect.bottom > chatRect.top
              && rect.top < chatRect.bottom
              && rect.right > chatRect.left
              && rect.left < chatRect.right;
            return intersectsChat && (bubble.innerText || "").includes(marker);
          });
        }
        return (chatNode.innerText || "").includes(marker);
      };

      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const chatNode = document.getElementById("chat");
            const promptNode = document.getElementById("promptInput");
            const dialog = document.getElementById("nativeCommandDialog");
            const fetchLog = Array.isArray(window.__sidebarPerfFetchLog) ? window.__sidebarPerfFetchLog : [];
            const completedResumedFetches = fetchLog
              .slice(sinceFetchIndex)
              .filter((entry) => entry.method === "GET"
                && (entry.pathname === "/api/state" || entry.pathname === "/api/messages")
                && entry.tabParam === tabId
                && entry.status >= 200
                && entry.status < 300);
            resolve({
              chatVisible: isElementVisible(chatNode),
              userMarkerVisible: hasVisibleMarker(chatNode, userMarker),
              replyMarkerVisible: hasVisibleMarker(chatNode, replyMarker),
              promptVisible: isElementVisible(promptNode),
              promptEnabled: Boolean(promptNode && !promptNode.disabled),
              dialogClosed: !checkDialogClosed || (!dialog?.open && !isElementVisible(dialog)),
              ariaBusy: chatNode?.getAttribute("aria-busy") ?? null,
              hasAuthoritativeText: (chatNode?.textContent || "").includes(authoritativeMarker),
              completedResumedFetches,
            });
          });
        });
      });
    },
    {
      userMarker: target.userMarker,
      replyMarker: target.replyMarker,
      authoritativeMarker: AUTHORITATIVE_FAKE_PI_MARKER,
      checkDialogClosed: expectDialogClosed,
      tabId: resumedTabId,
      sinceFetchIndex: fetchLogMark,
    },
  );
  const provisionalPaintMs = performance.now() - t0;

  // Independently check Playwright's response recorder without waiting for async JSON
  // body parsing so already-completed state/messages responses cannot hide behind payloadDone.
  const completedResumedNetworkResponses = recorder.completedResponses(
    (entry) => isResumedTabAuthoritativeResponse(entry, resumedTabId),
    { after: resumeMark },
  );

  assertProvisionalPaintBoundary(paintBoundary, {
    resumedTabId,
    primingDelayMs,
    expectDialogClosed,
    networkResponses: completedResumedNetworkResponses,
    stage: `${expectedResumePath} provisional paint boundary`,
  });

  await Promise.all([
    recorder.waitFor(
      (entry) => entry.pathname === "/api/state" && entry.method === "GET" && entry.status === 200 && entry.tabParam === resumedTabId,
      { after: resumeMark, timeoutMs: timeoutMs + primingDelayMs, description: `GET /api/state?tab=${resumedTabId}` },
    ),
    recorder.waitFor(
      (entry) => entry.pathname === "/api/messages" && entry.method === "GET" && entry.status === 200 && entry.tabParam === resumedTabId,
      { after: resumeMark, timeoutMs: timeoutMs + primingDelayMs, description: `GET /api/messages?tab=${resumedTabId}` },
    ),
  ]);

  await expect(chat).toHaveAttribute("aria-busy", "false", { timeout: timeoutMs });
  await expect(chat).toContainText(AUTHORITATIVE_FAKE_PI_MARKER, { timeout: timeoutMs });
  await expect(chat).not.toContainText(target.userMarker, { timeout: timeoutMs });
  await expect(chat).not.toContainText(target.replyMarker, { timeout: timeoutMs });
  const reconciledMs = performance.now() - t0;

  expect(
    provisionalPaintMs,
    `Provisional transcript (${provisionalPaintMs.toFixed(1)} ms) must paint before delayed priming reconciles (${reconciledMs.toFixed(1)} ms)`,
  ).toBeLessThan(reconciledMs);
  expect(
    reconciledMs,
    `Reconciliation (${reconciledMs.toFixed(1)} ms) must reflect delayed fake-Pi priming (${primingDelayMs} ms)`,
  ).toBeGreaterThanOrEqual(primingDelayMs * 0.6);

  return {
    resumedTabId,
    provisionalPaintMs: roundMs(provisionalPaintMs),
    reconciledMs: roundMs(reconciledMs),
    headroomMs: roundMs(reconciledMs - provisionalPaintMs),
    resumeRoute: expectedResumePath,
  };
}

test.describe.serial("sidebar performance gates (§11, opt-in)", () => {
  test.skip(
    !perfConfig.optIn,
    `Opt-in §11 sidebar performance benchmark (set ${SIDEBAR_PERF_OPT_IN_ENV}=1 to run)`,
  );

  test("measures cold/warm boot, initial nav, reconnect, and provisional Resume on 2,000 saved conversations across desktop and phone /remote", async ({ browser }, testInfo) => {
    const perRepBudgetMs = 150_000 + perfConfig.primingDelayMs * 6;
    testInfo.setTimeout(perRepBudgetMs * perfConfig.repetitions + 60_000);

    const series = {
      serverColdHealthReadyMs: [],
      serverColdTabsReadyMs: [],
      serverWarmHealthReadyMs: [],
      serverWarmTabsReadyMs: [],
      desktopInitialNavMs: [],
      desktopInitialHistoryApiMs: [],
      desktopReconnectMs: [],
      desktopResumeProvisionalPaintMs: [],
      desktopResumeReconciledMs: [],
      phoneInitialNavMs: [],
      phoneInitialHistoryApiMs: [],
      phoneReconnectMs: [],
      phoneResumeProvisionalPaintMs: [],
      phoneResumeReconciledMs: [],
    };
    const observedPhoneSurfaces = new Set();

    for (let rep = 1; rep <= perfConfig.repetitions; rep += 1) {
      const server = await createDisposablePerfServer({
        sessionCount: perfConfig.sessionCount,
        primingDelayMs: perfConfig.primingDelayMs,
      });
      let desktopContext = null;
      let phoneContext = null;

      try {
        // 1. Cold server boot to readiness (no disk scan cache).
        const coldBoot = await server.startCold();
        await server.verifyLocalhostReachable();
        series.serverColdHealthReadyMs.push(coldBoot.healthReadyMs);
        series.serverColdTabsReadyMs.push(coldBoot.tabsReadyMs);

        // 2. Desktop independent context (1440x900, http://127.0.0.1:<port>).
        desktopContext = await newReturningContext(browser, {
          viewport: { width: 1440, height: 900 },
          reducedMotion: "reduce",
          serviceWorkers: "block",
        });
        await seedPerfContext(desktopContext);
        const desktopPage = await desktopContext.newPage();
        const desktopRecorder = installApiRecorder(desktopPage);

        const desktopNavMark = desktopRecorder.mark();
        const tDesktopNav0 = performance.now();
        await desktopPage.goto(`${server.desktopOrigin}/`, { waitUntil: "domcontentloaded" });
        const [, desktopInitialHistoryRes] = await Promise.all([
          desktopRecorder.waitFor(
            (entry) => entry.pathname === "/api/tabs" && entry.method === "GET" && entry.status === 200
              && entry.payload?.data?.historyBoot === coldBoot.bootIdentity,
            { after: desktopNavMark, description: "desktop initial GET /api/tabs" },
          ),
          desktopRecorder.waitFor(
            (entry) => entry.pathname === "/api/tabs/history" && entry.method === "GET" && entry.status === 200
              && entry.payload?.data?.historyBoot === coldBoot.bootIdentity,
            { after: desktopNavMark, description: `desktop initial GET /api/tabs/history (${perfConfig.sessionCount} sessions)` },
          ),
        ]);
        const initialRequiredIds = [
          server.fixture.newest.id,
          server.fixture.desktopResumeTarget.id,
          server.fixture.phoneResumeTarget.id,
        ];
        assertHistoryCatalogPayload(desktopInitialHistoryRes.payload, {
          expectedBootIdentity: coldBoot.bootIdentity,
          expectedCount: perfConfig.sessionCount,
          expectedProjectCwd: server.fixture.projectCwd,
          expectedTop: server.fixture.newest,
          requiredIds: initialRequiredIds,
          stage: "desktop initial GET /api/tabs/history",
        });
        await waitForSidebarSavedRowsUsable(desktopPage, {
          expectedCount: perfConfig.sessionCount,
          expectedTop: server.fixture.newest,
        });
        const desktopInitialNavMs = performance.now() - tDesktopNav0;
        const desktopInitialHistoryApiMs = await latestFetchDuration(desktopPage, "/api/tabs/history", "GET");
        expect(desktopInitialHistoryApiMs, "desktop initial /api/tabs/history fetch timing must be recorded").not.toBeNull();
        series.desktopInitialNavMs.push(desktopInitialNavMs);
        series.desktopInitialHistoryApiMs.push(desktopInitialHistoryApiMs);

        // Ensure the cold history scan wrote its isolated disk cache before measuring warm boot.
        await server.waitForDiskCachePopulated();

        // 3. Phone /remote independent context (390x844, touch, distinct loopback origin http://localhost:<port>).
        phoneContext = await newReturningContext(browser, {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          reducedMotion: "reduce",
          serviceWorkers: "block",
        });
        await server.authenticateRemoteContext(phoneContext);
        await seedPerfContext(phoneContext);
        const phonePage = await phoneContext.newPage();
        const phoneRecorder = installApiRecorder(phonePage);

        const phoneNavMark = phoneRecorder.mark();
        const tPhoneNav0 = performance.now();
        await phonePage.goto(`${server.remoteOrigin}/`, { waitUntil: "domcontentloaded" });
        await phoneRecorder.waitFor(
          (entry) => entry.pathname === "/api/tabs" && entry.method === "GET" && entry.status === 200
            && entry.payload?.data?.historyBoot === coldBoot.bootIdentity,
          { after: phoneNavMark, description: "phone /remote initial GET /api/tabs" },
        );
        await expect(phonePage.locator("#promptInput")).toBeVisible({ timeout: 20_000 });
        await expect(phonePage.locator("#promptInput")).toBeEnabled({ timeout: 20_000 });

        const phoneUsesShelves = (await phonePage.locator("#tabBar .session-shelves").count()) > 0;
        const phoneSurface = phoneUsesShelves ? "sidebar-shelves" : "mobile-resume-dialog";
        observedPhoneSurfaces.add(phoneSurface);

        if (phoneUsesShelves) {
          const phoneInitialHistoryRes = await phoneRecorder.waitFor(
            (entry) => entry.pathname === "/api/tabs/history" && entry.method === "GET" && entry.status === 200
              && entry.payload?.data?.historyBoot === coldBoot.bootIdentity,
            { after: phoneNavMark, description: "phone /remote initial GET /api/tabs/history" },
          );
          assertHistoryCatalogPayload(phoneInitialHistoryRes.payload, {
            expectedBootIdentity: coldBoot.bootIdentity,
            expectedCount: perfConfig.sessionCount,
            expectedProjectCwd: server.fixture.projectCwd,
            expectedTop: server.fixture.newest,
            requiredIds: initialRequiredIds,
            stage: "phone /remote initial GET /api/tabs/history",
          });
          if (await phonePage.locator("#terminalTabsDrawerContent").isHidden()) {
            await phonePage.locator("#terminalTabsToggleButton").click();
            await expect(phonePage.locator("#terminalTabsDrawerContent")).toBeVisible({ timeout: 15_000 });
          }
          await waitForSidebarSavedRowsUsable(phonePage, {
            expectedCount: perfConfig.sessionCount,
            expectedTop: server.fixture.newest,
          });
        } else {
          // On baseline 2dba8ca0, usesSessionShelves() is false at 390x844 so the real
          // phone saved-session path is the /resume selector backed by GET /api/sessions
          // (capped at SESSION_SELECTOR_LIMIT = 200 with limited=true above 200).
          await phoneRecorder.waitFor(
            (entry) => entry.pathname === "/api/commands" && entry.method === "GET" && entry.status === 200,
            { after: phoneNavMark, description: "phone /remote initial GET /api/commands" },
          );
          await openPhoneResumePickerToUsableRows(phonePage, phoneRecorder, {
            afterMark: phoneNavMark,
            expectedCount: perfConfig.sessionCount,
            expectedProjectCwd: server.fixture.projectCwd,
            expectedTop: server.fixture.newest,
            stage: "phone /remote initial GET /api/sessions",
          });
        }
        const phoneInitialNavMs = performance.now() - tPhoneNav0;
        const phoneHistoryPath = phoneUsesShelves ? "/api/tabs/history" : "/api/sessions";
        const phoneInitialHistoryApiMs = await latestFetchDuration(phonePage, phoneHistoryPath, "GET");
        expect(phoneInitialHistoryApiMs, `phone /remote initial ${phoneHistoryPath} fetch timing must be recorded`).not.toBeNull();
        series.phoneInitialNavMs.push(phoneInitialNavMs);
        series.phoneInitialHistoryApiMs.push(phoneInitialHistoryApiMs);

        await closePhoneResumePickerIfOpen(phonePage);
        if (!phoneUsesShelves) {
          // Verify exact full history count outside the timed interval when the capped
          // /resume picker fallback was exercised.
          await verifyPhoneRemoteFullHistory(phoneContext, server.remoteOrigin, {
            expectedBootIdentity: coldBoot.bootIdentity,
            expectedCount: perfConfig.sessionCount,
            expectedProjectCwd: server.fixture.projectCwd,
            expectedTop: server.fixture.newest,
            requiredIds: initialRequiredIds,
            stage: "phone /remote initial fallback full history verification",
          });
        }

        // 4. Warm server restart + Reconnect -> usable saved rows (fresh marker proves non-stale DOM).
        await desktopContext.setOffline(true);
        await phoneContext.setOffline(true);
        await server.stop();

        const reconnectMarker = await server.writeReconnectMarker(rep);
        const warmBoot = await server.startWarm();
        expect(warmBoot.bootIdentity, "Warm restart must advertise a fresh bootIdentity").not.toBe(coldBoot.bootIdentity);
        await server.verifyLocalhostReachable();
        series.serverWarmHealthReadyMs.push(warmBoot.healthReadyMs);
        series.serverWarmTabsReadyMs.push(warmBoot.tabsReadyMs);

        const expectedAfterReconnectCount = perfConfig.sessionCount + 1;
        const reconnectRequiredIds = [
          reconnectMarker.id,
          server.fixture.newest.id,
          server.fixture.desktopResumeTarget.id,
          server.fixture.phoneResumeTarget.id,
        ];

        // 4a. Desktop reconnect -> usable fresh saved rows.
        const desktopReconnMark = desktopRecorder.mark();
        const tDesktopReconn0 = performance.now();
        await desktopContext.setOffline(false);
        await desktopPage.evaluate(() => window.dispatchEvent(new Event("online")));
        const [, desktopReconnHistoryRes] = await Promise.all([
          desktopRecorder.waitFor(
            (entry) => entry.pathname === "/api/tabs" && entry.method === "GET" && entry.status === 200
              && entry.payload?.data?.historyBoot === warmBoot.bootIdentity,
            { after: desktopReconnMark, description: "desktop reconnect GET /api/tabs (new boot)" },
          ),
          desktopRecorder.waitFor(
            (entry) => entry.pathname === "/api/tabs/history" && entry.method === "GET" && entry.status === 200
              && entry.payload?.data?.historyBoot === warmBoot.bootIdentity,
            { after: desktopReconnMark, description: "desktop reconnect GET /api/tabs/history (new boot + fresh marker)" },
          ),
        ]);
        assertHistoryCatalogPayload(desktopReconnHistoryRes.payload, {
          expectedBootIdentity: warmBoot.bootIdentity,
          expectedCount: expectedAfterReconnectCount,
          expectedProjectCwd: server.fixture.projectCwd,
          expectedTop: reconnectMarker,
          requiredIds: reconnectRequiredIds,
          stage: "desktop reconnect GET /api/tabs/history",
        });
        await expect(desktopPage.locator("#serverOfflinePanel")).toBeHidden({ timeout: 15_000 });
        await waitForSidebarSavedRowsUsable(desktopPage, {
          expectedCount: expectedAfterReconnectCount,
          expectedTop: reconnectMarker,
        });
        series.desktopReconnectMs.push(performance.now() - tDesktopReconn0);

        // 4b. Phone /remote reconnect -> usable fresh saved rows.
        const phoneReconnMark = phoneRecorder.mark();
        const tPhoneReconn0 = performance.now();
        await phoneContext.setOffline(false);
        await phonePage.evaluate(() => window.dispatchEvent(new Event("online")));
        await phoneRecorder.waitFor(
          (entry) => entry.pathname === "/api/tabs" && entry.method === "GET" && entry.status === 200
            && entry.payload?.data?.historyBoot === warmBoot.bootIdentity,
          { after: phoneReconnMark, description: "phone /remote reconnect GET /api/tabs (new boot)" },
        );
        await expect(phonePage.locator("#serverOfflinePanel")).toBeHidden({ timeout: 15_000 });

        if (phoneUsesShelves) {
          const phoneReconnHistoryRes = await phoneRecorder.waitFor(
            (entry) => entry.pathname === "/api/tabs/history" && entry.method === "GET" && entry.status === 200
              && entry.payload?.data?.historyBoot === warmBoot.bootIdentity,
            { after: phoneReconnMark, description: "phone /remote reconnect GET /api/tabs/history" },
          );
          assertHistoryCatalogPayload(phoneReconnHistoryRes.payload, {
            expectedBootIdentity: warmBoot.bootIdentity,
            expectedCount: expectedAfterReconnectCount,
            expectedProjectCwd: server.fixture.projectCwd,
            expectedTop: reconnectMarker,
            requiredIds: reconnectRequiredIds,
            stage: "phone /remote reconnect GET /api/tabs/history",
          });
          if (await phonePage.locator("#terminalTabsDrawerContent").isHidden()) {
            await phonePage.locator("#terminalTabsToggleButton").click();
            await expect(phonePage.locator("#terminalTabsDrawerContent")).toBeVisible({ timeout: 15_000 });
          }
          await waitForSidebarSavedRowsUsable(phonePage, {
            expectedCount: expectedAfterReconnectCount,
            expectedTop: reconnectMarker,
          });
        } else {
          await phoneRecorder.waitFor(
            (entry) => entry.pathname === "/api/commands" && entry.method === "GET" && entry.status === 200,
            { after: phoneReconnMark, description: "phone /remote reconnect GET /api/commands" },
          );
          await openPhoneResumePickerToUsableRows(phonePage, phoneRecorder, {
            afterMark: phoneReconnMark,
            expectedCount: expectedAfterReconnectCount,
            expectedProjectCwd: server.fixture.projectCwd,
            expectedTop: reconnectMarker,
            stage: "phone /remote reconnect GET /api/sessions",
          });
        }
        series.phoneReconnectMs.push(performance.now() - tPhoneReconn0);

        if (!phoneUsesShelves) {
          await verifyPhoneRemoteFullHistory(phoneContext, server.remoteOrigin, {
            expectedBootIdentity: warmBoot.bootIdentity,
            expectedCount: expectedAfterReconnectCount,
            expectedProjectCwd: server.fixture.projectCwd,
            expectedTop: reconnectMarker,
            requiredIds: reconnectRequiredIds,
            stage: "phone /remote reconnect fallback full history verification",
          });
        }

        // 5a. Desktop Resume click -> rendered provisional transcript before delayed priming.
        const desktopTarget = server.fixture.desktopResumeTarget;
        const desktopRowButton = desktopPage.locator(
          `[data-session-shelf-body="settled"] [data-saved-session=${JSON.stringify(desktopTarget.path)}]`,
        );
        await expect(desktopRowButton).toBeVisible({ timeout: 15_000 });
        await expect(desktopRowButton).toBeEnabled({ timeout: 15_000 });

        const desktopResume = await measureResumeProvisionalAndReconcile(desktopPage, desktopRecorder, {
          target: desktopTarget,
          primingDelayMs: perfConfig.primingDelayMs,
          expectedResumePath: "/api/tabs/history",
          triggerResume: () => desktopRowButton.click(),
        });
        series.desktopResumeProvisionalPaintMs.push(desktopResume.provisionalPaintMs);
        series.desktopResumeReconciledMs.push(desktopResume.reconciledMs);

        // 5b. Phone /remote Resume click on a distinct unopened session -> provisional transcript before delayed priming.
        const phoneTarget = server.fixture.phoneResumeTarget;
        let phoneResume;
        if (phoneUsesShelves) {
          if (await phonePage.locator("#terminalTabsDrawerContent").isHidden()) {
            await phonePage.locator("#terminalTabsToggleButton").click();
            await expect(phonePage.locator("#terminalTabsDrawerContent")).toBeVisible({ timeout: 15_000 });
          }
          const phoneRowButton = phonePage.locator(
            `[data-session-shelf-body="settled"] [data-saved-session=${JSON.stringify(phoneTarget.path)}]`,
          );
          await expect(phoneRowButton).toBeVisible({ timeout: 15_000 });
          await expect(phoneRowButton).toBeEnabled({ timeout: 15_000 });
          phoneResume = await measureResumeProvisionalAndReconcile(phonePage, phoneRecorder, {
            target: phoneTarget,
            primingDelayMs: perfConfig.primingDelayMs,
            expectedResumePath: "/api/tabs/history",
            triggerResume: () => phoneRowButton.click(),
          });
        } else {
          const targetOption = phonePage
            .locator('#nativeSelectorList [role="option"].native-selector-item', { hasText: phoneTarget.title })
            .first();
          await expect(targetOption).toBeVisible({ timeout: 15_000 });
          await targetOption.click();
          const resumeActionButton = phonePage
            .locator("#nativeCommandActions")
            .getByRole("button", { name: "Resume", exact: true });
          await expect(resumeActionButton).toBeEnabled({ timeout: 10_000 });
          phoneResume = await measureResumeProvisionalAndReconcile(phonePage, phoneRecorder, {
            target: phoneTarget,
            primingDelayMs: perfConfig.primingDelayMs,
            expectedResumePath: "/api/switch-session",
            expectDialogClosed: true,
            triggerResume: () => resumeActionButton.click(),
          });
        }
        series.phoneResumeProvisionalPaintMs.push(phoneResume.provisionalPaintMs);
        series.phoneResumeReconciledMs.push(phoneResume.reconciledMs);
      } finally {
        await phoneContext?.close().catch(() => {});
        await desktopContext?.close().catch(() => {});
        await server.close();
      }
    }

    const phoneSurfaces = [...observedPhoneSurfaces];
    const summary = {
      benchmark: "sidebar-performance-e2e",
      sessionCount: perfConfig.sessionCount,
      repetitions: perfConfig.repetitions,
      primingDelayMs: perfConfig.primingDelayMs,
      server: {
        coldHealthReady: summarizeTiming(series.serverColdHealthReadyMs),
        coldTabsReady: summarizeTiming(series.serverColdTabsReadyMs),
        warmHealthReady: summarizeTiming(series.serverWarmHealthReadyMs),
        warmTabsReady: summarizeTiming(series.serverWarmTabsReadyMs),
      },
      desktop: {
        viewport: "1440x900",
        originKind: "loopback-127.0.0.1",
        savedRowsSurface: "sidebar-shelves",
        historyRoute: "/api/tabs/history",
        resumeRoute: "/api/tabs/history",
        initialNavToUsableSavedRows: summarizeTiming(series.desktopInitialNavMs),
        initialHistoryApi: summarizeTiming(series.desktopInitialHistoryApiMs),
        reconnectToUsableSavedRows: summarizeTiming(series.desktopReconnectMs),
        resumeClickToProvisionalPaint: summarizeTiming(series.desktopResumeProvisionalPaintMs),
        resumeClickToReconciled: summarizeTiming(series.desktopResumeReconciledMs),
      },
      phoneRemote: {
        viewport: "390x844",
        originKind: "loopback-localhost-with-remote-auth-cookie",
        savedRowsSurface: phoneSurfaces.length === 1 ? phoneSurfaces[0] : phoneSurfaces,
        historyRoute: phoneSurfaces.includes("sidebar-shelves") ? "/api/tabs/history" : "/api/sessions",
        resumeRoute: phoneSurfaces.includes("sidebar-shelves") ? "/api/tabs/history" : "/api/switch-session",
        initialNavToUsableSavedRows: summarizeTiming(series.phoneInitialNavMs),
        initialHistoryApi: summarizeTiming(series.phoneInitialHistoryApiMs),
        reconnectToUsableSavedRows: summarizeTiming(series.phoneReconnectMs),
        resumeClickToProvisionalPaint: summarizeTiming(series.phoneResumeProvisionalPaintMs),
        resumeClickToReconciled: summarizeTiming(series.phoneResumeReconciledMs),
      },
      limitations: {
        loopbackRemoteBoundary: LOOPBACK_REMOTE_LIMITATION,
        phoneSavedRowsSurfaceNote: phoneSurfaces.includes("sidebar-shelves")
          ? "Phone 390x844 rendered .session-shelves directly with full history counts verified."
          : `On baseline 2dba8ca0, usesSessionShelves() is false at 390x844 (phone viewport resolves to classic/mobile shell), so phone saved rows were measured through the real /resume picker (GET /api/sessions capped at SESSION_SELECTOR_LIMIT=${SESSION_SELECTOR_LIMIT} with limited flag verified + POST /api/switch-session), and full history counts were verified separately via GET /api/tabs/history outside timed intervals.`,
      },
    };

    console.log(`SIDEBAR_PERF_SUMMARY ${JSON.stringify(summary, null, 2)}`);
    await testInfo.attach("sidebar-performance-summary.json", {
      body: JSON.stringify(summary, null, 2),
      contentType: "application/json",
    });
  });
});
