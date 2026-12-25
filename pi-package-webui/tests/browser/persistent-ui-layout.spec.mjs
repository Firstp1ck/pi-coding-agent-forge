import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { expect, newReturningContext as baseNewReturningContext, test } from "./returning-browser-fixture.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const serverScript = join(root, "bin", "pi-webui.mjs");
const fakePi = join(root, "tests", "fixtures", "fake-pi.mjs");
const isWindows = process.platform === "win32";
const layoutKeys = {
  sideOrder: "pi-webui-side-panel-section-order-v1",
  sideCollapsed: "pi-webui-side-panel-collapsed",
  composerOrder: "pi-webui-composer-action-order-v1",
  composerGrid: "pi-webui-composer-action-layout-v2",
  footerOrder: "pi-webui-footer-scoped-model-order-v1",
  terminalLayout: "pi-webui-terminal-tabs-layout",
  terminalGroups: "pi-webui-terminal-custom-groups-v1",
  terminalSidebarWidth: "pi-webui-terminal-tabs-sidebar-width",
  fileViewerWidth: "pi-webui-file-viewer-width",
  sidePanelWidth: "pi-webui-side-panel-width",
};
const scopedModels = [
  { provider: "fake", id: "fake-model", name: "Fake Model" },
  { provider: "fake", id: "fake-beta", name: "Fake Beta" },
  { provider: "fake", id: "fake-gamma", name: "Fake Gamma" },
];

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

function killWindowsTree(pid) {
  return new Promise((resolve) => {
    execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 10_000 }, () => resolve());
  });
}

async function waitWithTimeout(promise, ms) {
  let timer;
  try {
    await Promise.race([
      promise,
      new Promise((resolve) => { timer = setTimeout(resolve, ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

let child;
let baseURL;
let port;
let tempRoot;
let settingsFile;
let output = "";
let openContexts = [];

async function newReturningContext(browser, options) {
  // Avoid Chromium crashing when tracing a closing service worker (Playwright #43374).
  const context = await baseNewReturningContext(browser, { ...options, serviceWorkers: "block" });
  openContexts.push(context);
  context.once("close", () => {
    openContexts = openContexts.filter((entry) => entry !== context);
  });
  return context;
}

async function startServer() {
  let spawnError;
  const startedChild = spawn(process.execPath, [serverScript, "--cwd", tempRoot, "--host", "127.0.0.1", "--port", String(port), "--pi", fakePi], {
    detached: !isWindows,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PI_WEBUI_RPC_SUPERVISOR: "0",
      PI_CODING_AGENT_DIR: join(tempRoot, "agent"),
      PI_WEBUI_SETTINGS_FILE: settingsFile,
      PI_WEBUI_WORKSPACES_FILE: join(tempRoot, "workspaces.json"),
    },
  });
  child = startedChild;
  startedChild.on("error", (error) => { spawnError = error; });
  startedChild.stdout.on("data", (chunk) => { output = (output + String(chunk)).slice(-32_000); });
  startedChild.stderr.on("data", (chunk) => { output = (output + String(chunk)).slice(-32_000); });
  try {
    for (let attempt = 0; attempt < 100 && startedChild.exitCode === null && !spawnError; attempt += 1) {
      try {
        const response = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) });
        if (response.ok) return;
      } catch {
        // Wait for the real server and fake Pi fixture to start.
      }
      await delay(100);
    }
    throw new Error(`Pi Web UI did not start:\n${spawnError?.message || output}`);
  } catch (error) {
    await stopServer(startedChild);
    throw error;
  }
}

async function stopServer(targetChild = child) {
  const stoppingChild = targetChild;
  if (!stoppingChild) return;
  if (stoppingChild === child) child = undefined;
  if (!stoppingChild.pid) return;
  const exited = stoppingChild.exitCode !== null || stoppingChild.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => stoppingChild.once("exit", resolve));
  if (isWindows) {
    await killWindowsTree(stoppingChild.pid);
    await waitWithTimeout(exited, 5_000);
    return;
  }
  const signalGroup = (signal) => {
    try {
      process.kill(-stoppingChild.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  try {
    if (stoppingChild.exitCode === null && stoppingChild.signalCode === null) {
      signalGroup("SIGTERM");
      await waitWithTimeout(exited, 5_000);
    }
  } finally {
    // Fake-Pi descendants may outlive the HTTP server's exit event.
    signalGroup("SIGKILL");
    await waitWithTimeout(exited, 1_000);
  }
}

async function serverApi(pathname, { method = "GET", body } = {}) {
  const response = await fetch(`${baseURL}${pathname}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  const payload = await response.json().catch(() => ({}));
  assert.equal(response.ok, true, `${method} ${pathname} should succeed: ${payload.error || output}`);
  return payload;
}

async function seedStaleServerLayout() {
  const current = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      sidePanelWidth: 352,
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: ["git", "files", "controls"], leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
        composerActions: { order: ["send", "new"], grid: null },
        footerScopedModelOrder: ["fake/fake-gamma", "fake/fake-beta", "fake/fake-model"],
        terminalTabs: { layout: "top", customGroups: { version: 1, groups: [] } },
        fileViewerWidth: 384,
      },
    },
  });
}

async function sectionOrder(page) {
  return page.locator("[data-control-deck-body]:not([hidden]) > [data-side-panel-section]").evaluateAll((sections) => sections.map((section) => section.dataset.sidePanelSection));
}

async function localLayout(page) {
  return page.evaluate((keys) => {
    const json = (key) => JSON.parse(localStorage.getItem(key) || "null");
    return {
      sideOrder: json(keys.sideOrder),
      composerOrder: json(keys.composerOrder),
      composerGrid: json(keys.composerGrid),
      footerOrder: json(keys.footerOrder),
      terminalLayout: localStorage.getItem(keys.terminalLayout),
      terminalGroups: json(keys.terminalGroups),
      terminalSidebarWidth: Number(localStorage.getItem(keys.terminalSidebarWidth)),
      fileViewerWidth: Number(localStorage.getItem(keys.fileViewerWidth)),
      sidePanelWidth: Number(localStorage.getItem(keys.sidePanelWidth)),
    };
  }, layoutKeys);
}

async function installScopedModelFixture(page) {
  await page.route("**/api/scoped-models*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true, data: { models: scopedModels, patterns: ["fake/*"], source: "browser-fixture", rpcRunning: true } }),
    });
  });
}

async function setTerminalLayout(page, layout) {
  const controls = page.locator('[data-side-panel-section-toggle="controls"]');
  if (await controls.getAttribute("aria-expanded") !== "true") await controls.click();
  const select = page.locator("#terminalTabsLayoutSelect");
  await expect(select).toBeVisible();
  await select.selectOption(layout);
  await expect(select).toHaveValue(layout);
}

async function openFooterModelPicker(page) {
  const trigger = page.locator(".footer-tui-model, .footer-model.footer-meta-action").first();
  await expect(trigger).toBeVisible();
  await trigger.click();
  await expect(page.locator(".footer-model-picker .footer-model-option")).toHaveCount(scopedModels.length);
}

async function openAcceptanceFile(page) {
  const filesToggle = page.locator('[data-side-panel-section-toggle="files"]');
  if (await filesToggle.getAttribute("aria-expanded") !== "true") await filesToggle.click();
  const file = page.locator('[role="treeitem"][data-path="acceptance.txt"]');
  await expect(file).toBeVisible();
  await file.click();
}

async function composerColumnCount(page) {
  return page.locator(".composer-row").evaluate((row) => {
    const style = getComputedStyle(row);
    const rawMinWidth = style.getPropertyValue("--composer-action-cell-min-width").trim();
    const numericMinWidth = Number.parseFloat(rawMinWidth);
    const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const rowFontSize = Number.parseFloat(style.fontSize) || rootFontSize;
    const minWidth = rawMinWidth.endsWith("rem")
      ? numericMinWidth * rootFontSize
      : rawMinWidth.endsWith("em")
        ? numericMinWidth * rowFontSize
        : numericMinWidth;
    const gap = Number.parseFloat(style.columnGap || style.gap) || 0;
    return Math.max(1, Math.floor((row.clientWidth + gap) / (minWidth + gap)));
  });
}


async function suppressUnrelatedUpdateNotification(page) {
  await page.addStyleTag({ content: "#updateNotification { display: none !important; }" });
}

async function assertRestoredLayout(page, expected, { expectCustomGroup = null } = {}) {
  await suppressUnrelatedUpdateNotification(page);
  await expect.poll(() => sectionOrder(page)).toEqual(expected.sideOrder);
  await expect.poll(() => localLayout(page)).toMatchObject({
    sideOrder: expected.sideOrder,
    composerOrder: expected.composerOrder,
    composerGrid: expected.composerGrid,
    footerOrder: expected.footerOrder,
    terminalLayout: "left",
    terminalSidebarWidth: expected.terminalSidebarWidth,
    fileViewerWidth: expected.fileViewerWidth,
    sidePanelWidth: expected.sidePanelWidth,
  });
  await expect(page.locator("body")).toHaveClass(/terminal-tabs-left/);
  await expect(page.locator("#terminalTabsLayoutSelect")).toHaveValue("left");
  await expect.poll(async () => Number(await page.locator("#terminalTabsResizeHandle").getAttribute("aria-valuenow"))).toBe(expected.terminalSidebarWidth);
  await expect.poll(async () => Number(await page.locator("#sidePanelResizeHandle").getAttribute("aria-valuenow"))).toBeGreaterThanOrEqual(320);
  await expect.poll(async () => Number(await page.locator("#sidePanelResizeHandle").getAttribute("aria-valuenow"))).toBeLessThanOrEqual(expected.sidePanelWidth);
  await expect(page.locator("[data-side-panel-section-resize]")).toHaveCount(0);
  const deterministicComposerWidth = 2200;
  await page.setViewportSize({ width: deterministicComposerWidth, height: 1000 });
  await setTerminalLayout(page, "top");
  const options = page.locator('[data-composer-action-id="options"]');
  await expect.poll(async () => {
    const columns = await composerColumnCount(page);
    const column = Number(await options.evaluate((node) => node.style.getPropertyValue("--composer-action-grid-column")));
    return column >= 1 && column <= columns;
  }).toBe(true);
  const projectedOptionsColumn = Number(await options.evaluate((node) => node.style.getPropertyValue("--composer-action-grid-column")));
  await setTerminalLayout(page, "left");
  await expect(page.locator("body")).toHaveClass(/terminal-tabs-left/);
  if (expectCustomGroup === true) await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  if (expectCustomGroup === false) await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(0);

  await openFooterModelPicker(page);
  await expect.poll(() => page.locator(".footer-model-option").evaluateAll((buttons) => buttons.map((button) => button.dataset.footerModelKey))).toEqual(expected.footerOrder);
  await expect(page.locator('.footer-model-option[aria-selected="true"]')).toHaveAttribute("data-footer-model-key", "fake/fake-model");
  await page.keyboard.press("Escape");

  await openAcceptanceFile(page);
  await expect(page.locator("#fileViewerPane")).toBeVisible();
  await expect.poll(() => page.locator("#fileViewerResizeHandle").getAttribute("aria-valuenow")).toBe(String(expected.fileViewerWidth));
  await page.locator("#fileViewerCloseButton").click();
  return { width: deterministicComposerWidth, projectedOptionsColumn };
}

test.beforeEach(async () => {
  output = "";
  openContexts = [];
  port = await freePort();
  tempRoot = await mkdtemp(join(tmpdir(), "pi-webui-persistent-layout-browser-"));
  settingsFile = join(tempRoot, "settings.json");
  baseURL = `http://127.0.0.1:${port}`;
  await mkdir(join(tempRoot, "other-cwd"));
  await writeFile(join(tempRoot, "acceptance.txt"), "durable layout browser fixture\n", "utf8");
  await startServer();
});

test.afterEach(async () => {
  // Close any remaining contexts before stopping this test's isolated server
  // so debounced layout writes never cross into another test's settings file.
  const remainingContexts = openContexts.splice(0);
  const dirToRemove = tempRoot;
  tempRoot = undefined;
  settingsFile = undefined;
  baseURL = undefined;
  port = undefined;
  try {
    await Promise.allSettled(remainingContexts.map((context) => context.close().catch(() => {})));
  } finally {
    try {
      await stopServer();
    } finally {
      if (dirToRemove) {
        await rm(dirToRemove, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      }
    }
  }
});

test("collapsed tracked skill tags expand upward and keep hidden tags selectable", async ({ browser }) => {
  const tabs = await serverApi("/api/tabs");
  const tabId = tabs.data.tabs[0].id;
  const names = [
    "subagent-governance",
    "feature-development-workflow",
    "repository-explorer",
    "accessibility-review",
    "release-verification",
    "browser-regression-testing",
    "documentation-maintenance",
    "interface-consistency-check",
  ];
  const entries = names.map((name, index) => ({
    name,
    firstSeenAt: 1_000 + index,
    lastSeenAt: 2_000 + index,
    kinds: ["read"],
    sources: ["browser-test"],
    path: `/skills/${name}/SKILL.md`,
    paths: [`/skills/${name}/SKILL.md`],
  }));
  const context = await newReturningContext(browser, { viewport: { width: 820, height: 720 } });
  await context.addInitScript(({ activeTabId, storedEntries }) => {
    localStorage.setItem("pi-webui-skill-usage-v1", JSON.stringify({
      version: 1,
      tabs: { [activeTabId]: storedEntries },
    }));
  }, { activeTabId: tabId, storedEntries: entries });
  const page = await context.newPage();
  await page.goto(baseURL);
  await suppressUnrelatedUpdateNotification(page);

  const overflow = page.locator("#sessionSkillTags > button.composer-skill-tag.overflow");
  const menu = page.locator("#sessionSkillOverflowMenu");
  await expect(overflow).toBeVisible();
  const hiddenCount = Number((await overflow.textContent())?.replace("+", ""));
  assert.ok(hiddenCount > 0, "the narrow fixture should collapse at least one tracked skill");

  await overflow.click();
  await expect(overflow).toHaveAttribute("aria-expanded", "true");
  await expect(menu).toBeVisible();
  await expect(menu.locator("button:not([hidden])")).toHaveCount(hiddenCount);
  const [overflowBox, menuBox] = await Promise.all([overflow.boundingBox(), menu.boundingBox()]);
  assert.ok(overflowBox && menuBox && menuBox.y + menuBox.height <= overflowBox.y + 1, "the popup should render above the +X disclosure");

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(overflow).toBeFocused();

  await overflow.click();
  await page.locator("#promptInput").click();
  await expect(menu).toBeHidden();

  await overflow.click();
  await menu.locator("button:not([hidden])").first().click();
  await expect(menu).toBeHidden();
  await expect(overflow).toHaveAttribute("aria-expanded", "false");
  await context.close();
});

test("server-owned layout survives stale reads, failed writes, localStorage clear, and process restart", async ({ browser }) => {
  test.setTimeout(90_000);

  const initialTabs = await serverApi("/api/tabs");
  const firstTabId = initialTabs.data.tabs[0].id;
  const initialOrg = initialTabs.data.organization;
  const expectedActivationKey = initialOrg
    ? `${initialOrg.boot}\u0000${initialOrg.catalogId}\u0000${initialOrg.workspaceId || ""}\u0000${initialOrg.activationGeneration}`
    : null;
  const created = await serverApi("/api/tabs", {
    method: "POST",
    body: { title: "Other cwd", cwd: join(tempRoot, "other-cwd") },
  });
  const secondTabId = created.data.tab.id;
  await seedStaleServerLayout();

  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const page = await context.newPage();
  await installScopedModelFixture(page);

  let releaseStaleGet;
  let staleGetCaptured;
  const staleGetReady = new Promise((resolve) => { staleGetCaptured = resolve; });
  const releaseStaleGetPromise = new Promise((resolve) => { releaseStaleGet = resolve; });
  let allowLayoutWrites = false;
  let failedLayoutWrites = 0;
  await page.route("**/api/interface-preferences", async (route) => {
    const request = route.request();
    if (request.method() === "GET" && !staleGetCaptured.used) {
      staleGetCaptured.used = true;
      const response = await route.fetch();
      staleGetCaptured();
      await releaseStaleGetPromise;
      await route.fulfill({ response });
      return;
    }
    if (request.method() === "PUT") {
      const payload = request.postDataJSON();
      if (payload?.layout && !allowLayoutWrites) {
        failedLayoutWrites += 1;
        await route.abort("failed");
        return;
      }
    }
    await route.continue();
  });

  await page.goto(baseURL);
  await suppressUnrelatedUpdateNotification(page);
  await staleGetReady;
  await expect(page.locator("#sidePanel")).toBeVisible();
  await expect(page.locator('[data-composer-action-id="options"]')).toBeVisible();

  await expect(page.locator("#sidePanelEditButton")).toBeHidden();
  const controls = page.locator('[data-side-panel-section-toggle="controls"]');
  await controls.focus();
  await controls.press("Alt+ArrowDown");
  const expectedSideOrder = await sectionOrder(page);
  expect(expectedSideOrder.slice(0, 3)).toEqual(["files", "controls", "git"]);

  const sidePanelResize = page.locator("#sidePanelResizeHandle");
  await sidePanelResize.focus();
  await sidePanelResize.press("Shift+ArrowLeft");
  const expectedSidePanelWidth = Number(await sidePanelResize.getAttribute("aria-valuenow"));
  expect(expectedSidePanelWidth).toBeGreaterThan(352);

  await openFooterModelPicker(page);
  const selectedModel = page.locator('[data-footer-model-key="fake/fake-model"]');
  const initialFooterOrder = await page.locator(".footer-model-option").evaluateAll((buttons) => buttons.map((button) => button.dataset.footerModelKey));
  const selectedModelIndex = initialFooterOrder.indexOf("fake/fake-model");
  const moveOffset = selectedModelIndex > 0 ? -1 : 1;
  const expectedFooterOrder = [...initialFooterOrder];
  [expectedFooterOrder[selectedModelIndex], expectedFooterOrder[selectedModelIndex + moveOffset]] = [expectedFooterOrder[selectedModelIndex + moveOffset], expectedFooterOrder[selectedModelIndex]];
  await selectedModel.evaluate((button, key) => button.dispatchEvent(new KeyboardEvent("keydown", { key, altKey: true, bubbles: true })), moveOffset < 0 ? "ArrowUp" : "ArrowDown");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]"), layoutKeys.footerOrder)).toEqual(expectedFooterOrder);
  await expect.poll(() => page.locator(".footer-model-option").evaluateAll((buttons) => buttons.map((button) => button.dataset.footerModelKey))).toEqual(expectedFooterOrder);
  await expect(page.locator('.footer-model-option[aria-selected="true"]')).toHaveAttribute("data-footer-model-key", "fake/fake-model");
  await page.keyboard.press("Escape");

  const firstTab = page.locator(`[data-tab-id="${firstTabId}"]`).first();
  const secondTab = page.locator(`[data-tab-id="${secondTabId}"]`).first();
  await expect(firstTab).toBeVisible();
  await expect(secondTab).toBeVisible();
  await secondTab.dragTo(firstTab);
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  const controlsToggle = page.locator('[data-side-panel-section-toggle="controls"]');
  if (await controlsToggle.getAttribute("aria-expanded") !== "true") await controlsToggle.click();
  await expect(page.locator("#terminalTabsLayoutSelect")).toBeVisible();
  await page.locator("#terminalTabsLayoutSelect").selectOption("left");
  await expect(page.locator("body")).toHaveClass(/terminal-tabs-left/);
  const terminalTabsResize = page.locator("#terminalTabsResizeHandle");
  await expect(terminalTabsResize).toBeVisible();
  await terminalTabsResize.focus();
  await terminalTabsResize.press("Shift+ArrowLeft");
  const expectedTerminalSidebarWidth = Number(await terminalTabsResize.getAttribute("aria-valuenow"));
  expect(expectedTerminalSidebarWidth).toBeGreaterThan(208);
  const options = page.locator('[data-composer-action-id="options"]');
  const optionsBox = await options.boundingBox();
  expect(optionsBox).toBeTruthy();
  await page.mouse.move(optionsBox.x + optionsBox.width / 2, optionsBox.y + optionsBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(optionsBox.x + optionsBox.width / 2 + 12, optionsBox.y + optionsBox.height / 2, { steps: 2 });
  const gridGuide = page.locator("#composerActionGridGuide");
  await expect(gridGuide).toBeVisible();
  const lastCell = await gridGuide.locator(".composer-action-grid-cell").last().boundingBox();
  expect(lastCell).toBeTruthy();
  await page.mouse.move(lastCell.x + lastCell.width / 2, lastCell.y + lastCell.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(gridGuide).toBeHidden();

  await openAcceptanceFile(page);
  await expect(page.locator("#fileViewerPane")).toBeVisible();
  const fileViewerResize = page.locator("#fileViewerResizeHandle");
  await fileViewerResize.focus();
  await fileViewerResize.press("Shift+ArrowLeft");
  const expectedFileViewerWidth = Number(await fileViewerResize.getAttribute("aria-valuenow"));
  expect(expectedFileViewerWidth).toBeGreaterThan(384);
  await page.locator("#fileViewerCloseButton").click();

  const expectedLocal = await localLayout(page);
  expect(expectedLocal.composerGrid?.positions?.options).toBeGreaterThan(0);
  expect(expectedLocal.terminalGroups?.groups?.[0]?.tabIds).toEqual([firstTabId, secondTabId]);
  if (expectedActivationKey) {
    expect(expectedLocal.terminalGroups?.activationKey).toBe(expectedActivationKey);
  }
  const expectedServerCustomGroups = {
    version: expectedLocal.terminalGroups.version,
    groups: expectedLocal.terminalGroups.groups,
  };
  const optionsColumn = String((expectedLocal.composerGrid.positions.options % expectedLocal.composerGrid.columns) + 1);
  const expected = {
    ...expectedLocal,
    sideOrder: expectedSideOrder,
    footerOrder: expectedFooterOrder,
    fileViewerWidth: expectedFileViewerWidth,
    sidePanelWidth: expectedSidePanelWidth,
    terminalSidebarWidth: expectedTerminalSidebarWidth,
    optionsColumn,
  };

  releaseStaleGet();
  await expect.poll(() => sectionOrder(page)).toEqual(expectedSideOrder);
  await expect.poll(() => localLayout(page)).toMatchObject(expectedLocal);
  await expect.poll(() => failedLayoutWrites).toBeGreaterThan(0);
  allowLayoutWrites = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));

  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout).toMatchObject({
    sidePanel: { sectionLayout: { order: expected.sideOrder } },
    composerActions: { order: expected.composerOrder, grid: expected.composerGrid },
    footerScopedModelOrder: expected.footerOrder,
    terminalTabs: { layout: "left", customGroups: expectedServerCustomGroups, sidebarWidth: expected.terminalSidebarWidth },
    fileViewerWidth: expected.fileViewerWidth,
  });
  const syncedServerLayout = (await serverApi("/api/interface-preferences")).data.layout;
  assert.equal(
    Object.hasOwn(syncedServerLayout.terminalTabs?.customGroups || {}, "activationKey"),
    false,
    "server generic layout must keep browser activationKey provenance private",
  );
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.preferences.sidePanelWidth).toBe(expected.sidePanelWidth);

  let reloadEchoLayoutPuts = 0;
  let trackReloadEchoPuts = true;
  await page.route("**/api/interface-preferences", async (route) => {
    if (trackReloadEchoPuts && route.request().method() === "PUT" && route.request().postDataJSON()?.layout) {
      reloadEchoLayoutPuts += 1;
    }
    await route.continue();
  });
  await page.evaluate(() => localStorage.clear());
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
  const reloadPrefsDone = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const reloadTabsDone = page.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await page.reload();
  await Promise.all([reloadPrefsDone, reloadTabsDone]);
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.terminalGroups)).toEqual(expectedServerCustomGroups);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  expect(reloadEchoLayoutPuts).toBe(0);
  trackReloadEchoPuts = false;
  const deterministicComposer = await assertRestoredLayout(page, expected, { expectCustomGroup: true });

  await page.setViewportSize({ width: 700, height: 900 });
  await expect(page.locator("body")).not.toHaveClass(/composer-action-grid-enabled/);
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.composerGrid)).toEqual(expected.composerGrid);
  await page.setViewportSize({ width: deterministicComposer.width, height: 1000 });
  await setTerminalLayout(page, "top");
  await expect.poll(async () => {
    const columns = await composerColumnCount(page);
    const column = Number(await options.evaluate((node) => node.style.getPropertyValue("--composer-action-grid-column")));
    return column >= 1 && column <= columns;
  }).toBe(true);
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.composerGrid)).toEqual(expected.composerGrid);
  await setTerminalLayout(page, "left");
  await expect(page.locator("body")).toHaveClass(/terminal-tabs-left/);
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.terminalTabs.layout).toBe("left");

  await context.close();
  await stopServer();
  const settingsOnDisk = JSON.parse(await readFile(settingsFile, "utf8"));
  assert.deepEqual(settingsOnDisk.uiLayout.sidePanel.sectionLayout.order, expected.sideOrder, "the private settings file should contain the browser-committed Control Deck order");
  assert.equal("sectionHeights" in settingsOnDisk.uiLayout.sidePanel, false, "removed Control Deck section heights must not be persisted");
  assert.deepEqual(settingsOnDisk.uiLayout.composerActions.grid, expected.composerGrid, "the private settings file should contain the exact sparse composer grid");
  assert.deepEqual(settingsOnDisk.uiLayout.terminalTabs.customGroups, expectedServerCustomGroups, "the private settings file should store generic custom groups without activationKey");
  assert.equal(Object.hasOwn(settingsOnDisk.uiLayout.terminalTabs.customGroups || {}, "activationKey"), false, "activationKey must stay out of settings.json");
  assert.equal(settingsOnDisk.uiLayout.terminalTabs.sidebarWidth, expected.terminalSidebarWidth, "the private settings file should contain the browser-committed terminal rail width");
  assert.equal(settingsOnDisk.uiLayout.fileViewerWidth, expected.fileViewerWidth, "the private settings file should contain the browser-committed file-viewer width");

  await startServer();
  const freshContext = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  assert.deepEqual((await freshContext.storageState()).origins, [], "the restart assertion must begin with a fresh browser context and no origin storage");
  const freshPage = await freshContext.newPage();
  await installScopedModelFixture(freshPage);
  await freshPage.goto(baseURL);
  await assertRestoredLayout(freshPage, expected, { expectCustomGroup: false });
  await expect.poll(() => freshPage.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.terminalGroups)).toEqual(expectedServerCustomGroups);
  await freshContext.close();
});

test("returning browsers adopt authoritative Control Deck state without echo writes", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  const serverSideOrder = ["git", "files", "controls"];
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: serverSideOrder, leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
      },
    },
  });

  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  await context.addInitScript(({ sideOrder, sideCollapsed }) => {
    localStorage.setItem(sideOrder, JSON.stringify(["files", "controls", "git"]));
    localStorage.setItem(sideCollapsed, "1");
    localStorage.setItem("pi-webui-side-panel-section-heights-v1", JSON.stringify({ controls: 240 }));
  }, layoutKeys);
  const page = await context.newPage();
  let layoutPuts = 0;
  await page.route("**/api/interface-preferences", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON()?.layout) layoutPuts += 1;
    await route.continue();
  });

  await page.goto(baseURL);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("pi-webui-side-panel-section-heights-v1"))).toBeNull();
  await expect.poll(async () => (await sectionOrder(page)).slice(0, serverSideOrder.length)).toEqual(serverSideOrder);
  await expect(page.locator("body")).not.toHaveClass(/side-panel-collapsed/);
  await page.waitForTimeout(700);
  expect(layoutPuts).toBe(0);
  const persisted = await serverApi("/api/interface-preferences");
  assert.deepEqual(persisted.data.layout.sidePanel.sectionLayout.order, serverSideOrder);
  assert.equal("sectionHeights" in persisted.data.layout.sidePanel, false);
  assert.equal(persisted.data.layout.sidePanel.collapsedPanels.right, false);

  const controlsToggle = page.locator('[data-side-panel-section-toggle="controls"]');
  if (await controlsToggle.getAttribute("aria-expanded") !== "true") await controlsToggle.click();
  const controlsSection = page.locator('[data-side-panel-section="controls"]');
  await expect(page.locator("[data-side-panel-section-resize]")).toHaveCount(0);
  await controlsToggle.click({ button: "right" });
  const controlsVisibilityItem = page.locator('[data-side-panel-section-visibility="controls"]');
  await expect(controlsVisibilityItem).toBeVisible();
  await controlsVisibilityItem.click();
  await expect(controlsSection).toBeHidden();
  await controlsVisibilityItem.click();
  await expect(controlsSection).toBeVisible();
  await context.close();
});

test("failed layout writes remain pending across reload and later synchronize", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: { version: 3, composerActions: { order: ["send", "new"], grid: null } },
    },
  });

  const context = await newReturningContext(browser, { viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  let allowWrites = false;
  let failedWrites = 0;
  await page.route("**/api/interface-preferences", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON()?.layout && !allowWrites) {
      failedWrites += 1;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.goto(baseURL);
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]").slice(0, 2), layoutKeys.composerOrder)).toEqual(["send", "new"]);
  const newSession = page.locator('[data-composer-action-id="new"]');
  await newSession.focus();
  await newSession.press("Alt+ArrowLeft");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]").slice(0, 2), layoutKeys.composerOrder)).toEqual(["new", "send"]);
  await expect.poll(() => failedWrites).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).find((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")) || null)).not.toBeNull();

  await page.reload();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]").slice(0, 2), layoutKeys.composerOrder)).toEqual(["new", "send"]);
  allowWrites = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.composerActions.order.slice(0, 2)).toEqual(["new", "send"]);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).find((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")) || null)).toBeNull();
  await context.close();
});

test("conflict retry updates only the changed Control Deck subfield", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  const initialOrder = ["files", "controls", "git"];
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: initialOrder, leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
      },
    },
  });

  const contextA = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const contextB = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  await Promise.all([pageA.goto(baseURL), pageB.goto(baseURL)]);
  await expect.poll(async () => (await sectionOrder(pageA)).slice(0, initialOrder.length)).toEqual(initialOrder);
  await expect.poll(async () => (await sectionOrder(pageB)).slice(0, initialOrder.length)).toEqual(initialOrder);

  await expect(pageA.locator("#sidePanelEditButton")).toBeHidden();
  const controlsA = pageA.locator('[data-side-panel-section-toggle="controls"]');
  await controlsA.focus();
  await controlsA.press("Alt+ArrowDown");
  const newerOrder = ["files", "git", "controls"];
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.sectionLayout.order.slice(0, newerOrder.length)).toEqual(newerOrder);

  await pageB.locator("#toggleSidePanelButton").evaluate((button) => button.click());
  await expect(pageB.locator("body")).toHaveClass(/side-panel-right-collapsed/);
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.collapsedPanels.right).toBe(true);
  const final = await serverApi("/api/interface-preferences");
  assert.deepEqual(final.data.layout.sidePanel.sectionLayout.order.slice(0, newerOrder.length), newerOrder, "a stale collapse retry must not revert another browser's newer section order");

  await Promise.all([contextA.close(), contextB.close()]);
});

test("one tab cannot erase another tab's failed pending journal", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: ["files", "controls", "git"], leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
        composerActions: { order: ["send", "new"], grid: null },
      },
    },
  });

  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  let allowComposerWrites = false;
  let failedComposerWrites = 0;
  await pageA.route("**/api/interface-preferences", async (route) => {
    const payload = route.request().method() === "PUT" ? route.request().postDataJSON() : null;
    if (payload?.layout?.composerActions && !allowComposerWrites) {
      failedComposerWrites += 1;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await Promise.all([pageA.goto(baseURL), pageB.goto(baseURL)]);
  await expect.poll(() => pageA.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]").slice(0, 2), layoutKeys.composerOrder)).toEqual(["send", "new"]);

  const newSession = pageA.locator('[data-composer-action-id="new"]');
  await newSession.evaluate((button) => button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, bubbles: true })));
  await expect.poll(() => pageA.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]").slice(0, 2), layoutKeys.composerOrder)).toEqual(["new", "send"]);
  await expect.poll(() => failedComposerWrites).toBeGreaterThan(0);
  await expect.poll(() => pageA.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")).length)).toBeGreaterThan(0);

  await pageB.locator("#toggleSidePanelButton").evaluate((button) => button.click());
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.collapsedPanels.right).toBe(true);
  await expect.poll(() => pageB.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:"))
    .map((key) => JSON.parse(localStorage.getItem(key) || "null"))
    .some((record) => record?.field === "composerActions"))).toBe(true);

  await pageA.reload();
  await expect.poll(() => pageA.evaluate((key) => JSON.parse(localStorage.getItem(key) || "[]").slice(0, 2), layoutKeys.composerOrder)).toEqual(["new", "send"]);
  allowComposerWrites = true;
  await pageA.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.composerActions.order.slice(0, 2)).toEqual(["new", "send"]);
  await context.close();
});

test("in-flight sibling acknowledgement clears only the acknowledged subfield", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  const initialOrder = ["files", "controls", "git"];
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: initialOrder, leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
      },
    },
  });

  const contextA = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const contextB = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  let interceptWrites = false;
  let firstOrderFetched;
  let releaseFirstOrder;
  let secondWriteSeen;
  let releaseSecondWrite;
  let secondPayload = null;
  const firstOrderFetchedPromise = new Promise((resolve) => { firstOrderFetched = resolve; });
  const releaseFirstOrderPromise = new Promise((resolve) => { releaseFirstOrder = resolve; });
  const secondWriteSeenPromise = new Promise((resolve) => { secondWriteSeen = resolve; });
  const releaseSecondWritePromise = new Promise((resolve) => { releaseSecondWrite = resolve; });
  let firstOrderIntercepted = false;
  let secondWriteIntercepted = false;
  await pageA.route("**/api/interface-preferences", async (route) => {
    const request = route.request();
    const payload = request.method() === "PUT" ? request.postDataJSON() : null;
    if (interceptWrites && payload?.layout && !firstOrderIntercepted && payload.layout.sidePanel?.sectionLayout) {
      firstOrderIntercepted = true;
      const response = await route.fetch();
      firstOrderFetched();
      await releaseFirstOrderPromise;
      await route.fulfill({ response });
      return;
    }
    if (interceptWrites && payload?.layout && firstOrderIntercepted && !secondWriteIntercepted) {
      secondWriteIntercepted = true;
      secondPayload = payload;
      secondWriteSeen();
      await releaseSecondWritePromise;
      await route.continue();
      return;
    }
    await route.continue();
  });
  await Promise.all([pageA.goto(baseURL), pageB.goto(baseURL)]);
  await expect.poll(async () => (await sectionOrder(pageA)).slice(0, initialOrder.length)).toEqual(initialOrder);
  await expect.poll(async () => (await sectionOrder(pageB)).slice(0, initialOrder.length)).toEqual(initialOrder);
  interceptWrites = true;

  const controlsA = pageA.locator('[data-side-panel-section-toggle="controls"]');
  await controlsA.evaluate((button) => button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true })));
  await firstOrderFetchedPromise;
  await pageA.locator("#toggleSidePanelButton").evaluate((button) => button.click());
  releaseFirstOrder();
  await secondWriteSeenPromise;
  assert.equal(Object.hasOwn(secondPayload.layout.sidePanel || {}, "sectionLayout"), false, "the acknowledged order must not remain in the pending collapse patch");
  assert.equal(secondPayload.layout.sidePanel?.collapsedPanels?.right, true);

  const controlsB = pageB.locator('[data-side-panel-section-toggle="controls"]');
  await controlsB.evaluate((button) => button.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", altKey: true, bubbles: true })));
  const browserBOrder = ["controls", "files", "git"];
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.sectionLayout.order.slice(0, browserBOrder.length)).toEqual(browserBOrder);
  releaseSecondWrite();
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.collapsedPanels.right).toBe(true);
  const final = await serverApi("/api/interface-preferences");
  assert.deepEqual(final.data.layout.sidePanel.sectionLayout.order.slice(0, browserBOrder.length), browserBOrder);
  await Promise.all([contextA.close(), contextB.close()]);
});

test("same-origin sibling placement adoption cannot overwrite a dirty section layout", async ({ browser }) => {
  test.setTimeout(60_000);
  const current = await serverApi("/api/interface-preferences");
  const initialOrder = ["controls", "files", "git"];
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: initialOrder, leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
      },
    },
  });

  const context = await newReturningContext(browser, { viewport: { width: 1900, height: 1000 } });
  const pageA = await context.newPage();
  const pageB = await context.newPage();
  let failedSectionWrites = 0;
  await pageA.route("**/api/interface-preferences", async (route) => {
    const payload = route.request().method() === "PUT" ? route.request().postDataJSON() : null;
    if (payload?.layout?.sidePanel?.sectionLayout) {
      failedSectionWrites += 1;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await Promise.all([pageA.goto(baseURL), pageB.goto(baseURL)]);
  await Promise.all([suppressUnrelatedUpdateNotification(pageA), suppressUnrelatedUpdateNotification(pageB)]);
  await expect.poll(async () => (await sectionOrder(pageA)).slice(0, initialOrder.length)).toEqual(initialOrder);
  await pageA.waitForTimeout(700);
  await expect.poll(async () => (await sectionOrder(pageA)).slice(0, initialOrder.length)).toEqual(initialOrder);

  const controlsA = pageA.locator('[data-side-panel-section-toggle="controls"]');
  await controlsA.focus();
  await expect(controlsA).toBeFocused();
  await controlsA.press("Alt+ArrowDown");
  const dirtyOrder = ["files", "controls", "git"];
  await expect.poll(async () => (await sectionOrder(pageA)).slice(0, dirtyOrder.length)).toEqual(dirtyOrder);
  await expect.poll(() => failedSectionWrites).toBeGreaterThan(0);

  await setTerminalLayout(pageB, "top");
  const controlsB = pageB.locator('[data-side-panel-section-toggle="controls"]');
  if (await controlsB.getAttribute("aria-expanded") !== "true") await controlsB.click();
  await pageB.locator("#controlDeckPlacementSelect").selectOption("both");
  await expect(pageB.locator("body")).toHaveClass(/control-deck-both/);
  await expect(pageA.locator("body")).toHaveClass(/control-deck-both/);
  await expect.poll(async () => (await sectionOrder(pageA)).slice(0, dirtyOrder.length)).toEqual(dirtyOrder);
  await expect.poll(() => pageA.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-control-deck-layout-v2") || "null")?.placement)).toBe("both");
  await context.close();
});

test("seeded v3 Control Deck journal recovers legacy fields without widening partial collapse", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: ["controls", "files", "git"], leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: true, right: true },
          panelWidths: { left: 384, right: 352 },
        },
      },
    },
  });

  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  await context.addInitScript(() => {
    const prefix = "pi-webui-ui-layout-pending-v3:fixture:";
    const records = [
      ["order", { version: 3, field: "sidePanel", subfield: "sectionOrder", value: ["git", "files", "controls"], updatedAt: 1 }],
      ["collapsed-sections", { version: 3, field: "sidePanel", subfield: "collapsedSectionIds", value: ["git"], updatedAt: 2 }],
      ["hidden-sections", { version: 3, field: "sidePanel", subfield: "hiddenSectionIds", value: ["queue"], updatedAt: 3 }],
      ["panel-collapse", { version: 3, field: "sidePanel", subfield: "collapsed", value: false, updatedAt: 4 }],
    ];
    for (const [key, value] of records) localStorage.setItem(`${prefix}${key}`, JSON.stringify(value));
  });
  const page = await context.newPage();
  const collapsePayloads = [];
  await page.route("**/api/interface-preferences", async (route) => {
    const payload = route.request().method() === "PUT" ? route.request().postDataJSON() : null;
    if (payload?.layout?.sidePanel?.collapsedPanels) collapsePayloads.push(payload.layout.sidePanel.collapsedPanels);
    await route.continue();
  });
  await page.goto(baseURL);

  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel).toMatchObject({
    sectionLayout: { order: ["git", "files", "controls"] },
    collapsedSectionIds: ["git"],
    hiddenSectionIds: ["queue"],
    collapsedPanels: { left: true, right: false },
  });
  await expect.poll(() => collapsePayloads.length).toBeGreaterThan(0);
  assert.deepEqual(collapsePayloads[0], { right: false }, "translated v3 collapse must remain a right-only partial mutation");
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith("pi-webui-ui-layout-pending-v3:fixture:")))).toBe(false);
  await context.close();
});

test("a delayed GET cannot regress the revision acknowledged by a newer PUT", async ({ browser }) => {
  const current = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: current.data.layoutRevision,
      layout: {
        version: 3,
        sidePanel: {
          placement: "right",
          sectionLayout: { order: ["files", "controls", "git"], leftSectionIds: [] },
          collapsedSectionIds: [],
          hiddenSectionIds: [],
          collapsedPanels: { left: false, right: false },
          panelWidths: { left: 384, right: 352 },
        },
      },
    },
  });

  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const page = await context.newPage();
  let holdReconcileGet = false;
  let delayedGetCaptured;
  let releaseDelayedGet;
  let captureNextPut = false;
  let capturedExpectedRevision = null;
  const delayedGetCapturedPromise = new Promise((resolve) => { delayedGetCaptured = resolve; });
  const releaseDelayedGetPromise = new Promise((resolve) => { releaseDelayedGet = resolve; });
  await page.route("**/api/interface-preferences", async (route) => {
    const request = route.request();
    if (holdReconcileGet && request.method() === "GET") {
      holdReconcileGet = false;
      const response = await route.fetch();
      delayedGetCaptured();
      await releaseDelayedGetPromise;
      await route.fulfill({ response });
      return;
    }
    if (captureNextPut && request.method() === "PUT") {
      const payload = request.postDataJSON();
      if (Object.hasOwn(payload?.layout?.sidePanel || {}, "collapsedPanels")) {
        captureNextPut = false;
        capturedExpectedRevision = payload.expectedLayoutRevision;
      }
    }
    await route.continue();
  });
  await page.goto(baseURL);
  // Let the initial snapshot apply before holding a later reconciliation read.
  // Otherwise the keyboard move can recreate the seeded order without a write.
  await expect.poll(async () => (await sectionOrder(page)).slice(0, 3)).toEqual(["files", "controls", "git"]);
  holdReconcileGet = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await delayedGetCapturedPromise;

  const controls = page.locator('[data-side-panel-section-toggle="controls"]');
  const orderBeforeMove = (await sectionOrder(page)).slice(0, 3);
  const controlsIndex = orderBeforeMove.indexOf("controls");
  const moveOffset = controlsIndex < orderBeforeMove.length - 1 ? 1 : -1;
  const newerOrder = [...orderBeforeMove];
  [newerOrder[controlsIndex], newerOrder[controlsIndex + moveOffset]] = [newerOrder[controlsIndex + moveOffset], newerOrder[controlsIndex]];
  const newerPutResponse = page.waitForResponse((response) => {
    if (!response.url().includes("/api/interface-preferences") || response.request().method() !== "PUT") return false;
    return Array.isArray(response.request().postDataJSON()?.layout?.sidePanel?.sectionLayout?.order);
  });
  await controls.evaluate((button, key) => button.dispatchEvent(new KeyboardEvent("keydown", { key, altKey: true, bubbles: true })), moveOffset > 0 ? "ArrowDown" : "ArrowUp");
  await newerPutResponse;
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.sectionLayout.order.slice(0, newerOrder.length)).toEqual(newerOrder);
  await expect.poll(() => page.evaluate((prefix) => {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(prefix)) continue;
      try {
        const record = JSON.parse(localStorage.getItem(key) || "null");
        if (record?.field === "sidePanel" && record?.subfield === "sectionLayout") return true;
      } catch {
        // Ignore malformed unrelated records; production also fails soft here.
      }
    }
    return false;
  }, "pi-webui-ui-layout-pending-v4:")).toBe(false);
  releaseDelayedGet();
  await page.waitForTimeout(300);
  const revisionBeforeCollapse = (await serverApi("/api/interface-preferences")).data.layoutRevision;

  captureNextPut = true;
  await page.locator("#toggleSidePanelButton").evaluate((button) => button.click());
  await expect.poll(() => capturedExpectedRevision).toBe(revisionBeforeCollapse);
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.collapsedPanels.right).toBe(true);
  await context.close();
});

test("custom group activation provenance stays private and prevents resurrection across workspace switch and restart without echo writes", async ({ browser }) => {
  test.setTimeout(90_000);

  const activationKeyFor = (org) => `${org.boot}\u0000${org.catalogId}\u0000${org.workspaceId || ""}\u0000${org.activationGeneration}`;
  const putServerCustomGroups = async (customGroups) => {
    const current = await serverApi("/api/interface-preferences");
    await serverApi("/api/interface-preferences", {
      method: "PUT",
      body: {
        expectedLayoutRevision: current.data.layoutRevision,
        layout: { version: 3, terminalTabs: { customGroups } },
      },
    });
  };

  let tabsSnap = await serverApi("/api/tabs");
  assert.ok(tabsSnap.data.organization, "scoped server should advertise workspace organization context");
  while (tabsSnap.data.tabs.length < 2) {
    await serverApi("/api/tabs", {
      method: "POST",
      body: { title: `Group Tab ${tabsSnap.data.tabs.length + 1}`, cwd: join(tempRoot, "other-cwd") },
    });
    tabsSnap = await serverApi("/api/tabs");
  }
  const [alphaTab1, alphaTab2] = tabsSnap.data.tabs;
  const alphaOrg = tabsSnap.data.organization;
  const alphaActivationKey = activationKeyFor(alphaOrg);

  const alphaSave = await serverApi("/api/workspaces", {
    method: "POST",
    body: {
      name: "Layout Alpha",
      overwrite: true,
      boot: alphaOrg.boot,
      catalogId: alphaOrg.catalogId,
      workspaceId: alphaOrg.workspaceId,
      activationGeneration: alphaOrg.activationGeneration,
      groups: [{ title: "Alpha Group", tabIds: [alphaTab1.id, alphaTab2.id] }],
      activeTabId: alphaTab1.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  const alphaWorkspaceId = alphaSave.data.workspace.id;
  const alphaRevisionId = alphaSave.data.workspace.revisionId;

  const betaSave = await serverApi("/api/workspaces", {
    method: "POST",
    body: {
      name: "Layout Beta",
      overwrite: true,
      boot: alphaOrg.boot,
      catalogId: alphaOrg.catalogId,
      workspaceId: alphaOrg.workspaceId,
      activationGeneration: alphaOrg.activationGeneration,
      groups: [],
      activeTabId: alphaTab1.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  const betaWorkspaceId = betaSave.data.workspace.id;
  const betaRevisionId = betaSave.data.workspace.revisionId;

  const beforeBetaLoad = await serverApi("/api/tabs");
  const beforeBetaOrg = beforeBetaLoad.data.organization;
  const betaLoaded = await serverApi(`/api/workspaces/${encodeURIComponent(betaWorkspaceId)}/load`, {
    method: "POST",
    body: {
      boot: beforeBetaOrg.boot,
      catalogId: beforeBetaOrg.catalogId,
      workspaceId: beforeBetaOrg.workspaceId,
      activationGeneration: beforeBetaOrg.activationGeneration,
      groups: [],
      activeTabId: beforeBetaLoad.data.tabs[0]?.id || null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: beforeBetaLoad.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
      targetRevisionId: betaRevisionId,
    },
  });
  const betaOrg = betaLoaded.data.organization;
  const betaActivationKey = activationKeyFor(betaOrg);
  assert.notEqual(betaActivationKey, alphaActivationKey);
  const betaTabs = (await serverApi("/api/tabs")).data.tabs;
  assert.ok(betaTabs.length >= 2, "Layout Beta should restore both ungrouped tabs");

  // Even if server generic layout contains a custom group targeting Beta's live
  // tab IDs, Beta's authoritative workspaceLayout (groups: []) must prevent
  // resurrection on initial load, online reconcile, and reload with zero echo PUTs.
  await putServerCustomGroups({
    version: 1,
    groups: [{ id: "stale-generic-group", title: "Stale Generic", tabIds: [betaTabs[0].id, betaTabs[1].id] }],
  });

  const betaContext = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const betaPage = await betaContext.newPage();
  let betaLayoutPuts = 0;
  await betaPage.route("**/api/interface-preferences", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON()?.layout) betaLayoutPuts += 1;
    await route.continue();
  });
  const betaPrefsLoaded = betaPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const betaTabsLoaded = betaPage.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await betaPage.goto(baseURL);
  await Promise.all([betaPrefsLoaded, betaTabsLoaded]);
  await expect(betaPage.locator(`[data-tab-id="${betaTabs[0].id}"]`).first()).toBeVisible();
  await expect(betaPage.locator(".terminal-tab-custom-group")).toHaveCount(0);
  await expect.poll(() => betaPage.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.terminalGroups)).toEqual({
    version: 1,
    groups: [],
    activationKey: betaActivationKey,
  });

  const reconcilePrefsDone = betaPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  await betaPage.evaluate(() => window.dispatchEvent(new Event("online")));
  await reconcilePrefsDone;
  await expect(betaPage.locator(".terminal-tab-custom-group")).toHaveCount(0);

  const betaReloadPrefs = betaPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const betaReloadTabs = betaPage.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await betaPage.reload();
  await Promise.all([betaReloadPrefs, betaReloadTabs]);
  await expect(betaPage.locator(`[data-tab-id="${betaTabs[0].id}"]`).first()).toBeVisible();
  await expect(betaPage.locator(".terminal-tab-custom-group")).toHaveCount(0);
  expect(await betaPage.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  expect(betaLayoutPuts).toBe(0);
  await betaContext.close();

  // Switching back to Alpha restores Alpha's authoritative saved group under a
  // fresh activationKey without echoing to generic /api/interface-preferences.
  const beforeAlphaLoad = await serverApi("/api/tabs");
  const beforeAlphaOrg = beforeAlphaLoad.data.organization;
  const alphaLoaded = await serverApi(`/api/workspaces/${encodeURIComponent(alphaWorkspaceId)}/load`, {
    method: "POST",
    body: {
      boot: beforeAlphaOrg.boot,
      catalogId: beforeAlphaOrg.catalogId,
      workspaceId: beforeAlphaOrg.workspaceId,
      activationGeneration: beforeAlphaOrg.activationGeneration,
      groups: [],
      activeTabId: beforeAlphaLoad.data.tabs[0]?.id || null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: beforeAlphaLoad.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
      targetRevisionId: alphaRevisionId,
    },
  });
  const alphaReturnOrg = alphaLoaded.data.organization;
  const alphaReturnActivationKey = activationKeyFor(alphaReturnOrg);
  assert.notEqual(alphaReturnActivationKey, betaActivationKey);
  assert.notEqual(alphaReturnActivationKey, alphaActivationKey);
  await putServerCustomGroups(null);

  const alphaContext = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const alphaPage = await alphaContext.newPage();
  let alphaLayoutPuts = 0;
  await alphaPage.route("**/api/interface-preferences", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON()?.layout) alphaLayoutPuts += 1;
    await route.continue();
  });
  const alphaPrefsLoaded = alphaPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const alphaTabsLoaded = alphaPage.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await alphaPage.goto(baseURL);
  await Promise.all([alphaPrefsLoaded, alphaTabsLoaded]);
  await expect(alphaPage.locator(".terminal-tab-custom-group")).toHaveCount(1);
  const storedAlphaGroups = await alphaPage.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.terminalGroups);
  expect(storedAlphaGroups?.activationKey).toBe(alphaReturnActivationKey);
  expect(storedAlphaGroups?.groups).toHaveLength(1);
  expect(await alphaPage.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  expect(alphaLayoutPuts).toBe(0);
  const serverPrefsAfterAlpha = (await serverApi("/api/interface-preferences")).data.layout;
  assert.equal(serverPrefsAfterAlpha.terminalTabs?.customGroups ?? null, null, "passive workspace group restoration must not echo to generic layout");
  await alphaContext.close();

  // After a full process restart, a returning browser holding a stale-boot
  // activationKey must not resurrect those groups onto the new boot's live tabs
  // and must not echo them to the server.
  await stopServer();
  await startServer();
  await putServerCustomGroups(null);
  let restartedTabs = await serverApi("/api/tabs");
  const restartedOrg = restartedTabs.data.organization;
  assert.notEqual(restartedOrg.boot, alphaReturnOrg.boot);
  while (restartedTabs.data.tabs.length < 2) {
    await serverApi("/api/tabs", {
      method: "POST",
      body: { title: `Restart Tab ${restartedTabs.data.tabs.length + 1}`, cwd: join(tempRoot, "other-cwd") },
    });
    restartedTabs = await serverApi("/api/tabs");
  }
  const [restartTab1, restartTab2] = restartedTabs.data.tabs;

  const restartContext = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  await restartContext.addInitScript(({ storageKey, staleActivationKey, tabIds }) => {
    localStorage.setItem(storageKey, JSON.stringify({
      version: 1,
      groups: [{ id: "stale-boot-group", title: "Stale Boot Group", tabIds }],
      activationKey: staleActivationKey,
    }));
  }, {
    storageKey: layoutKeys.terminalGroups,
    staleActivationKey: alphaReturnActivationKey,
    tabIds: [restartTab1.id, restartTab2.id],
  });
  const restartPage = await restartContext.newPage();
  let restartLayoutPuts = 0;
  await restartPage.route("**/api/interface-preferences", async (route) => {
    if (route.request().method() === "PUT" && route.request().postDataJSON()?.layout) restartLayoutPuts += 1;
    await route.continue();
  });
  const restartPrefsLoaded = restartPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const restartTabsLoaded = restartPage.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await restartPage.goto(baseURL);
  await Promise.all([restartPrefsLoaded, restartTabsLoaded]);
  await expect(restartPage.locator(`[data-tab-id="${restartTab1.id}"]`).first()).toBeVisible();
  await expect(restartPage.locator(".terminal-tab-custom-group")).toHaveCount(0);

  const restartReconcileDone = restartPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  await restartPage.evaluate(() => window.dispatchEvent(new Event("online")));
  await restartReconcileDone;
  await expect(restartPage.locator(".terminal-tab-custom-group")).toHaveCount(0);
  expect(await restartPage.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  expect(restartLayoutPuts).toBe(0);
  const serverPrefsAfterRestart = (await serverApi("/api/interface-preferences")).data.layout;
  assert.equal(serverPrefsAfterRestart.terminalTabs?.customGroups ?? null, null, "stale-boot local customGroups must not migrate to server generic layout");
  await restartContext.close();
});

test("failed custom group write on workspace A cannot erase workspace B saved group or submit A as B after reload", async ({ browser }) => {
  test.setTimeout(90_000);

  const activationKeyFor = (org) => `${org.boot}\u0000${org.catalogId}\u0000${org.workspaceId || ""}\u0000${org.activationGeneration}`;
  const putServerLayout = async (layout) => {
    const current = await serverApi("/api/interface-preferences");
    await serverApi("/api/interface-preferences", {
      method: "PUT",
      body: {
        expectedLayoutRevision: current.data.layoutRevision,
        layout,
      },
    });
  };
  await putServerLayout({
    version: 3,
    sidePanel: {
      placement: "right",
      collapsedPanels: { left: false, right: false },
    },
    terminalTabs: { layout: "top", customGroups: null },
  });

  // Ensure two live tabs for Workspace A, save ungrouped Workspace A, then create
  // two distinct tabs for Workspace B and save Workspace B with a saved group.
  let tabsSnap = await serverApi("/api/tabs");
  assert.ok(tabsSnap.data.organization, "scoped server should advertise workspace organization context");
  while (tabsSnap.data.tabs.length < 2) {
    await serverApi("/api/tabs", {
      method: "POST",
      body: { title: `Journal A Tab ${tabsSnap.data.tabs.length + 1}`, cwd: join(tempRoot, "other-cwd") },
    });
    tabsSnap = await serverApi("/api/tabs");
  }
  const [aTab1, aTab2] = tabsSnap.data.tabs;
  const orgA = tabsSnap.data.organization;
  const savedA = await serverApi("/api/workspaces", {
    method: "POST",
    body: {
      name: "Journal Workspace A",
      overwrite: true,
      boot: orgA.boot,
      catalogId: orgA.catalogId,
      workspaceId: orgA.workspaceId,
      activationGeneration: orgA.activationGeneration,
      groups: [],
      activeTabId: aTab1.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  const wsAId = savedA.data.workspace.id;

  // Create two distinct tabs for Workspace B and close A's tabs so A and B have disjoint tab IDs.
  const bCreated1 = await serverApi("/api/tabs", {
    method: "POST",
    body: { title: "Journal B Tab 1", cwd: tempRoot },
  });
  const bCreated2 = await serverApi("/api/tabs", {
    method: "POST",
    body: { title: "Journal B Tab 2", cwd: join(tempRoot, "other-cwd") },
  });
  await serverApi("/api/tabs/close", {
    method: "POST",
    body: { tabIds: [aTab1.id, aTab2.id] },
  });
  const bSeedSnap = await serverApi("/api/tabs");
  const orgBSeed = bSeedSnap.data.organization;
  const savedB = await serverApi("/api/workspaces", {
    method: "POST",
    body: {
      name: "Journal Workspace B",
      overwrite: true,
      boot: orgBSeed.boot,
      catalogId: orgBSeed.catalogId,
      workspaceId: orgBSeed.workspaceId,
      activationGeneration: orgBSeed.activationGeneration,
      groups: [{ title: "Beta Saved Group", tabIds: [bCreated1.data.tab.id, bCreated2.data.tab.id] }],
      activeTabId: bCreated1.data.tab.id,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
    },
  });
  const wsBId = savedB.data.workspace.id;
  assert.ok(wsBId, "workspace B should be saved");

  const beforeLoadA = await serverApi("/api/tabs");
  await serverApi(`/api/workspaces/${encodeURIComponent(wsAId)}/load`, {
    method: "POST",
    body: {
      boot: beforeLoadA.data.organization.boot,
      catalogId: beforeLoadA.data.organization.catalogId,
      workspaceId: beforeLoadA.data.organization.workspaceId,
      activationGeneration: beforeLoadA.data.organization.activationGeneration,
      groups: [],
      activeTabId: beforeLoadA.data.tabs[0]?.id || null,
      hasLocalDraftsHint: false,
      localDraftsDirty: false,
      replaceOpenTabs: true,
      autoSaveCurrent: true,
      confirmedTabs: beforeLoadA.data.tabs.map((tab) => ({ id: tab.id, actionToken: tab.actionToken })),
      targetRevisionId: savedA.data.workspace.revisionId,
    },
  });
  const loadedASnap = await serverApi("/api/tabs");
  const [liveATab1, liveATab2] = loadedASnap.data.tabs;
  assert.ok(liveATab1 && liveATab2, "workspace A should have two live ungrouped tabs");

  // Open same browser context on workspace A with layout PUTs blocked.
  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const page = await context.newPage();
  let allowLayoutWrites = false;
  let blockedLayoutWrites = 0;
  const submittedCustomGroupsPuts = [];
  const allLayoutPutBodies = [];
  await page.route("**/api/interface-preferences", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const payload = request.postDataJSON();
      if (payload?.layout) {
        if (!allowLayoutWrites) {
          blockedLayoutWrites += 1;
          await route.abort("failed");
          return;
        }
        allLayoutPutBodies.push(payload);
        if (Object.hasOwn(payload.layout.terminalTabs || {}, "customGroups")) {
          submittedCustomGroupsPuts.push(payload.layout.terminalTabs.customGroups);
        }
      }
    }
    await route.continue();
  });

  const initialPrefsDone = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const initialTabsDone = page.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await page.goto(baseURL);
  await Promise.all([initialPrefsDone, initialTabsDone]);
  await suppressUnrelatedUpdateNotification(page);
  await expect(page.locator("#sidePanel")).toBeVisible();

  // While PUTs are blocked on A, create a custom group on A AND change a sibling preference (terminalTabs.layout -> "left").
  const firstTab = page.locator(`[data-tab-id="${liveATab1.id}"]`).first();
  const secondTab = page.locator(`[data-tab-id="${liveATab2.id}"]`).first();
  await expect(firstTab).toBeVisible();
  await expect(secondTab).toBeVisible();
  await secondTab.dragTo(firstTab);
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  await setTerminalLayout(page, "left");
  await expect.poll(() => blockedLayoutWrites).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage)
    .filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:"))
    .map((key) => JSON.parse(localStorage.getItem(key) || "null"))
    .some((record) => record?.field === "terminalTabs" && record?.subfield === "customGroups"))).toBe(true);

  // Switch to Workspace B in the SAME browser while layout PUTs remain blocked.
  await page.locator("#commandPaletteButton").click();
  const paletteInput = page.locator("#commandPaletteInput");
  await expect(paletteInput).toBeVisible();
  await paletteInput.fill("Workspace: Load");
  const loadPaletteItem = page.locator("#commandPaletteList button", { hasText: /Workspace: Load/ }).first();
  await expect(loadPaletteItem).toBeVisible();
  await loadPaletteItem.click();
  await expect(page.locator("#workspaceLoadDialog")).toBeVisible();
  const loadBButton = page.locator("#workspaceLoadDialogList").getByRole("button", { name: "Load workspace Journal Workspace B" });
  await expect(loadBButton).toBeVisible();
  await loadBButton.click();
  await expect(page.locator("#workspaceReplaceDialog")).toBeVisible();
  const loadBResponse = page.waitForResponse((response) => response.url().includes(`/api/workspaces/${encodeURIComponent(wsBId)}/load`) && response.request().method() === "POST");
  await page.locator("#workspaceReplaceSwitchButton").click();
  const loadBResult = await loadBResponse;
  expect(loadBResult.status()).toBe(200);

  const bTabsSnap = await serverApi("/api/tabs");
  const orgB = bTabsSnap.data.organization;
  const bActivationKey = activationKeyFor(orgB);
  const [bTab1, bTab2] = bTabsSnap.data.tabs;
  assert.ok(bTab1 && bTab2, "workspace B should restore both grouped tabs");
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  await expect(page.locator(".terminal-tab-custom-group")).toContainText("Beta Saved Group");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.activationKey || "", layoutKeys.terminalGroups)).toBe(bActivationKey);

  // Keep layout PUTs blocked and reload!
  const reloadPrefsDone = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const reloadTabsDone = page.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await page.reload();
  await Promise.all([reloadPrefsDone, reloadTabsDone]);
  await suppressUnrelatedUpdateNotification(page);

  // B's saved group MUST survive reload (never overwritten by A's older pending journal).
  await expect(page.locator(`[data-tab-id="${bTab1.id}"]`).first()).toBeAttached();
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  await expect(page.locator(".terminal-tab-custom-group")).toContainText("Beta Saved Group");
  const storedAfterReload = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.terminalGroups);
  expect(storedAfterReload?.activationKey).toBe(bActivationKey);
  expect(storedAfterReload?.groups?.length).toBe(1);
  expect(storedAfterReload?.groups?.[0]?.title).toBe("Beta Saved Group");
  expect(storedAfterReload?.groups?.[0]?.tabIds).toEqual([bTab1.id, bTab2.id]);

  // Now unblock PUTs and reconcile: sibling terminalTabs.layout MUST sync,
  // while A's customGroups MUST NOT be submitted as B and no activationKey/provenance leaks.
  allowLayoutWrites = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.terminalTabs.layout).toBe("left");
  expect(submittedCustomGroupsPuts).toEqual([]);
  for (const putBody of allLayoutPutBodies) {
    assert.equal(JSON.stringify(putBody).includes("activationKey"), false, "activationKey must stay off the wire");
    assert.equal(JSON.stringify(putBody).includes("provenance"), false, "provenance must stay off the wire");
  }
  const serverPrefsAfterB = (await serverApi("/api/interface-preferences")).data.layout;
  assert.equal(serverPrefsAfterB.terminalTabs?.customGroups ?? null, null, "A's failed customGroups write must never be submitted as B");
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);

  // Seed a stale pre-fix journal WITHOUT provenance alongside B's cached activationKey,
  // reload with PUTs blocked, and verify it also cannot erase B's saved group or submit A as B.
  allowLayoutWrites = false;
  await page.evaluate(({ tabIds }) => {
    localStorage.setItem("pi-webui-ui-layout-pending-v4:stale-unscoped:1:1", JSON.stringify({
      version: 4,
      field: "terminalTabs",
      subfield: "customGroups",
      value: {
        version: 1,
        groups: [{ id: "stale-a-group", title: "Stale Unscoped A", tabIds }],
      },
      updatedAt: Date.now() + 5_000,
    }));
  }, { tabIds: [liveATab1.id, liveATab2.id] });
  const staleReloadPrefs = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const staleReloadTabs = page.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await page.reload();
  await Promise.all([staleReloadPrefs, staleReloadTabs]);
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  await expect(page.locator(".terminal-tab-custom-group")).toContainText("Beta Saved Group");
  allowLayoutWrites = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  expect(submittedCustomGroupsPuts).toEqual([]);

  // Legitimate same-context retry across reload: add a 3rd tab on B and drag it into B's
  // custom group while PUTs are blocked, reload on the SAME B activation, then unblock PUTs
  // and verify B's 3-tab edit survives reload and syncs cleanly with keys kept off the wire.
  const bTab3Res = await serverApi("/api/tabs", {
    method: "POST",
    body: { title: "Journal B Tab 3", cwd: join(tempRoot, "other-cwd") },
  });
  const bTab3 = bTab3Res.data.tab;
  const bTab3ReloadTabs = page.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await page.reload();
  await bTab3ReloadTabs;
  await suppressUnrelatedUpdateNotification(page);
  allowLayoutWrites = false;
  const bTab3Locator = page.locator(`[data-tab-id="${bTab3.id}"]`).first();
  await expect(bTab3Locator).toBeVisible();
  const blockedBeforeSameCtx = blockedLayoutWrites;
  await bTab3Locator.dragTo(page.locator(".terminal-tab-custom-group").first());
  await expect.poll(() => blockedLayoutWrites).toBeGreaterThan(blockedBeforeSameCtx);
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.groups?.[0]?.tabIds || [], layoutKeys.terminalGroups))
    .toEqual([bTab1.id, bTab2.id, bTab3.id]);
  const expectedSameCtxGroups = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), layoutKeys.terminalGroups);
  expect(expectedSameCtxGroups?.activationKey).toBe(bActivationKey);

  const sameCtxReloadPrefs = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  const sameCtxReloadTabs = page.waitForResponse((response) => response.url().includes("/api/tabs") && !response.url().includes("/api/tabs/") && response.request().method() === "GET");
  await page.reload();
  await Promise.all([sameCtxReloadPrefs, sameCtxReloadTabs]);
  await expect(page.locator(".terminal-tab-custom-group")).toHaveCount(1);
  await expect(page.locator(".terminal-tab-custom-group")).toContainText("Beta Saved Group");
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.groups?.[0]?.tabIds || [], layoutKeys.terminalGroups))
    .toEqual([bTab1.id, bTab2.id, bTab3.id]);
  allowLayoutWrites = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.terminalTabs.customGroups).toEqual({
    version: 1,
    groups: expectedSameCtxGroups.groups,
  });
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  for (const putBody of allLayoutPutBodies) {
    assert.equal(JSON.stringify(putBody).includes("activationKey"), false, "activationKey must stay off the wire on same-context retry");
    assert.equal(JSON.stringify(putBody).includes("provenance"), false, "provenance must stay off the wire on same-context retry");
  }

  await context.close();
});

test("width-only server sidePanel hydration keeps cache sparse without echo writes across reloads and online reconcile", async ({ browser }) => {
  test.setTimeout(90_000);
  const resetCurrent = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: resetCurrent.data.layoutRevision,
      layout: { version: 3, sidePanel: null },
    },
  });
  const emptySidePanel = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: emptySidePanel.data.layoutRevision,
      layout: { version: 3, sidePanel: { panelWidths: { left: 399, right: 445 } } },
    },
  });
  const seeded = await serverApi("/api/interface-preferences");
  assert.equal(seeded.data.layout.sidePanel.placement, null);
  assert.deepEqual(seeded.data.layout.sidePanel.collapsedPanels, { left: null, right: null });
  assert.deepEqual(seeded.data.layout.sidePanel.panelWidths, { left: 399, right: 445 });

  const context = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  const page = await context.newPage();
  const layoutPuts = [];
  await page.route("**/api/interface-preferences*", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      layoutPuts.push(request.postDataJSON());
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const json = await response.json();
    // Simulate a server whose layout carries panelWidths only (and no legacy sidePanelWidth).
    if (json?.data?.preferences) json.data.preferences.sidePanelWidth = null;
    await route.fulfill({ response, json });
  });

  // Load 1 and Load 2 from initially empty storage.
  for (let load = 0; load < 2; load += 1) {
    const prefsDone = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
    await page.goto(baseURL);
    await prefsDone;
    await expect(page.locator("#promptInput")).toBeEditable();
    await expect(page.locator("#sidePanelResizeHandle")).toHaveAttribute("aria-valuenow", "445");
    const cachedRecord = await page.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-control-deck-layout-v2") || "null"));
    expect(cachedRecord).toEqual({ panelWidths: { left: 399, right: 445 } });
    expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  }

  // Trigger online reconciliation and confirm zero dirty journal entries or PUTs.
  const onlinePrefsDone = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await onlinePrefsDone;
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-control-deck-layout-v2") || "null"))).toEqual({
    panelWidths: { left: 399, right: 445 },
  });
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("pi-webui-ui-layout-pending-v4:")))).toEqual([]);
  expect(layoutPuts).toEqual([]);

  // Same-origin sibling tab adopting width updates must keep the cache sparse without writing defaults.
  const siblingPage = await context.newPage();
  const siblingPuts = [];
  await siblingPage.route("**/api/interface-preferences*", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      siblingPuts.push(request.postDataJSON());
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const json = await response.json();
    if (json?.data?.preferences) json.data.preferences.sidePanelWidth = null;
    await route.fulfill({ response, json });
  });
  const siblingPrefsDone = siblingPage.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  await siblingPage.goto(baseURL);
  await siblingPrefsDone;
  await expect(siblingPage.locator("#sidePanelResizeHandle")).toHaveAttribute("aria-valuenow", "445");

  const widthPutDone = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "PUT");
  await page.locator("#sidePanelResizeHandle").focus();
  await page.locator("#sidePanelResizeHandle").press("ArrowLeft");
  await widthPutDone;
  await expect(siblingPage.locator("#sidePanelResizeHandle")).toHaveAttribute("aria-valuenow", "469");
  expect(await siblingPage.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-control-deck-layout-v2") || "null"))).toEqual({
    panelWidths: { left: 399, right: 469 },
  });
  expect(siblingPuts).toEqual([]);
  const afterResizeServer = (await serverApi("/api/interface-preferences")).data.layout.sidePanel;
  assert.equal(afterResizeServer.placement, null, "resizing width must not migrate unstored placement");
  assert.deepEqual(afterResizeServer.collapsedPanels, { left: null, right: null }, "resizing width must not migrate unstored collapsedPanels");
  await siblingPage.close();

  // Explicit default edit (collapse then expand back to default false) persists and retries offline without migrating placement.
  let allowCollapseWrites = false;
  let blockedCollapseWrites = 0;
  await page.unroute("**/api/interface-preferences*");
  await page.route("**/api/interface-preferences*", async (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      const payload = request.postDataJSON();
      if (!allowCollapseWrites && payload?.layout?.sidePanel?.collapsedPanels) {
        blockedCollapseWrites += 1;
        await route.abort("failed");
        return;
      }
    }
    await route.continue();
  });
  await page.locator("#toggleSidePanelButton").evaluate((button) => button.click());
  await expect(page.locator("body")).toHaveClass(/side-panel-right-collapsed/);
  await page.locator("#sidePanelExpandButton").evaluate((button) => button.click());
  await expect(page.locator("body")).not.toHaveClass(/side-panel-right-collapsed/);
  await expect.poll(() => blockedCollapseWrites).toBeGreaterThan(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-control-deck-layout-v2") || "null"))).toEqual({
    collapsedPanels: { left: false, right: false },
    panelWidths: { left: 399, right: 469 },
  });

  const retryReloadPrefs = page.waitForResponse((response) => response.url().includes("/api/interface-preferences") && response.request().method() === "GET");
  await page.reload();
  await retryReloadPrefs;
  allowCollapseWrites = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.collapsedPanels).toEqual({ left: false, right: false });
  const afterDefaultCollapse = (await serverApi("/api/interface-preferences")).data.layout.sidePanel;
  assert.equal(afterDefaultCollapse.placement, null, "retrying explicit default collapse must not migrate unstored placement");
  assert.equal(afterDefaultCollapse.sectionLayout.order, null, "retrying explicit default collapse must not migrate unstored sectionLayout");
  await context.close();

  // Legacy migration still migrates stored legacy collapse alongside width-only server state without migrating placement.
  const resetForLegacy = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: resetForLegacy.data.layoutRevision,
      layout: { version: 3, sidePanel: null },
    },
  });
  const seedForLegacy = await serverApi("/api/interface-preferences");
  await serverApi("/api/interface-preferences", {
    method: "PUT",
    body: {
      expectedLayoutRevision: seedForLegacy.data.layoutRevision,
      sidePanelWidth: 445,
      layout: { version: 3, sidePanel: { panelWidths: { left: 399, right: 445 } } },
    },
  });
  const legacyContext = await newReturningContext(browser, { viewport: { width: 1680, height: 1000 } });
  await legacyContext.addInitScript(({ sideCollapsed }) => {
    localStorage.setItem(sideCollapsed, "1");
  }, layoutKeys);
  const legacyPage = await legacyContext.newPage();
  const legacyPuts = [];
  await legacyPage.route("**/api/interface-preferences*", async (route) => {
    if (route.request().method() === "PUT") legacyPuts.push(route.request().postDataJSON());
    await route.continue();
  });
  await legacyPage.goto(baseURL);
  await expect.poll(async () => (await serverApi("/api/interface-preferences")).data.layout.sidePanel.collapsedPanels).toEqual({ left: null, right: true });
  const legacyServer = (await serverApi("/api/interface-preferences")).data.layout.sidePanel;
  assert.equal(legacyServer.placement, null, "legacy collapse migration must not fabricate placement");
  assert.deepEqual(legacyServer.panelWidths, { left: 399, right: 445 }, "legacy collapse migration must preserve server panelWidths");
  expect(legacyPuts.some((body) => Object.hasOwn(body?.layout?.sidePanel || {}, "placement"))).toBe(false);
  await legacyContext.close();
});
