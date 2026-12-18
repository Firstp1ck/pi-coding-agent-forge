import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "./returning-browser-fixture.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const serverScript = join(root, "bin", "pi-webui.mjs");
const fakePi = join(root, "tests", "fixtures", "fake-pi.mjs");

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

let child;
let baseURL;
let tempRoot;
let baseTabId;
let projectDirs;
let output = "";

async function resetServerState() {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const prefsResponse = await fetch(`${baseURL}/api/interface-preferences`);
    expect(prefsResponse.ok).toBe(true);
    const prefsPayload = await prefsResponse.json();
    const currentGroups = prefsPayload?.data?.layout?.terminalTabs?.customGroups ?? null;
    if (currentGroups === null) break;
    const resetPrefs = await fetch(`${baseURL}/api/interface-preferences`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedLayoutRevision: prefsPayload.data.layoutRevision,
        layout: { version: 3, terminalTabs: { customGroups: null } },
      }),
    });
    if (resetPrefs.status === 409 && attempt < 2) continue;
    expect(resetPrefs.ok).toBe(true);
    break;
  }

  const tabsResponse = await fetch(`${baseURL}/api/tabs`);
  expect(tabsResponse.ok).toBe(true);
  const openTabs = (await tabsResponse.json())?.data?.tabs || [];
  let keepTab = openTabs.find((tab) => tab.id === baseTabId) || null;
  if (!keepTab) {
    const created = await fetch(`${baseURL}/api/tabs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cwd: tempRoot }),
    });
    expect(created.ok).toBe(true);
    keepTab = (await created.json()).data.tab;
    baseTabId = keepTab.id;
  }
  const extraIds = openTabs.map((tab) => tab.id).filter((id) => id && id !== keepTab.id);
  if (extraIds.length > 0) {
    const closed = await fetch(`${baseURL}/api/tabs/close`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: extraIds }),
    });
    expect(closed.ok).toBe(true);
  }
}

test.beforeAll(async () => {
  const port = await freePort();
  tempRoot = await mkdtemp(join(tmpdir(), "pi-webui-session-summary-"));
  projectDirs = {
    secondary: join(tempRoot, "project-secondary"),
    inactiveTarget: join(tempRoot, "project-inactive-target"),
    inactiveActive: join(tempRoot, "project-inactive-active"),
  };
  await Promise.all(Object.values(projectDirs).map((dir) => mkdir(dir, { recursive: true })));
  baseURL = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [serverScript, "--cwd", tempRoot, "--host", "127.0.0.1", "--port", String(port), "--pi", fakePi], {
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PI_WEBUI_RPC_SUPERVISOR: "0",
      PI_CODING_AGENT_DIR: join(tempRoot, "agent"),
      PI_WEBUI_SETTINGS_FILE: join(tempRoot, "settings.json"),
      PI_SESSION_SUMMARY_CONFIG_FILE: join(tempRoot, "session-summary.json"),
    },
  });
  child.stdout.on("data", (chunk) => { output += String(chunk); });
  child.stderr.on("data", (chunk) => { output += String(chunk); });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) });
      if (response.ok) {
        const tabsResponse = await fetch(`${baseURL}/api/tabs`, { signal: AbortSignal.timeout(1000) });
        if (!tabsResponse.ok) throw new Error(`Failed to read initial tabs: ${tabsResponse.status}`);
        const initialTabs = (await tabsResponse.json())?.data?.tabs || [];
        baseTabId = initialTabs[0]?.id || null;
        return;
      }
    } catch {
      // Wait for the isolated real server and fake RPC fixture.
    }
    await delay(100);
  }
  throw new Error(`Pi Web UI did not start:\n${output}`);
});

test.beforeEach(async () => {
  await resetServerState();
});

test.afterAll(async () => {
  if (child?.exitCode === null) child.kill("SIGTERM");
  if (child && child.exitCode === null) await new Promise((resolve) => child.once("exit", resolve));
  await rm(tempRoot, { recursive: true, force: true });
});

function preferencesData({ configured = false, summary = null } = {}) {
  return {
    version: 1,
    preferences: {
      version: 1,
      configured,
      enabled: false,
      model: { provider: "fake", modelId: "fake-model", thinkingLevel: "off" },
      prompts: { title: "Create a bounded title", summary: "Create a bounded Markdown summary" },
      input: { scope: "text-and-tool-names" },
      context: { injectLatest: false },
      title: { enabled: true, minSettledTurns: 3 },
    },
    models: [{ provider: "fake", id: "fake-model", name: "Fake Model", reasoning: false }],
    modelThinkingLevels: { "fake/fake-model": ["off"] },
    disclosure: {
      scope: "Active-branch user text, final assistant text, and tool names only.",
      cost: "One configured-model request with no fallback.",
      persistence: "Preferences and validated output are stored locally.",
    },
    summary: summary || (configured ? { version: 1, status: "idle", configured: true, enabled: false, durable: false, updatedAt: new Date().toISOString() } : null),
  };
}

function generatedSummaryResponse() {
  return {
    status: 200,
    payload: {
      ok: true,
      data: {
        requested: true,
        summary: {
          version: 1,
          status: "success",
          configured: true,
          enabled: false,
          durable: false,
          title: "Validated fixture title",
          summaryMarkdown: "## Goal\n\nKeep **validated Markdown** visible.\n\n<script>globalThis.summaryPwned = true</script>",
          updatedAt: new Date().toISOString(),
        },
      },
    },
  };
}

async function installSummaryRoutes(page, requests, { configured = false, summary = null, generate = generatedSummaryResponse } = {}) {
  const requestTabId = (route) => new URL(route.request().url()).searchParams.get("tab");
  requests.getTabs = [];
  requests.putTabs = [];
  requests.generateTabs = [];
  await page.route("**/api/commands?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, data: { commands: [
        { name: "summary", source: "extension", description: "Open the latest session summary" },
        { name: "summary-setup", source: "extension", description: "Configure session summaries" },
      ] } }),
    });
  });
  await page.route("**/api/session-summary/preferences?*", async (route) => {
    const method = route.request().method();
    const tabId = requestTabId(route);
    if (method === "GET") {
      requests.get += 1;
      requests.getTabs.push(tabId);
      const tabSummary = typeof summary === "function" ? summary(tabId) : summary;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: preferencesData({ configured, summary: tabSummary }) }) });
      return;
    }
    requests.putTabs.push(tabId);
    requests.put.push(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: preferencesData({ configured: true }) }) });
  });
  await page.route("**/api/session-summary/generate?*", async (route) => {
    const request = JSON.parse(route.request().postData() || "{}");
    requests.generateTabs.push(requestTabId(route));
    requests.generate.push(request);
    const response = await generate(request, requests.generate.length);
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      body: JSON.stringify(response.payload),
    });
  });
}

test("first click opens confirmed setup, cancel has no side effect, and save opens a non-blocking sanitized overlay", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [] };
  await installSummaryRoutes(page, requests);
  await page.goto(baseURL);

  const summaryButton = page.locator(".terminal-tab.active[data-tab-id] > .terminal-tab-actions > .terminal-tab-summary-button");
  await expect(summaryButton).toBeVisible();
  await summaryButton.evaluate((button) => button.click());
  await expect(page.locator("#nativeCommandDialog")).toBeVisible();
  await expect(page.locator("#nativeCommandTitle")).toHaveText("/summary-setup");
  await expect(page.locator("#nativeCommandBody")).toContainText("Privacy scope");
  expect(requests.put).toHaveLength(0);
  expect(requests.generate).toHaveLength(0);

  await page.locator("#nativeCommandActions").getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#nativeCommandDialog")).not.toBeVisible();
  expect(requests.put).toHaveLength(0);
  expect(requests.generate).toHaveLength(0);

  await summaryButton.evaluate((button) => button.click());
  await expect(page.locator("#nativeCommandDialog")).toBeVisible();
  await page.locator("#nativeCommandActions").getByRole("button", { name: "Save and generate" }).click();
  await expect(page.locator("#confirmationDialog")).toBeVisible();
  await expect(page.locator("#confirmationSummary")).toContainText("Active-branch user text");
  expect(requests.put).toHaveLength(0);
  expect(requests.generate).toHaveLength(0);
  await page.locator("#confirmationConfirmButton").click();

  await expect(page.locator("#sessionSummaryOverlay")).toBeVisible();
  await expect(page.locator("#sessionSummaryOverlay")).toHaveAttribute("aria-modal", "false");
  await expect(page.locator("#sessionSummaryOverlayTitle")).toHaveText("Validated fixture title");
  await expect(page.locator("#sessionSummaryOverlayBody h2")).toHaveText("Goal");
  await expect(page.locator("#sessionSummaryOverlayBody strong")).toHaveText("validated Markdown");
  await expect(page.locator("#sessionSummaryOverlayBody script")).toHaveCount(0);
  await expect(page.locator("#sessionSummaryOverlayBody")).toContainText("<script>globalThis.summaryPwned = true</script>");
  expect(await page.evaluate(() => globalThis.summaryPwned)).toBeUndefined();
  expect(requests.put).toHaveLength(1);
  expect(requests.put[0]).toMatchObject({ confirmed: true, preferences: { input: { scope: "text-and-tool-names" } } });
  expect(requests.generate).toEqual([{ refresh: true }]);

  await page.setViewportSize({ width: 390, height: 844 });
  const dimensions = await page.locator("#sessionSummaryOverlay").evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    right: element.getBoundingClientRect().right,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);
  expect(dimensions.right).toBeLessThanOrEqual(391);
});

test("typed summary commands stay native, preserve failures, reset sessions, restore focus, and close on tab switch", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [], prompt: [] };
  const initialSummary = {
    version: 1,
    status: "success",
    configured: true,
    enabled: false,
    durable: true,
    sessionId: "session-a",
    title: "Session A",
    summaryMarkdown: "## Previous success\n\nKeep this Markdown on refresh failure.",
    updatedAt: new Date().toISOString(),
  };
  let generationMode = "failure";
  await installSummaryRoutes(page, requests, {
    configured: true,
    summary: initialSummary,
    generate: async () => generationMode === "failure"
      ? { status: 503, payload: { ok: false, error: "Fixture provider unavailable" } }
      : {
          status: 200,
          payload: {
            ok: true,
            data: {
              requested: true,
              summary: {
                version: 1,
                status: "idle",
                configured: true,
                enabled: false,
                durable: true,
                sessionId: "session-b",
                updatedAt: new Date().toISOString(),
              },
            },
          },
        },
  });
  await page.route("**/api/prompt?*", async (route) => {
    requests.prompt.push(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: {} }) });
  });
  await page.goto(baseURL);
  await expect(page.locator(".terminal-tab.active[data-tab-id] > .terminal-tab-actions > .terminal-tab-summary-button")).toBeVisible();

  const prompt = page.locator("#promptInput");
  await prompt.fill("/summary");
  await prompt.press("Enter");
  await expect(page.locator("#sessionSummaryOverlay")).toBeVisible();
  await expect(page.locator("#sessionSummaryOverlayTitle")).toHaveText("Session A");
  await expect(page.locator("#sessionSummaryOverlayBody")).toContainText("Previous success");
  await expect(prompt).toHaveValue("");
  await expect(prompt).toBeFocused();
  expect(requests.generate).toHaveLength(0);
  expect(requests.prompt).toHaveLength(0);
  expect(await page.locator(".message.user").allTextContents()).not.toContainEqual(expect.stringContaining("/summary"));

  await page.keyboard.press("Escape");
  await expect(page.locator("#sessionSummaryOverlay")).toBeHidden();
  await expect(prompt).toBeFocused();

  await prompt.fill("/summary refresh");
  await prompt.press("Enter");
  await expect.poll(() => requests.generate.length).toBe(1);
  expect(requests.generate[0]).toEqual({ refresh: true });
  await expect(page.locator("#sessionSummaryOverlayStatus")).toContainText("Fixture provider unavailable");
  await expect(page.locator("#sessionSummaryOverlayBody")).toContainText("Keep this Markdown on refresh failure");
  expect(requests.prompt).toHaveLength(0);

  generationMode = "session-reset";
  await prompt.fill("/summary refresh");
  await prompt.press("Enter");
  await expect.poll(() => requests.generate.length).toBe(2);
  await expect(page.locator("#sessionSummaryOverlayBody")).not.toContainText("Previous success");
  await expect(page.locator("#sessionSummaryOverlayBody")).toContainText("Generate a summary to populate this view.");

  await page.locator("#newTabButton").evaluate((button) => button.click());
  await page.locator("#newThreadList [role=\"option\"]").first().evaluate((button) => button.click());
  await expect(page.locator("#emptyStartTitle")).toHaveText("Start a conversation");
  await expect(page.locator("#sessionSummaryOverlay")).toBeHidden();
});

test("inactive and grouped tab actions keep setup, generation, and busy state scoped without activating the tab", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [] };
  let releaseGeneration;
  const generationReleased = new Promise((resolve) => { releaseGeneration = resolve; });
  await installSummaryRoutes(page, requests, {
    generate: async () => {
      await generationReleased;
      return generatedSummaryResponse();
    },
  });
  try {
    await page.goto(baseURL);
    await expect(page.locator(".terminal-tab[data-tab-id]").first()).toBeVisible();
    const initialTabCount = await page.locator(".terminal-tab[data-tab-id]").count();
    expect(initialTabCount).toBeGreaterThan(0);
    await expect(page.locator(".terminal-tab-summary-button")).toHaveCount(initialTabCount);

    const firstTabId = await page.locator(".terminal-tab[data-tab-id]").first().getAttribute("data-tab-id");
    // The new-thread palette only opens drafts, so create the idle second thread directly in its own project folder.
    const created = await page.request.post(`${baseURL}/api/tabs`, { data: { cwd: projectDirs.secondary } });
    expect(created.ok()).toBe(true);
    const createdTabId = (await created.json()).data.tab.id;
    const expectedTabCount = initialTabCount + 1;
    await page.reload();
    await expect(page.locator(".terminal-tab[data-tab-id]")).toHaveCount(expectedTabCount);
    await expect(page.locator(".terminal-tab-summary-button")).toHaveCount(expectedTabCount);
    await page.locator(`[data-tab-id="${createdTabId}"] .terminal-tab-button`).click();
    await expect(page.locator(`[data-tab-id="${createdTabId}"]`)).toHaveClass(/active/);

    const activeTab = page.locator(".terminal-tab.active[data-tab-id]");
    const activeTabId = await activeTab.getAttribute("data-tab-id");
    expect(activeTabId).not.toBe(firstTabId);
    const inactiveSummary = page.locator(`[data-tab-id="${firstTabId}"] > .terminal-tab-actions > .terminal-tab-summary-button`);
    const activeSummary = page.locator(`[data-tab-id="${activeTabId}"] > .terminal-tab-actions > .terminal-tab-summary-button`);
    await inactiveSummary.click();
    await expect(page.locator("#nativeCommandDialog")).toBeVisible();
    await expect(page.locator("#nativeCommandTitle")).toHaveText("/summary-setup");
    await expect(page.locator(`[data-tab-id="${activeTabId}"]`)).toHaveClass(/active/);

    await page.locator("#nativeCommandActions").getByRole("button", { name: "Save and generate" }).click();
    await page.locator("#confirmationConfirmButton").click();
    await expect.poll(() => requests.generate.length).toBe(1);
    expect(requests.putTabs).toEqual([firstTabId]);
    expect(requests.generateTabs).toEqual([firstTabId]);
    await expect(inactiveSummary).toBeDisabled();
    await expect(inactiveSummary).toHaveAttribute("aria-busy", "true");
    await expect(activeSummary).toBeEnabled();
    await expect(activeSummary).toHaveAttribute("aria-busy", "false");
    await expect(page.locator(`[data-tab-id="${activeTabId}"]`)).toHaveClass(/active/);

    releaseGeneration();
    await expect(page.locator("#sessionSummaryOverlay")).toBeVisible();
    await expect(page.locator("#sessionSummaryOverlayTitle")).toHaveText("Validated fixture title");
    await expect(inactiveSummary).toBeEnabled();
    await page.keyboard.press("Escape");

    await page.locator(`.terminal-tab[data-tab-id="${activeTabId}"]`).dragTo(page.locator(`.terminal-tab[data-tab-id="${firstTabId}"]`));
    const group = page.locator(".terminal-tab-custom-group");
    await expect(group).toHaveCount(1);
    await group.hover();
    await expect(group.locator(".terminal-tab-group-item")).toHaveCount(2);
    await expect(group.locator(".terminal-tab-group-item > .terminal-tab-actions > .terminal-tab-summary-button")).toHaveCount(2);
    await group.locator(`[data-tab-id="${firstTabId}"] > .terminal-tab-actions > .terminal-tab-summary-button`).click();
    await expect(page.locator("#sessionSummaryOverlayTitle")).toHaveText("Validated fixture title");
    await expect(group.locator(`[data-tab-id="${activeTabId}"]`)).toHaveClass(/active/);
  } finally {
    releaseGeneration();
  }
});

test("focus returns to a regenerated per-tab summary action after tab controls rerender", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [] };
  await installSummaryRoutes(page, requests, { configured: true });
  await page.goto(baseURL);

  await expect(page.locator("#promptInput")).toBeFocused();
  const summaryButton = page.locator(".terminal-tab.active[data-tab-id] > .terminal-tab-actions > .terminal-tab-summary-button, .terminal-tab-group.active .terminal-tab-group-item.active > .terminal-tab-actions > .terminal-tab-summary-button");
  await expect(summaryButton).toHaveCount(1);
  await summaryButton.evaluate((button) => button.click());
  await expect(page.locator("#sessionSummaryOverlayTitle")).toHaveText("Validated fixture title");
  await page.keyboard.press("Escape");
  await expect(summaryButton).toBeFocused();
});

test("each desktop terminal tab keeps adjacent accessible Split and Summary actions at tab height", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [] };
  await installSummaryRoutes(page, requests, { configured: true });
  await page.goto(baseURL);
  await expect(page.locator("#tabBar .terminal-tab-button").first()).toBeVisible();

  await expect(page.locator("#splitTabButton")).toHaveCount(0);
  const activeGroup = page.locator(".terminal-tab-group.active");
  if (await activeGroup.count()) await activeGroup.hover();
  const activeActions = page.locator(".terminal-tab.active[data-tab-id] > .terminal-tab-actions, .terminal-tab-group.active .terminal-tab-group-item.active > .terminal-tab-actions");
  await expect(activeActions).toHaveCount(1);
  const initialTabCount = await page.locator("[data-tab-id] > .terminal-tab-actions").count();
  expect(initialTabCount).toBeGreaterThan(0);
  await expect(activeActions.locator(":scope > .terminal-tab-split-button")).toHaveCount(1);
  await expect(activeActions.locator(":scope > .terminal-tab-summary-button")).toHaveCount(1);
  const actionGeometry = await activeActions.evaluate((slot) => ({
    slotWidth: slot.getBoundingClientRect().width,
    splitWidth: slot.querySelector(".terminal-tab-split-button")?.getBoundingClientRect().width || 0,
    summaryWidth: slot.querySelector(".terminal-tab-summary-button")?.getBoundingClientRect().width || 0,
    slotHeight: slot.getBoundingClientRect().height,
    tabHeight: slot.parentElement?.querySelector(":scope > .terminal-tab-button")?.getBoundingClientRect().height || 0,
    splitHeight: slot.querySelector(".terminal-tab-split-button")?.getBoundingClientRect().height || 0,
    summaryHeight: slot.querySelector(".terminal-tab-summary-button")?.getBoundingClientRect().height || 0,
  }));
  expect(actionGeometry.splitWidth).toBeGreaterThanOrEqual(24);
  expect(actionGeometry.summaryWidth).toBeGreaterThanOrEqual(24);
  expect(Math.abs(actionGeometry.splitWidth + actionGeometry.summaryWidth - actionGeometry.slotWidth)).toBeLessThanOrEqual(2);
  expect(Math.abs(actionGeometry.slotHeight - actionGeometry.tabHeight)).toBeLessThan(1);
  expect(Math.abs(actionGeometry.splitHeight - actionGeometry.summaryHeight)).toBeLessThan(1);
  expect(Math.abs(actionGeometry.splitHeight - actionGeometry.slotHeight)).toBeLessThan(1);
  expect(Math.abs(actionGeometry.summaryHeight - actionGeometry.slotHeight)).toBeLessThan(1);

  await activeActions.locator(":scope > .terminal-tab-split-button").click();
  await expect(page.locator("[data-tab-id] > .terminal-tab-actions")).toHaveCount(initialTabCount + 1);
  await expect(page.locator("#terminalSplitShell")).toBeVisible();
  const splitTabId = await page.locator("#terminalSplitFrame").getAttribute("data-tab-id");
  expect(splitTabId).toBeTruthy();
  const splitControl = page.locator(`[data-tab-id="${splitTabId}"] > .terminal-tab-actions > .terminal-tab-split-button`);
  await expect(splitControl).toHaveAttribute("aria-pressed", "true");
  await splitControl.evaluate((button) => button.click());
  await expect(page.locator("#terminalSplitShell")).toBeHidden();
  await expect(splitControl).toHaveAttribute("aria-pressed", "false");
});

test("inactive setup rejects delayed preferences after navigation and aborts when target closes before confirmation", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [] };
  await installSummaryRoutes(page, requests, { configured: false });

  let holdFirstPrefs = true;
  let resolvePrefsSeen;
  const prefsSeen = new Promise((resolve) => { resolvePrefsSeen = resolve; });
  let releasePrefs;
  const prefsReleased = new Promise((resolve) => { releasePrefs = resolve; });

  await page.route("**/api/session-summary/preferences?*", async (route) => {
    const method = route.request().method();
    const tabId = new URL(route.request().url()).searchParams.get("tab");
    if (method === "GET" && holdFirstPrefs) {
      holdFirstPrefs = false;
      requests.get += 1;
      requests.getTabs.push(tabId);
      resolvePrefsSeen();
      await prefsReleased;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: preferencesData({ configured: false }) }) });
      return;
    }
    await route.fallback();
  });

  try {
    await page.goto(baseURL);
    await expect(page.locator(".terminal-tab[data-tab-id]").first()).toBeVisible();
    // Give each new thread its own project directory so CWD grouping never hides ungrouped targets.
    const targetCreated = await page.request.post(`${baseURL}/api/tabs`, { data: { cwd: projectDirs.inactiveTarget } });
    expect(targetCreated.ok()).toBe(true);
    const firstTabId = (await targetCreated.json()).data.tab.id;
    const activeCreated = await page.request.post(`${baseURL}/api/tabs`, { data: { cwd: projectDirs.inactiveActive } });
    expect(activeCreated.ok()).toBe(true);
    const createdTabId = (await activeCreated.json()).data.tab.id;
    await page.reload();
    const targetTab = page.locator(`.terminal-tab[data-tab-id="${firstTabId}"]`);
    const activeTab = page.locator(`.terminal-tab[data-tab-id="${createdTabId}"]`);
    const inactiveSummary = page.locator(`.terminal-tab[data-tab-id="${firstTabId}"] > .terminal-tab-actions > .terminal-tab-summary-button`);
    const activeSummary = page.locator(`.terminal-tab[data-tab-id="${createdTabId}"] > .terminal-tab-actions > .terminal-tab-summary-button`);
    await expect(targetTab).toBeVisible();
    await expect(activeTab).toBeVisible();
    await expect(inactiveSummary).toBeVisible();
    await expect(activeSummary).toBeVisible();

    await activeTab.locator(".terminal-tab-button").click();
    await expect(activeTab).toHaveClass(/active/);

    await expect(inactiveSummary).toBeVisible();
    await inactiveSummary.click();
    await prefsSeen;

    // ABA navigation while preferences are in flight must invalidate the launching selection.
    await targetTab.locator(".terminal-tab-button").click();
    await expect(targetTab).toHaveClass(/active/);
    await activeTab.locator(".terminal-tab-button").click();
    await expect(activeTab).toHaveClass(/active/);

    const prompt = page.locator("#promptInput");
    await prompt.focus();
    await expect(prompt).toBeFocused();

    const delayedPrefsResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/api/session-summary/preferences"
        && new URL(response.url()).searchParams.get("tab") === firstTabId,
    );
    releasePrefs();
    await delayedPrefsResponse;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator("#nativeCommandDialog")).toBeHidden();
    await expect(page.locator("#sessionSummaryOverlay")).toBeHidden();
    await expect(prompt).toBeFocused();
    await expect(activeTab).toHaveClass(/active/);
    expect(requests.put).toHaveLength(0);
    expect(requests.generate).toHaveLength(0);

    // Now open inactive setup cleanly, close the target tab before confirming, and confirm no PUT/generate/switch occurs.
    await inactiveSummary.click();
    await expect(page.locator("#nativeCommandDialog")).toBeVisible();
    await expect(page.locator("#nativeCommandTitle")).toHaveText("/summary-setup");
    await expect(activeTab).toHaveClass(/active/);

    await page.locator("#nativeCommandActions").getByRole("button", { name: "Save and generate" }).click();
    await expect(page.locator("#confirmationDialog")).toBeVisible();

    const closed = await page.request.post(`${baseURL}/api/tabs/close`, { data: { ids: [firstTabId] } });
    expect(closed.ok()).toBe(true);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.locator(`[data-tab-id="${firstTabId}"]`)).toHaveCount(0);

    await page.locator("#confirmationConfirmButton").click();
    await expect(page.locator("#confirmationDialog")).toBeHidden();
    await expect(page.locator("#nativeCommandDialog")).toBeHidden();
    await expect(page.locator("#sessionSummaryOverlay")).toBeHidden();
    await expect(activeTab).toHaveClass(/active/);
    expect(requests.put).toHaveLength(0);
    expect(requests.generate).toHaveLength(0);
  } finally {
    releasePrefs();
  }
});

test("immediate reopen after cancel survives queued dialog close while intervening native dialog still aborts stale setup", async ({ page }) => {
  const requests = { get: 0, put: [], generate: [] };
  await installSummaryRoutes(page, requests, { configured: false });

  let holdCall = 0;
  let resolveSecondSeen;
  const secondSeen = new Promise((resolve) => { resolveSecondSeen = resolve; });
  let releaseSecond;
  const secondReleased = new Promise((resolve) => { releaseSecond = resolve; });
  let resolveThirdSeen;
  const thirdSeen = new Promise((resolve) => { resolveThirdSeen = resolve; });
  let releaseThird;
  const thirdReleased = new Promise((resolve) => { releaseThird = resolve; });

  await page.route("**/api/session-summary/preferences?*", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    holdCall += 1;
    if (holdCall === 2) {
      requests.get += 1;
      requests.getTabs.push(new URL(route.request().url()).searchParams.get("tab"));
      resolveSecondSeen();
      await secondReleased;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: preferencesData({ configured: false }) }) });
      return;
    }
    if (holdCall === 3) {
      requests.get += 1;
      requests.getTabs.push(new URL(route.request().url()).searchParams.get("tab"));
      resolveThirdSeen();
      await thirdReleased;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, data: preferencesData({ configured: false }) }) });
      return;
    }
    await route.fallback();
  });

  try {
    await page.goto(baseURL);
    await page.evaluate(() => {
      window.__nativeDialogCloseCount = 0;
      document.querySelector("#nativeCommandDialog")?.addEventListener("close", () => {
        window.__nativeDialogCloseCount += 1;
      });
    });

    const summaryButton = page.locator(".terminal-tab.active[data-tab-id] > .terminal-tab-actions > .terminal-tab-summary-button");
    await expect(summaryButton).toBeVisible();
    await summaryButton.evaluate((button) => button.click());
    await expect(page.locator("#nativeCommandDialog")).toBeVisible();
    await expect(page.locator("#nativeCommandTitle")).toHaveText("/summary-setup");

    // Click Cancel and immediately click Summary in the same JS turn, before Chromium dispatches the queued close event.
    const sameTurnState = await page.evaluate(() => {
      const dialog = document.querySelector("#nativeCommandDialog");
      const cancel = [...document.querySelectorAll("#nativeCommandActions button")].find((button) => button.textContent?.trim() === "Cancel");
      const trigger = document.querySelector(".terminal-tab.active[data-tab-id] > .terminal-tab-actions > .terminal-tab-summary-button");
      cancel.click();
      const openAfterCancel = dialog.open;
      const closeCountBeforeReopen = window.__nativeDialogCloseCount;
      trigger.click();
      return { openAfterCancel, closeCountBeforeReopen };
    });
    expect(sameTurnState).toEqual({ openAfterCancel: false, closeCountBeforeReopen: 0 });

    await secondSeen;
    await expect.poll(() => page.evaluate(() => window.__nativeDialogCloseCount)).toBe(1);
    releaseSecond();
    await expect(page.locator("#nativeCommandDialog")).toBeVisible();
    await expect(page.locator("#nativeCommandTitle")).toHaveText("/summary-setup");

    await page.locator("#nativeCommandActions").getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("#nativeCommandDialog")).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__nativeDialogCloseCount)).toBe(2);

    // An intervening native command dialog that opens and closes while preferences are in flight must still abort the stale launch.
    await summaryButton.evaluate((button) => button.click());
    await thirdSeen;
    const prompt = page.locator("#promptInput");
    await prompt.fill("/theme");
    await prompt.press("Enter");
    await expect(page.locator("#nativeCommandDialog")).toBeVisible();
    await expect(page.locator("#nativeCommandTitle")).toHaveText("/theme");
    await page.locator("#nativeCommandActions").getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("#nativeCommandDialog")).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.__nativeDialogCloseCount)).toBe(3);

    const thirdResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/session-summary/preferences");
    releaseThird();
    await thirdResponse;
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator("#nativeCommandDialog")).toBeHidden();
    await expect(page.locator("#sessionSummaryOverlay")).toBeHidden();
    expect(requests.put).toHaveLength(0);
    expect(requests.generate).toHaveLength(0);
  } finally {
    releaseSecond();
    releaseThird();
  }
});
