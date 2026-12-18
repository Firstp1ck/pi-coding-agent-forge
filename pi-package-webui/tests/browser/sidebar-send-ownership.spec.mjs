import { expect, test } from "@playwright/test";
import { createDisposablePerfServer } from "./sidebar-performance-fixture.mjs";

// Real disposable Chromium regressions for §7b send ownership:
// - Live composer normal send and /new when a peer same-origin page saves a later edit
//   while the sender's real HTTP 200 response is held after server commit.
// - Standalone draft first send when a peer revises the draft while POST /api/tabs is held.
// - Controls: unedited original retires on fresh reload, same-pane edit during held send
//   survives, and failed send restores the prompt for explicit retry without data loss.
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

const WORKSPACE_DRAFT_STORAGE_KEY = "pi-webui-workspace-drafts-v1";
const DESKTOP_VIEWPORT = { width: 1440, height: 900 };
const FORBIDDEN_WIRE_MARKERS = ["lineageId", "contentHash", "maxVersion", "draft:"];

function assertNoLocalRefs(payloadText, label) {
  if (!payloadText) return;
  for (const marker of FORBIDDEN_WIRE_MARKERS) {
    expect(payloadText, `${label} must never transmit local draft ref "${marker}"`).not.toContain(marker);
  }
}

async function fetchTabs(origin) {
  const response = await fetch(`${origin}/api/tabs`, { signal: AbortSignal.timeout(10_000) });
  expect(response.ok, `GET /api/tabs status ${response.status}`).toBe(true);
  const payload = await response.json();
  expect(payload?.ok).toBe(true);
  return payload.data.tabs;
}

async function createPeerContext(browser, lateMarker) {
  const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT, serviceWorkers: "block" });
  await context.addInitScript((marker) => {
    localStorage.setItem("pi-webui-layout-choice-made-v1", "1");
    localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "focused", navigation: "left" }));
    window.__seenPeerMarker = false;
    window.addEventListener("storage", (event) => {
      if (event.key === "pi-webui-workspace-drafts-v1" && event.newValue?.includes(marker)) {
        window.__seenPeerMarker = true;
      }
    });
  }, lateMarker);
  return context;
}

async function openTabPage(context, origin, tabId) {
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${origin}/?tab=${encodeURIComponent(tabId)}`, { waitUntil: "domcontentloaded", timeout: 15_000 });
  await page.waitForFunction(
    () => document.querySelector("#promptInput")?.disabled === false && Boolean(document.querySelector("#tabBar [data-tab-id]")),
    null,
    { timeout: 12_000 },
  );
  return page;
}

test("live composer normal send and /new preserve peer edit on late 200 ack while retiring unedited sends", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const tabId = initialTabs[0].id;

    // 1. Live composer normal send: peer edits while real HTTP 200 is held.
    const lateNormal = "synthetic peer edit normal send";
    context = await createPeerContext(browser, lateNormal);
    const sender = await openTabPage(context, server.desktopOrigin, tabId);
    const firstNormal = "synthetic original normal prompt";
    await sender.locator("#promptInput").fill(firstNormal);
    await sender.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, firstNormal]);

    const peer = await openTabPage(context, server.desktopOrigin, tabId);
    await peer.waitForFunction((v) => document.querySelector("#promptInput")?.value === v, firstNormal);

    let releaseNormal;
    let ackReadyNormal;
    let normalAttempts = 0;
    const readyNormal = new Promise((resolve) => { ackReadyNormal = resolve; });
    const gateNormal = new Promise((resolve) => { releaseNormal = resolve; });
    await sender.route("**/api/prompt*", async (route) => {
      normalAttempts += 1;
      const bodyText = route.request().postData() || "";
      assertNoLocalRefs(bodyText, "normal /api/prompt");
      expect(route.request().postDataJSON().message).toBe(firstNormal);
      const response = await route.fetch({ timeout: 10_000 });
      expect(response.status()).toBe(200);
      ackReadyNormal();
      await gateNormal;
      await route.fulfill({ response });
    });

    const sentNormal = sender.waitForRequest((req) => new URL(req.url()).pathname === "/api/prompt");
    await sender.locator("#sendButton").click();
    await sentNormal;
    await readyNormal;

    await peer.locator("#promptInput").fill(lateNormal);
    await sender.waitForFunction(() => window.__seenPeerMarker === true);
    expect(await sender.evaluate(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, lateNormal])).toBe(true);

    const normalRes = sender.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    releaseNormal();
    await (await normalRes).finished();
    await sender.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    expect(normalAttempts).toBe(1);
    expect(await sender.evaluate(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, lateNormal])).toBe(true);
    const freshNormal = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await freshNormal.inputValue("#promptInput")).toBe(lateNormal);
    expect(await peer.inputValue("#promptInput")).toBe(lateNormal);
    await context.close();
    context = null;

    // 2. Live composer /new: peer edits source tab while real HTTP 200 with nextTabId is held.
    const lateNew = "synthetic peer edit during new";
    context = await createPeerContext(browser, lateNew);
    const newSender = await openTabPage(context, server.desktopOrigin, tabId);
    await newSender.locator("#promptInput").fill("/new");
    await newSender.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, "/new"]);

    const newPeer = await openTabPage(context, server.desktopOrigin, tabId);
    await newPeer.waitForFunction((v) => document.querySelector("#promptInput")?.value === v, "/new");

    let releaseNew;
    let ackReadyNew;
    let newAttempts = 0;
    const readyNew = new Promise((resolve) => { ackReadyNew = resolve; });
    const gateNew = new Promise((resolve) => { releaseNew = resolve; });
    await newSender.route("**/api/prompt*", async (route) => {
      newAttempts += 1;
      const bodyText = route.request().postData() || "";
      assertNoLocalRefs(bodyText, "/new /api/prompt");
      expect(route.request().postDataJSON().message).toBe("/new");
      const response = await route.fetch({ timeout: 10_000 });
      expect(response.status()).toBe(200);
      const json = await response.json();
      expect(typeof json?.data?.nextTabId).toBe("string");
      ackReadyNew();
      await gateNew;
      await route.fulfill({ response });
    });

    const sentNew = newSender.waitForRequest((req) => new URL(req.url()).pathname === "/api/prompt");
    await newSender.locator("#sendButton").click();
    await sentNew;
    await readyNew;

    await newPeer.locator("#promptInput").fill(lateNew);
    await newSender.waitForFunction(() => window.__seenPeerMarker === true);

    const newRes = newSender.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    releaseNew();
    await (await newRes).finished();
    await newSender.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    expect(newAttempts).toBe(1);
    expect(await newSender.evaluate(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, lateNew])).toBe(true);
    const freshAfterNew = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await freshAfterNew.inputValue("#promptInput")).toBe(lateNew);
    expect(await newPeer.inputValue("#promptInput")).toBe(lateNew);

    // 3. Control: unedited send retires original prompt cleanly on fresh reload.
    const retireText = "synthetic unedited retire control";
    await freshAfterNew.locator("#promptInput").fill(retireText);
    await freshAfterNew.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, retireText]);
    const retireRes = freshAfterNew.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await freshAfterNew.locator("#sendButton").click();
    expect((await retireRes).status()).toBe(200);
    await freshAfterNew.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const freshRetired = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await freshRetired.inputValue("#promptInput")).toBe("");
    expect(await freshRetired.evaluate(([k, v]) => Boolean(localStorage.getItem(k)?.includes(v)), [WORKSPACE_DRAFT_STORAGE_KEY, retireText])).toBe(false);
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});

test("standalone draft first send preserves peer revision while POST /api/tabs is held and retires unedited control", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const tabId = initialTabs[0].id;

    const firstDraft = "synthetic standalone original";
    const lateDraft = "synthetic standalone peer revision";
    context = await createPeerContext(browser, lateDraft);
    const sender = await openTabPage(context, server.desktopOrigin, tabId);

    // Create a No Project standalone draft and persist it.
    await sender.locator("#newTabButton").click();
    await sender.locator("#newThreadList").getByRole("option", { name: /No project/ }).click();
    await sender.locator("#promptInput").fill(firstDraft);
    await sender.locator("#tabBar [data-tab-id] > .terminal-tab-button").first().click();
    await sender.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, firstDraft]);

    const peer = await openTabPage(context, server.desktopOrigin, tabId);
    const selectDraft = async (page, expected) => {
      await page.locator("#tabBar [data-draft-id] > .terminal-tab-button").click();
      await page.waitForFunction((v) => document.querySelector("#promptInput")?.value === v, expected);
    };
    await selectDraft(peer, firstDraft);
    await selectDraft(sender, firstDraft);

    let releaseTab;
    let tabReady;
    let tabCreateAttempts = 0;
    let promptAttempts = 0;
    const readyTab = new Promise((resolve) => { tabReady = resolve; });
    const gateTab = new Promise((resolve) => { releaseTab = resolve; });
    await sender.route("**/api/tabs*", async (route) => {
      if (new URL(route.request().url()).pathname !== "/api/tabs" || route.request().method() !== "POST") {
        return route.continue();
      }
      tabCreateAttempts += 1;
      assertNoLocalRefs(route.request().postData() || "", "standalone POST /api/tabs");
      tabReady();
      await gateTab;
      await route.continue();
    });
    await sender.route("**/api/prompt*", async (route) => {
      promptAttempts += 1;
      assertNoLocalRefs(route.request().postData() || "", "standalone POST /api/prompt");
      await route.continue();
    });

    const promptRes = sender.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt", { timeout: 15_000 });
    await sender.locator("#sendButton").click();
    await readyTab;

    await peer.locator("#promptInput").fill(lateDraft);
    await sender.waitForFunction(() => window.__seenPeerMarker === true);
    expect(await sender.evaluate(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, lateDraft])).toBe(true);

    releaseTab();
    const res = await promptRes;
    expect(res.status()).toBe(200);
    await res.finished();
    await sender.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    expect(tabCreateAttempts).toBe(1);
    expect(promptAttempts).toBe(1);
    expect(await sender.evaluate(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, lateDraft])).toBe(true);

    const fresh = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await fresh.locator("#tabBar [data-draft-id]").count()).toBe(1);
    await fresh.locator("#tabBar [data-draft-id] > .terminal-tab-button").click();
    expect(await fresh.inputValue("#promptInput")).toBe(lateDraft);
    expect(await peer.inputValue("#promptInput")).toBe(lateDraft);

    // Control: sending the surviving draft without any peer edit retires it cleanly on fresh reload.
    const retirePromptRes = fresh.waitForResponse((r) => new URL(r.url()).pathname === "/api/prompt", { timeout: 15_000 });
    await fresh.locator("#sendButton").click();
    expect((await retirePromptRes).status()).toBe(200);
    await fresh.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    const freshAfterRetire = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await freshAfterRetire.locator("#tabBar [data-draft-id]").count()).toBe(0);
    expect(await freshAfterRetire.evaluate(([k, v]) => Boolean(localStorage.getItem(k)?.includes(v)), [WORKSPACE_DRAFT_STORAGE_KEY, lateDraft])).toBe(false);
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});

test("controls: same-pane edit during held send survives and failed send restores for retry", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const tabId = initialTabs[0].id;

    // 1. Same-pane edit during held /api/prompt survives 200 ack on fresh reload.
    const first = "synthetic same-pane original";
    const nextPrompt = "synthetic same-pane follow-up";
    context = await createPeerContext(browser, nextPrompt);
    const page = await openTabPage(context, server.desktopOrigin, tabId);
    await page.locator("#promptInput").fill(first);
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, first]);

    let release;
    let ackReady;
    let attempts = 0;
    const ready = new Promise((resolve) => { ackReady = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    await page.route("**/api/prompt*", async (route) => {
      attempts += 1;
      const response = await route.fetch({ timeout: 10_000 });
      expect(response.status()).toBe(200);
      ackReady();
      await gate;
      await route.fulfill({ response });
    });

    const sent = page.waitForRequest((req) => new URL(req.url()).pathname === "/api/prompt");
    await page.locator("#sendButton").click();
    await sent;
    await ready;

    await page.locator("#promptInput").fill(nextPrompt);
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, nextPrompt]);

    const res = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/prompt");
    release();
    await (await res).finished();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    expect(attempts).toBe(1);
    const freshSame = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await freshSame.inputValue("#promptInput")).toBe(nextPrompt);
    await page.unroute("**/api/prompt*");

    // 2. Failed send restores original prompt without retiring it, and explicit retry succeeds cleanly.
    const retryPrompt = "synthetic failed then retried prompt";
    await freshSame.locator("#promptInput").fill(retryPrompt);
    await freshSame.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, retryPrompt]);

    let failOnce = true;
    let retryAttempts = 0;
    await freshSame.route("**/api/prompt*", async (route) => {
      retryAttempts += 1;
      assertNoLocalRefs(route.request().postData() || "", "failed/retried /api/prompt");
      if (failOnce) {
        failOnce = false;
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "Temporary failure" }),
        });
        return;
      }
      await route.continue();
    });

    const failedRes = freshSame.waitForResponse((r) => new URL(r.url()).pathname === "/api/prompt");
    await freshSame.locator("#sendButton").click();
    expect((await failedRes).status()).toBe(503);
    await freshSame.waitForFunction((v) => document.querySelector("#promptInput")?.value === v, retryPrompt);
    expect(await freshSame.evaluate(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, retryPrompt])).toBe(true);

    const okRes = freshSame.waitForResponse((r) => new URL(r.url()).pathname === "/api/prompt");
    await freshSame.locator("#sendButton").click();
    expect((await okRes).status()).toBe(200);
    await freshSame.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(retryAttempts).toBe(2);

    const freshAfterRetry = await openTabPage(context, server.desktopOrigin, tabId);
    expect(await freshAfterRetry.inputValue("#promptInput")).toBe("");
    expect(await freshAfterRetry.evaluate(([k, v]) => Boolean(localStorage.getItem(k)?.includes(v)), [WORKSPACE_DRAFT_STORAGE_KEY, retryPrompt])).toBe(false);
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});

const MOBILE_VIEWPORT = { width: 390, height: 844 };
const MOBILE_CONTINUITY_STORAGE_KEY = "pi-webui-mobile-continuity-v1";

async function openMobileV2TabPage(browser, origin, tabId) {
  const context = await browser.newContext({
    viewport: MOBILE_VIEWPORT,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  await context.addInitScript(() => {
    localStorage.setItem("pi-webui-layout-choice-made-v1", "1");
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${origin}/?mobileShell=v2&tab=${encodeURIComponent(tabId)}`, {
    waitUntil: "domcontentloaded",
    timeout: 15_000,
  });
  await page.waitForFunction(
    () => document.documentElement.dataset.mobileShell === "v2"
      && document.querySelector("#promptInput")?.disabled === false
      && Boolean(document.querySelector("#tabBar [data-tab-id]")),
    null,
    { timeout: 12_000 },
  );
  return { context, page };
}

test("mobile-v2 offline /new retry switches to the new thread, preserves source, and routes subsequent prompts to the new owner", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const sourceTabId = initialTabs[0].id;

    const opened = await openMobileV2TabPage(browser, server.desktopOrigin, sourceTabId);
    context = opened.context;
    const page = opened.page;

    const promptPosts = [];
    let retryResponsePayload = null;

    await page.locator("#promptInput").fill("/new");
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, "/new"]);

    await context.setOffline(true);
    await page.locator("#sendButton").click();
    await expect(page.locator("#mobileFailedSendRecovery")).toBeVisible();
    await expect(page.locator("#mobileFailedSendRecovery")).toContainText("never retry automatically");
    await expect(page.locator("#promptInput")).toHaveValue("/new");

    const storedFailed = await page.evaluate((key) => {
      try { return JSON.parse(localStorage.getItem(key) || "null")?.failedSend || null; } catch { return null; }
    }, MOBILE_CONTINUITY_STORAGE_KEY);
    expect(storedFailed?.tabId).toBe(sourceTabId);
    expect(storedFailed?.body?.message).toBe("/new");
    expect(typeof storedFailed?.body?.requestId).toBe("string");
    expect(storedFailed.body.requestId.length).toBeGreaterThanOrEqual(16);

    await page.route("**/api/prompt*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const bodyText = request.postData() || "";
      assertNoLocalRefs(bodyText, "mobile-v2 /api/prompt");
      const parsedBody = request.postDataJSON();
      promptPosts.push({
        tabId: url.searchParams.get("tab"),
        message: parsedBody?.message,
        requestId: parsedBody?.requestId,
      });
      const response = await route.fetch({ timeout: 10_000 });
      if (parsedBody?.message === "/new" && response.status() === 200) {
        retryResponsePayload = await response.json();
      }
      await route.fulfill({ response });
    });

    await context.setOffline(false);
    // Reconnecting must never retry /new automatically.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 250)));
    expect(promptPosts.length).toBe(0);
    expect((await fetchTabs(server.desktopOrigin)).length).toBe(1);
    await expect(page.locator("#mobileFailedSendRecovery")).toBeVisible();

    const retryRes = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#mobileFailedSendRetryButton").click();
    expect((await retryRes).status()).toBe(200);
    await expect(page.locator("#mobileFailedSendRecovery")).toBeHidden();

    const nextTabId = retryResponsePayload?.data?.nextTabId;
    expect(typeof nextTabId).toBe("string");
    expect(nextTabId).not.toBe(sourceTabId);
    expect(promptPosts.length).toBe(1);
    expect(promptPosts[0]).toEqual({
      tabId: sourceTabId,
      message: "/new",
      requestId: storedFailed.body.requestId,
    });

    // Source thread stays open while active selection switches to the new thread.
    const tabsAfterRetry = await fetchTabs(server.desktopOrigin);
    expect(tabsAfterRetry.map((t) => t.id)).toContain(sourceTabId);
    expect(tabsAfterRetry.map((t) => t.id)).toContain(nextTabId);

    await expect(page.locator(`#tabBar [data-tab-id="${nextTabId}"]`)).toHaveClass(/\bactive\b/, { timeout: 10_000 });
    await expect(page.locator(`#tabBar [data-tab-id="${sourceTabId}"]`)).toHaveCount(1);
    await expect(page.locator("#promptInput")).toHaveValue("");

    const followUpMessage = "follow-up reaches new mobile thread";
    await page.locator("#promptInput").fill(followUpMessage);
    const followUpRes = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#sendButton").click();
    expect((await followUpRes).status()).toBe(200);

    expect(promptPosts.length).toBe(2);
    expect(promptPosts[1].tabId).toBe(nextTabId);
    expect(promptPosts[1].message).toBe(followUpMessage);

    // Continuity recovery is cleared and the original /new submission retired on sourceTabId.
    const storedAfter = await page.evaluate((key) => {
      try { return JSON.parse(localStorage.getItem(key) || "null")?.failedSend || null; } catch { return null; }
    }, MOBILE_CONTINUITY_STORAGE_KEY);
    expect(storedAfter).toBeNull();

    const freshSource = await openTabPage(context, server.desktopOrigin, sourceTabId);
    expect(await freshSource.inputValue("#promptInput")).toBe("");
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});

test("mobile-v2 /new retry keeps user navigation and newer edits when tab changes before late response", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const sourceTabId = initialTabs[0].id;

    // Create a second live thread on the server so the user can navigate to it mid-retry.
    const createSecond = await fetch(`${server.desktopOrigin}/api/new-session?tab=${encodeURIComponent(sourceTabId)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(10_000),
    });
    expect(createSecond.ok).toBe(true);
    const secondPayload = await createSecond.json();
    const peerTabId = secondPayload?.data?.nextTabId;
    expect(typeof peerTabId).toBe("string");
    expect(peerTabId).not.toBe(sourceTabId);

    const opened = await openMobileV2TabPage(browser, server.desktopOrigin, sourceTabId);
    context = opened.context;
    const page = opened.page;

    await page.locator("#promptInput").fill("/new");
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, "/new"]);

    await context.setOffline(true);
    await page.locator("#sendButton").click();
    await expect(page.locator("#mobileFailedSendRecovery")).toBeVisible();
    await context.setOffline(false);

    let releaseRetry;
    let ackReady;
    const readyPromise = new Promise((resolve) => { ackReady = resolve; });
    const gatePromise = new Promise((resolve) => { releaseRetry = resolve; });
    let createdTabId = null;
    const promptPosts = [];

    await page.route("**/api/prompt*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const bodyText = request.postData() || "";
      assertNoLocalRefs(bodyText, "mobile-v2 late-nav /api/prompt");
      const parsedBody = request.postDataJSON();
      promptPosts.push({ tabId: url.searchParams.get("tab"), message: parsedBody?.message });
      const response = await route.fetch({ timeout: 10_000 });
      if (parsedBody?.message === "/new" && response.status() === 200) {
        const json = await response.json();
        createdTabId = json?.data?.nextTabId || null;
        ackReady();
        await gatePromise;
      }
      await route.fulfill({ response });
    });

    const retryResPromise = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#mobileFailedSendRetryButton").click();
    await readyPromise;
    expect(typeof createdTabId).toBe("string");
    expect(createdTabId).not.toBe(sourceTabId);
    expect(createdTabId).not.toBe(peerTabId);

    // Navigate to peerTabId in mobile v2 and type a draft before the held /new response lands.
    const phoneNav = page.getByRole("navigation", { name: "Phone destinations" });
    await phoneNav.getByRole("button", { name: "Sessions", exact: true }).click();
    await expect(page.locator("#mobileSessionsRoute")).toBeVisible();
    await page.locator(`#mobileSessionsList [data-tab-id="${peerTabId}"] .mobile-session-select`).click();
    await expect(page.locator("#mobileSessionsRoute")).toBeHidden();
    await expect(page.locator(`#tabBar [data-tab-id="${peerTabId}"]`)).toHaveClass(/\bactive\b/);

    const peerDraft = "stay on peer thread draft";
    await page.locator("#promptInput").fill(peerDraft);
    await expect(page.locator("#promptInput")).toHaveValue(peerDraft);

    releaseRetry();
    expect((await retryResPromise).status()).toBe(200);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    // Recovery must clear, new thread must be listed, and active selection + peer draft must remain intact.
    await expect(page.locator("#mobileFailedSendRecovery")).toBeHidden();
    await expect(page.locator(`#tabBar [data-tab-id="${createdTabId}"]`)).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator(`#tabBar [data-tab-id="${peerTabId}"]`)).toHaveClass(/\bactive\b/);
    await expect(page.locator("#promptInput")).toHaveValue(peerDraft);

    // Sending from peerTabId must still target peerTabId, not the background-created thread.
    const peerSendRes = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#sendButton").click();
    expect((await peerSendRes).status()).toBe(200);
    expect(promptPosts.length).toBe(2);
    expect(promptPosts[1]).toEqual({ tabId: peerTabId, message: peerDraft });

    // The retired /new draft on sourceTabId must stay cleared on fresh reload.
    const freshSource = await openTabPage(context, server.desktopOrigin, sourceTabId);
    expect(await freshSource.inputValue("#promptInput")).toBe("");
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});

test("mobile-v2 /new retry preserves newer retyped /new draft after background tab switch", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const sourceTabId = initialTabs[0].id;

    // Create a second live thread so the user can switch away after retyping /new.
    const createSecond = await fetch(`${server.desktopOrigin}/api/new-session?tab=${encodeURIComponent(sourceTabId)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(10_000),
    });
    expect(createSecond.ok).toBe(true);
    const secondPayload = await createSecond.json();
    const peerTabId = secondPayload?.data?.nextTabId;
    expect(typeof peerTabId).toBe("string");
    expect(peerTabId).not.toBe(sourceTabId);

    const opened = await openMobileV2TabPage(browser, server.desktopOrigin, sourceTabId);
    context = opened.context;
    const page = opened.page;

    await page.locator("#promptInput").fill("/new");
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, "/new"]);

    await context.setOffline(true);
    await page.locator("#sendButton").click();
    await expect(page.locator("#mobileFailedSendRecovery")).toBeVisible();
    await expect(page.locator("#promptInput")).toHaveValue("/new");
    await context.setOffline(false);

    let releaseRetry;
    let ackReady;
    const readyPromise = new Promise((resolve) => { ackReady = resolve; });
    const gatePromise = new Promise((resolve) => { releaseRetry = resolve; });
    let createdTabId = null;

    await page.route("**/api/prompt*", async (route) => {
      const request = route.request();
      assertNoLocalRefs(request.postData() || "", "mobile-v2 background retype /api/prompt");
      const parsedBody = request.postDataJSON();
      const response = await route.fetch({ timeout: 10_000 });
      if (parsedBody?.message === "/new" && response.status() === 200) {
        const json = await response.json();
        createdTabId = json?.data?.nextTabId || null;
        ackReady();
        await gatePromise;
      }
      await route.fulfill({ response });
    });

    const retryResPromise = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#mobileFailedSendRetryButton").click();
    await readyPromise;
    expect(typeof createdTabId).toBe("string");

    // While manual Retry response is held, type different text and persist it, then retype /new as a newer version and persist it.
    const intermediateText = "synthetic intermediate draft before retype";
    await page.locator("#promptInput").fill(intermediateText);
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, intermediateText]);

    await page.locator("#promptInput").fill("/new");
    await page.waitForFunction(
      ([k]) => {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || "null");
          for (const cat of Object.values(parsed?.catalogs || {})) {
            for (const comp of Object.values(cat?.composerVersions || {})) {
              if (comp?.text === "/new" && Number(comp?.version) >= 3) return true;
            }
          }
        } catch {}
        return false;
      },
      [WORKSPACE_DRAFT_STORAGE_KEY],
    );

    // Navigate to peerTabId before releasing the held Retry response.
    const phoneNav = page.getByRole("navigation", { name: "Phone destinations" });
    await phoneNav.getByRole("button", { name: "Sessions", exact: true }).click();
    await expect(page.locator("#mobileSessionsRoute")).toBeVisible();
    await page.locator(`#mobileSessionsList [data-tab-id="${peerTabId}"] .mobile-session-select`).click();
    await expect(page.locator("#mobileSessionsRoute")).toBeHidden();
    await expect(page.locator(`#tabBar [data-tab-id="${peerTabId}"]`)).toHaveClass(/\bactive\b/);

    // Let foreground tab reconciliation observe the settled createdTabId before the held Retry response arrives
    // (mirrors normal SSE/reconcile ordering when a response is delayed after server commit).
    await expect.poll(async () => {
      const latestTabs = await fetchTabs(server.desktopOrigin);
      const created = latestTabs.find((t) => t.id === createdTabId);
      return Boolean(created?.running && created?.pid);
    }, { timeout: 10_000 }).toBe(true);
    const syncedTabsRes = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/tabs");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    expect((await syncedTabsRes).status()).toBe(200);
    await expect(page.locator(`#tabBar [data-tab-id="${createdTabId}"]`)).toHaveCount(1, { timeout: 10_000 });

    releaseRetry();
    expect((await retryResPromise).status()).toBe(200);
    await expect(page.locator("#mobileFailedSendRecovery")).toBeHidden();
    await expect(page.locator(`#tabBar [data-tab-id="${peerTabId}"]`)).toHaveClass(/\bactive\b/);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    // Returning to sourceTabId must still display the newer local /new draft, and fresh reload must preserve it too.
    await phoneNav.getByRole("button", { name: "Sessions", exact: true }).click();
    await expect(page.locator("#mobileSessionsRoute")).toBeVisible();
    await page.locator(`#mobileSessionsList [data-tab-id="${sourceTabId}"] .mobile-session-select`).click();
    await expect(page.locator("#mobileSessionsRoute")).toBeHidden();
    await expect(page.locator(`#tabBar [data-tab-id="${sourceTabId}"]`)).toHaveClass(/\bactive\b/);
    await expect(page.locator("#promptInput")).toHaveValue("/new");

    const freshSource = await openTabPage(context, server.desktopOrigin, sourceTabId);
    expect(await freshSource.inputValue("#promptInput")).toBe("/new");

    // Active-tab variant: retype same prompt as a newer version while staying on sourceTabId during held Retry.
    await freshSource.close();
    await page.unroute("**/api/prompt*");
    const activeRepeatPrompt = "synthetic active repeat prompt";
    await page.locator("#promptInput").fill(activeRepeatPrompt);
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, activeRepeatPrompt]);
    await context.setOffline(true);
    await page.locator("#sendButton").click();
    await expect(page.locator("#mobileFailedSendRecovery")).toBeVisible();
    await context.setOffline(false);

    let releaseActiveRetry;
    let activeAckReady;
    const activeReadyPromise = new Promise((resolve) => { activeAckReady = resolve; });
    const activeGatePromise = new Promise((resolve) => { releaseActiveRetry = resolve; });

    await page.route("**/api/prompt*", async (route) => {
      const request = route.request();
      assertNoLocalRefs(request.postData() || "", "mobile-v2 active retype /api/prompt");
      const parsedBody = request.postDataJSON();
      const response = await route.fetch({ timeout: 10_000 });
      if (parsedBody?.message === activeRepeatPrompt && response.status() === 200) {
        activeAckReady();
        await activeGatePromise;
      }
      await route.fulfill({ response });
    });

    const activeRetryRes = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#mobileFailedSendRetryButton").click();
    await activeReadyPromise;

    const activeIntermediate = "synthetic active intermediate draft";
    await page.locator("#promptInput").fill(activeIntermediate);
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, activeIntermediate]);
    await page.locator("#promptInput").fill(activeRepeatPrompt);
    await page.waitForFunction(
      ([k, target]) => {
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || "null");
          for (const cat of Object.values(parsed?.catalogs || {})) {
            for (const comp of Object.values(cat?.composerVersions || {})) {
              if (comp?.text === target && Number(comp?.version) >= 6) return true;
            }
          }
        } catch {}
        return false;
      },
      [WORKSPACE_DRAFT_STORAGE_KEY, activeRepeatPrompt],
    );

    releaseActiveRetry();
    expect((await activeRetryRes).status()).toBe(200);
    await expect(page.locator("#mobileFailedSendRecovery")).toBeHidden();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(page.locator("#promptInput")).toHaveValue(activeRepeatPrompt);

    const freshAfterActive = await openTabPage(context, server.desktopOrigin, sourceTabId);
    expect(await freshAfterActive.inputValue("#promptInput")).toBe(activeRepeatPrompt);
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});

test("mobile-v2 /new retry preserves transcript search focus while new tab refresh is held", async ({ browser }) => {
  test.setTimeout(60_000);
  const server = await createDisposablePerfServer({ sessionCount: 12, primingDelayMs: 40 });
  let context = null;
  try {
    await server.startCold();
    const initialTabs = await fetchTabs(server.desktopOrigin);
    expect(initialTabs.length).toBe(1);
    const sourceTabId = initialTabs[0].id;

    const opened = await openMobileV2TabPage(browser, server.desktopOrigin, sourceTabId);
    context = opened.context;
    const page = opened.page;

    await page.locator("#promptInput").fill("/new");
    await page.waitForFunction(([k, v]) => localStorage.getItem(k)?.includes(v), [WORKSPACE_DRAFT_STORAGE_KEY, "/new"]);

    await context.setOffline(true);
    await page.locator("#sendButton").click();
    await expect(page.locator("#mobileFailedSendRecovery")).toBeVisible();
    await context.setOffline(false);

    let releaseMessages;
    let messagesHeldReady;
    const heldMessagesPromise = new Promise((resolve) => { messagesHeldReady = resolve; });
    const messagesGate = new Promise((resolve) => { releaseMessages = resolve; });
    let nextTabId = null;
    let holdNextTabMessages = false;

    await page.route("**/api/prompt*", async (route) => {
      const request = route.request();
      assertNoLocalRefs(request.postData() || "", "mobile-v2 search focus /api/prompt");
      const parsedBody = request.postDataJSON();
      const response = await route.fetch({ timeout: 10_000 });
      if (parsedBody?.message === "/new" && response.status() === 200) {
        const json = await response.json();
        nextTabId = json?.data?.nextTabId || null;
        holdNextTabMessages = Boolean(nextTabId);
      }
      await route.fulfill({ response });
    });

    await page.route("**/api/messages*", async (route) => {
      const url = new URL(route.request().url());
      if (holdNextTabMessages && nextTabId && url.searchParams.get("tab") === nextTabId) {
        holdNextTabMessages = false;
        const response = await route.fetch({ timeout: 10_000 });
        messagesHeldReady();
        await messagesGate;
        await route.fulfill({ response });
        return;
      }
      await route.continue();
    });

    await page.locator("#mobileFailedSendRetryButton").click();
    await heldMessagesPromise;
    expect(typeof nextTabId).toBe("string");
    expect(nextTabId).not.toBe(sourceTabId);
    await expect(page.locator(`#tabBar [data-tab-id="${nextTabId}"]`)).toHaveClass(/\bactive\b/, { timeout: 10_000 });
    // Let switchTab's initial deferred focus frame settle while refreshAll is held.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

    // Open transcript search via Ctrl+F and type into it while refreshAll is still pending.
    await page.keyboard.press("Control+f");
    await expect(page.locator("#chatSearchBar")).toBeVisible();
    await expect(page.locator("#chatSearchInput")).toBeFocused();
    await page.keyboard.type("search-needle");
    await expect(page.locator("#chatSearchInput")).toHaveValue("search-needle");

    const releasedMessagesRes = page.waitForResponse((res) => {
      const url = new URL(res.url());
      return url.pathname === "/api/messages" && url.searchParams.get("tab") === nextTabId;
    });
    releaseMessages();
    expect((await releasedMessagesRes).status()).toBe(200);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r)))));

    // Focus must remain in transcript search and continued typing must go there, not #promptInput.
    await expect(page.locator("#chatSearchInput")).toBeFocused();
    await page.keyboard.type(" more");
    await expect(page.locator("#chatSearchInput")).toHaveValue("search-needle more");
    await expect(page.locator("#promptInput")).toHaveValue("");

    // Positive control: closing search and sending ordinary /new switches to a third thread and focuses #promptInput.
    await page.unroute("**/api/prompt*");
    await page.unroute("**/api/messages*");
    await page.keyboard.press("Escape");
    await expect(page.locator("#chatSearchBar")).toBeHidden();
    await page.locator("#promptInput").fill("/new");
    const ordinaryNewRes = page.waitForResponse((res) => new URL(res.url()).pathname === "/api/prompt");
    await page.locator("#sendButton").click();
    const ordinaryPayload = await (await ordinaryNewRes).json();
    const thirdTabId = ordinaryPayload?.data?.nextTabId;
    expect(typeof thirdTabId).toBe("string");
    expect(thirdTabId).not.toBe(nextTabId);
    await expect(page.locator(`#tabBar [data-tab-id="${thirdTabId}"]`)).toHaveClass(/\bactive\b/, { timeout: 10_000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(page.locator("#promptInput")).toBeFocused();
  } finally {
    await context?.close().catch(() => {});
    await server.close();
  }
});
