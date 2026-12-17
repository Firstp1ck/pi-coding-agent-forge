import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { newReturningContext } from "./returning-browser-fixture.mjs";
import { test } from "./session-fixture.mjs";
const defaultModel = "fake-model";
const alternateModel = "fake-model-alt";
const streamPrompt = "fixture continuity delayed stream";
const streamText = "continuity stream complete";

test.use({
  video: "off", serviceWorkers: "block", viewport: { width: 1440, height: 900 },
  reducedMotion: "reduce", actionTimeout: 8_000,
  ...(process.env.PI_WEBUI_TEST_CHROMIUM ? { launchOptions: { executablePath: process.env.PI_WEBUI_TEST_CHROMIUM } } : {}),
});
test.setTimeout(45_000);

function tabButton(page, id) {
  return page.locator(`#tabBar [data-tab-id="${id}"] .terminal-tab-button`);
}

async function selectTab(page, id) {
  await tabButton(page, id).click();
  await expect(tabButton(page, id)).toHaveAttribute("aria-selected", "true");
}

function waitForPost(page, pathname) {
  return page.waitForResponse((response) => new URL(response.url()).pathname === pathname && response.request().method() === "POST", { timeout: 8_000 });
}

async function expectPost(responsePromise, tabId, body) {
  const response = await responsePromise;
  expect(response.ok(), await response.text()).toBe(true);
  expect(new URL(response.url()).searchParams.get("tab")).toBe(tabId);
  expect(response.request().postDataJSON()).toMatchObject(body);
  return response.json();
}

async function state(ownership, tabId) {
  return ownership.api(`/api/state?tab=${encodeURIComponent(tabId)}`);
}

async function chooseFooterModel(page, tabId, id) {
  await page.locator("#statusBar .footer-model, #statusBar .footer-tui-model").first().click();
  const picker = page.locator("#statusBar .footer-model-picker");
  await expect(picker).toBeVisible();
  const response = waitForPost(page, "/api/model");
  await picker.locator(`[data-footer-model-key="fake/${id}"]`).click();
  await expectPost(response, tabId, { provider: "fake", modelId: id });
  await expect(page.locator("#statusBar .footer-model, #statusBar .footer-tui-model").first()).toContainText(id);
}

async function chooseFooterThinking(page, tabId, level) {
  await page.locator("#statusBar .footer-thinking").first().click();
  const picker = page.locator("#statusBar .footer-thinking-picker");
  await expect(picker).toBeVisible();
  const response = waitForPost(page, "/api/thinking");
  await picker.locator(`[data-footer-thinking-level="${level}"]`).click();
  await expectPost(response, tabId, { level });
  await expect(page.locator("#statusBar .footer-thinking").first()).toContainText(level);
}

test.beforeEach(async ({ page, ownership }) => {
  await page.route("**/api/scoped-models?*", async (route) => {
    await route.fulfill({
      json: {
        ok: true,
        data: {
          models: [
            { provider: "fake", id: defaultModel, name: "Fake Model", reasoning: true },
            { provider: "fake", id: alternateModel, name: "Fake Model Alt", reasoning: true },
          ],
          patterns: [`fake/${defaultModel}`, `fake/${alternateModel}`],
          source: "global",
        },
      },
    });
  });
  await page.goto(`${ownership.baseURL}/?tab=${encodeURIComponent(ownership.tabs[0].id)}`);
  await expect(page.locator("#promptInput")).toBeVisible();
  await expect(page.locator("#chat")).toContainText("fake answer");
  await expect(page.locator("#eventLog")).toContainText("connected to");
  await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(2);
});

test.afterEach(async ({ page }, testInfo) => {
  if (!page.isClosed()) {
    const path = testInfo.outputPath("session-ownership.png");
    await page.screenshot({ path, animations: "disabled" });
    await testInfo.attach("session ownership browser", { path, contentType: "image/png" });
  }
});

test("footer model and thinking choices remain thread-bounded across real session tabs", async ({ page, ownership }) => {
  const [source, peer] = ownership.tabs;
  const initialSource = await state(ownership, source.id);
  const initialPeer = await state(ownership, peer.id);
  expect(initialSource.sessionId).not.toBe(initialPeer.sessionId);

  await chooseFooterModel(page, source.id, alternateModel);
  await chooseFooterThinking(page, source.id, "high");
  expect((await state(ownership, source.id)).model).toEqual({ provider: "fake", id: alternateModel });
  expect((await state(ownership, source.id)).thinkingLevel).toBe("high");
  expect((await state(ownership, peer.id)).model).toEqual({ provider: "fake", id: defaultModel });
  expect((await state(ownership, peer.id)).thinkingLevel).toBe("off");

  await selectTab(page, peer.id);
  await expect(page.locator("#statusBar .footer-model, #statusBar .footer-tui-model").first()).toContainText(defaultModel);
  await expect(page.locator("#statusBar .footer-thinking").first()).toContainText("off");
  await chooseFooterModel(page, peer.id, alternateModel);
  await chooseFooterModel(page, peer.id, defaultModel);

  await selectTab(page, source.id);
  await expect(page.locator("#statusBar .footer-model, #statusBar .footer-tui-model").first()).toContainText(alternateModel);
  await expect(page.locator("#statusBar .footer-thinking").first()).toContainText("high");
  expect((await state(ownership, source.id)).sessionId).toBe(initialSource.sessionId);
  expect((await state(ownership, peer.id)).sessionId).toBe(initialPeer.sessionId);
  expect((await state(ownership, source.id)).model.id).toBe(alternateModel);
  expect((await state(ownership, peer.id)).model.id).toBe(defaultModel);
  expect((await ownership.api("/api/webui-defaults")).persisted).toEqual({
    model: null,
    thinkingLevel: null,
    thinkingOutputVisible: null,
  });
});

test("Controls WebUI defaults configure new threads and thinking output without changing open threads", async ({ page, ownership }) => {
  const [source, peer] = ownership.tabs;
  await page.locator("#sidePanelSectionToggleControls").click();
  await expect(page.locator("#sessionControlsTitle")).toHaveText("WebUI defaults");

  const altValue = JSON.stringify({ provider: "fake", modelId: alternateModel });
  await page.locator("#modelSelect").selectOption(altValue);
  const saveModel = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/webui-defaults" && response.request().method() === "PUT");
  await page.locator("#setModelButton").click();
  expect((await saveModel).ok()).toBe(true);

  await page.locator("#thinkingSelect").selectOption("medium");
  const saveThinking = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/webui-defaults" && response.request().method() === "PUT");
  await page.locator("#setThinkingButton").click();
  expect((await saveThinking).ok()).toBe(true);

  const saveOutput = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/webui-defaults" && response.request().method() === "PUT");
  await page.locator("#thinkingVisibilityToggle").uncheck();
  expect((await saveOutput).ok()).toBe(true);

  // Open threads MUST keep their own model & effort untouched.
  expect((await state(ownership, source.id)).model).toEqual({ provider: "fake", id: defaultModel });
  expect((await state(ownership, source.id)).thinkingLevel).toBe("off");
  expect((await state(ownership, peer.id)).model).toEqual({ provider: "fake", id: defaultModel });
  expect((await state(ownership, peer.id)).thinkingLevel).toBe("off");

  // Reload preserves saved WebUI defaults in Controls.
  await page.reload();
  await expect(page.locator("#promptInput")).toBeVisible();
  await page.locator("#sidePanelSectionToggleControls").click();
  await expect(page.locator("#modelSelect")).toHaveValue(altValue);
  await expect(page.locator("#thinkingSelect")).toHaveValue("medium");
  await expect(page.locator("#thinkingVisibilityToggle")).not.toBeChecked();

  // Newly created thread inherits saved WebUI defaults.
  const created = (await ownership.api("/api/tabs", {})).tab;
  const createdState = await state(ownership, created.id);
  expect(createdState.model).toEqual({ provider: "fake", id: alternateModel });
  expect(createdState.thinkingLevel).toBe("medium");
});

test("new_session and /new open separate threads, keep source intact, keep SSE usable, and do not steal remote or switched focus", async ({ browser, page, ownership }, testInfo) => {
  const [source, peer] = ownership.tabs;
  const initialSource = await state(ownership, source.id);
  const initialPeer = await state(ownership, peer.id);

  // Open a second isolated browser context on the same server to verify remote focus stays untouched.
  const remoteContext = await newReturningContext(browser, {
    viewport: { width: 1440, height: 900 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  try {
    const remotePage = await remoteContext.newPage();
    await remotePage.goto(ownership.baseURL);
    await expect(remotePage.locator("#promptInput")).toBeVisible();
    await selectTab(remotePage, peer.id);
    const remoteDraft = "Remote peer draft stays untouched.";
    await remotePage.locator("#promptInput").fill(remoteDraft);

    const sourceDraft = "Source draft survives New session.";
    await page.locator("#promptInput").fill(sourceDraft);
    if (!await page.locator("#newSessionButton").isVisible()) await page.locator("#composerActionsButton").click();
    await page.locator("#newSessionButton").click();
    await expect(page.locator("#confirmationDialog")).toBeVisible();
    await expect(page.locator("#confirmationDialog")).toContainText(/new thread/i);
    await expect(page.locator("#confirmationDialog")).toContainText(/stays open and unchanged/i);

    const createdPost = waitForPost(page, "/api/new-session");
    await page.locator("#confirmationConfirmButton").click();
    const createdPayload = await expectPost(createdPost, source.id, {});
    const newTabId = createdPayload.data?.nextTabId;
    expect(newTabId).toBeTruthy();
    expect(newTabId).not.toBe(source.id);
    expect(createdPayload.data?.sourceTab?.id).toBe(source.id);
    expect(createdPayload.data?.tab?.cwd).toBe(source.cwd);

    await expect(tabButton(page, newTabId)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(3);
    await expect(page.locator("#promptInput")).toHaveValue("");
    expect((await state(ownership, source.id)).sessionId).toBe(initialSource.sessionId);

    // SSE streaming works in the newly created thread.
    await page.locator("#promptInput").fill(streamPrompt);
    const sent = waitForPost(page, "/api/prompt");
    await page.locator("#sendButton").click();
    await expectPost(sent, newTabId, { message: streamPrompt });
    await expect(page.locator("#chat .message.assistant.streaming")).toContainText("continuity", { timeout: 8_000 });
    await expect(page.locator("#chat .message.assistant:not(.streaming)").last()).toContainText(streamText);
    await expect(page.locator("#abortButton")).toBeHidden();

    // Remote browser kept its own selection and unsent draft.
    await expect(tabButton(remotePage, peer.id)).toHaveAttribute("aria-selected", "true");
    await expect(remotePage.locator("#promptInput")).toHaveValue(remoteDraft);

    // Switching back to source preserves source draft, sessionId, and SSE usability.
    await selectTab(page, source.id);
    await expect(page.locator("#promptInput")).toHaveValue(sourceDraft);
    expect((await state(ownership, source.id)).sessionId).toBe(initialSource.sessionId);

    // Native /new via composer also opens a separate thread and leaves source intact.
    await page.locator("#promptInput").fill("/new");
    const slashPost = waitForPost(page, "/api/prompt");
    await page.locator("#sendButton").click();
    const slashPayload = await expectPost(slashPost, source.id, { message: "/new" });
    const slashTabId = slashPayload.data?.nextTabId;
    expect(slashTabId).toBeTruthy();
    expect(slashTabId).not.toBe(source.id);
    expect(slashTabId).not.toBe(newTabId);
    await expect(tabButton(page, slashTabId)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(4);
    expect((await state(ownership, source.id)).sessionId).toBe(initialSource.sessionId);

    // Source selection change before a delayed /api/new-session ack must not steal focus.
    let releaseDelayed;
    const delayedSeen = new Promise((resolve) => {
      page.route("**/api/new-session*", async (route) => {
        const response = await route.fetch();
        resolve();
        await new Promise((done) => { releaseDelayed = done; });
        await route.fulfill({ response });
      });
    });
    await selectTab(page, source.id);
    if (!await page.locator("#newSessionButton").isVisible()) await page.locator("#composerActionsButton").click();
    await page.locator("#newSessionButton").click();
    await expect(page.locator("#confirmationDialog")).toBeVisible();
    await page.locator("#confirmationConfirmButton").click();
    await delayedSeen;
    await selectTab(page, peer.id);
    releaseDelayed();
    await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(5);
    await expect(tabButton(page, peer.id)).toHaveAttribute("aria-selected", "true");
    await page.unroute("**/api/new-session*");

    const screenshot = testInfo.outputPath("separate-new-session-sse.png");
    await page.screenshot({ path: screenshot, animations: "disabled" });
    await testInfo.attach("separate new session and SSE isolation", { path: screenshot, contentType: "image/png" });
    expect((await state(ownership, peer.id)).sessionId).toBe(initialPeer.sessionId);
    await expect(page.locator("#chat")).not.toContainText(streamText);
  } finally {
    await remoteContext.close();
  }
});

test("new_session with explicit parentSession replaces the current session and keeps SSE usable in the same tab", async ({ page, ownership }, testInfo) => {
  const [source, peer] = ownership.tabs;
  const initialSource = await state(ownership, source.id);
  const initialPeer = await state(ownership, peer.id);
  const replaced = await page.request.post(`${ownership.baseURL}/api/new-session?tab=${encodeURIComponent(source.id)}`, {
    data: { parentSession: initialSource.sessionFile || "explicit-parent-session" },
  });
  expect(replaced.ok()).toBe(true);
  const replacedPayload = await replaced.json();
  expect(replacedPayload.data?.nextTabId).toBeUndefined();
  await expect.poll(async () => (await state(ownership, source.id)).sessionId).not.toBe(initialSource.sessionId);
  await expect(tabButton(page, source.id)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(2);

  await page.locator("#promptInput").fill(streamPrompt);
  const sent = waitForPost(page, "/api/prompt");
  await page.locator("#sendButton").click();
  await expectPost(sent, source.id, { message: streamPrompt });
  // The live delta proves delivery before a settlement snapshot can refresh it.
  await expect(page.locator("#chat .message.assistant.streaming")).toContainText("continuity", { timeout: 8_000 });
  await expect(page.locator("#chat .message.assistant:not(.streaming)").last()).toContainText(streamText);
  await expect(page.locator("#abortButton")).toBeHidden();
  const screenshot = testInfo.outputPath("same-tab-sse.png");
  await page.screenshot({ path: screenshot, animations: "disabled" });
  await testInfo.attach("settled SSE after explicit-parent session replacement", { path: screenshot, contentType: "image/png" });
  expect((await state(ownership, peer.id)).sessionId).toBe(initialPeer.sessionId);
  await selectTab(page, peer.id);
  await expect(page.locator("#chat")).not.toContainText(streamText);
});

test("resume opens a new tab and preserves the source session and unsent draft", async ({ page, ownership }) => {
  const [source] = ownership.tabs;
  const original = await state(ownership, source.id);
  const draft = "Source draft stays here\nwith its second line.";
  await page.locator("#promptInput").fill(draft);
  if (!await page.locator("#optionsMenuButton").isVisible()) await page.locator("#composerActionsButton").click();
  await page.locator("#optionsMenuButton").click();
  await page.locator("#optionsSessionSubmenuButton").focus();
  await page.locator("#optionsSessionSubmenuButton").press("ArrowRight");
  await page.locator("#optionsResumeButton").click();
  await expect(page.locator("#nativeCommandTitle")).toHaveText("Resume a session");
  await page.locator(".native-selector-item").filter({ hasText: "Ownership resume target" }).click();
  const resumed = waitForPost(page, "/api/switch-session");
  await page.locator("#nativeCommandActions").getByRole("button", { name: "Resume", exact: true }).click();
  const payload = await expectPost(resumed, source.id, { sessionPath: ownership.sessionPath });
  const newTab = payload.data.tab;
  expect(ownership.tabs.map((tab) => tab.id)).not.toContain(newTab.id);
  await expect(tabButton(page, newTab.id)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator('#tabBar [role="tab"]')).toHaveCount(3);
  await expect(page.locator("#promptInput")).toHaveValue("");
  const resumedState = await state(ownership, newTab.id);
  expect(resumedState.sessionFile).toBe(ownership.sessionPath);
  expect(resumedState.sessionId).not.toBe(original.sessionId);
  await page.locator("#promptInput").fill("Resumed tab has its own draft.");
  await selectTab(page, source.id);
  await expect(page.locator("#promptInput")).toHaveValue(draft);
  expect((await state(ownership, source.id)).sessionId).toBe(original.sessionId);
  await selectTab(page, newTab.id);
  await expect(page.locator("#promptInput")).toHaveValue("Resumed tab has its own draft.");
});

test("two initially idle tabs discover a background approval without a test metadata refresh", async ({ page, ownership }) => {
  const [source, target] = ownership.tabs;
  await expect(tabButton(page, source.id)).toHaveAttribute("aria-label", /Idle/);
  await expect(tabButton(page, target.id)).toHaveAttribute("aria-label", /Idle/);
  expect((await state(ownership, source.id)).isStreaming).toBe(false);
  expect((await state(ownership, target.id)).isStreaming).toBe(false);
  const draft = "Foreground draft survives background approval.";
  await page.locator("#promptInput").fill(draft);

  // No test-side GET /api/tabs, navigation, reload or explicit refresh may
  // reveal this blocker. The application's idle reconciliation must find it.
  const accepted = await ownership.api(`/api/prompt?tab=${encodeURIComponent(target.id)}`, {
    message: "fixture mobile blocker", requestId: `ownership-${randomUUID()}`,
  });
  expect(accepted.output).toBe("mobile blocker fixture accepted");
  await expect(tabButton(page, target.id)).toHaveAttribute("aria-label", /Blocked/, { timeout: 16_000 });
  await expect(tabButton(page, source.id)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#promptInput")).toHaveValue(draft);
  await selectTab(page, target.id);
  await expect(page.locator("#dialogTitle")).toHaveText("Fixture blocker");
  const approval = waitForPost(page, "/api/extension-ui-response");
  await page.locator("#dialogActions").getByRole("button", { name: "Yes", exact: true }).click();
  await expectPost(approval, target.id, { id: "fixture_blocker_12345678", confirmed: true });
  await expect(page.locator("#dialog")).toBeHidden();
  await selectTab(page, source.id);
  await expect(page.locator("#promptInput")).toHaveValue(draft);
});
