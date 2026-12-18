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
