import { expect, test } from "@playwright/test";
import {
  DESKTOP_VIEWPORT,
  PHONE_VIEWPORT,
  apiJson,
  createDisposableWorkspaceServer,
  seedFocusedDesktopLayout,
} from "./sidebar-workspaces-fixture.mjs";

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
test.describe.configure({ retries: 0 });

async function expectComposerLocked(page) {
  await expect(page.locator("#promptInput")).toBeDisabled();
  await expect(page.locator("#promptInput")).not.toBeEditable();
  await expect(page.locator("#attachButton")).toBeDisabled();
  await expect(page.locator("#attachmentInput")).toBeDisabled();
  await expect(page.locator("#sendButton")).toBeDisabled();
  await expect(page.locator("#newTabButton")).toBeDisabled();
}

async function expectComposerOwned(page) {
  await expect(page.locator("#promptInput")).toBeEnabled();
  await expect(page.locator("#promptInput")).toBeEditable();
  await expect(page.locator("#attachButton")).toBeEnabled();
  await expect(page.locator("#attachmentInput")).toBeEnabled();
  await expect(page.locator("#sendButton")).toBeEnabled();
  await expect(page.locator("#newTabButton")).toBeEnabled();
}

test("held initial GET /api/tabs blocks unowned text and attachments, restores ?tab= draft and autofocus, and preserves edits across later reconnect", async ({ browser }) => {
  const server = await createDisposableWorkspaceServer({ sessionCount: 4 });
  try {
    await server.start({ includeCwd: true });
    const initial = await apiJson(server.desktopOrigin, "/api/tabs");
    const tab1 = initial.tabs[0];
    const created = await apiJson(server.desktopOrigin, "/api/tabs", {
      method: "POST",
      body: { cwd: server.project },
    });
    const tab2 = created.tab;
    expect(tab1?.id).toBeTruthy();
    expect(tab2?.id).toBeTruthy();
    expect(tab2.id).not.toBe(tab1.id);

    for (const mode of [
      { label: "desktop", viewport: DESKTOP_VIEWPORT, isMobile: false, hasTouch: false, query: `?tab=${encodeURIComponent(tab2.id)}` },
      { label: "phone", viewport: PHONE_VIEWPORT, isMobile: true, hasTouch: true, query: `?mobileShell=v2&tab=${encodeURIComponent(tab2.id)}` },
    ]) {
      const context = await browser.newContext({
        viewport: mode.viewport,
        isMobile: mode.isMobile,
        hasTouch: mode.hasTouch,
        serviceWorkers: "block",
      });
      try {
        // Seed a real preexisting draft on tab2 through the live app before testing held reload.
        const seedPage = await context.newPage();
        await seedFocusedDesktopLayout(seedPage);
        await seedPage.goto(`${server.desktopOrigin}/${mode.query}`, { waitUntil: "load" });
        await expectComposerOwned(seedPage);
        await expect(seedPage.locator(`#tabBar [data-tab-id="${tab2.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
        const existingDraft = `persisted ${mode.label} draft on tab2`;
        await seedPage.locator("#promptInput").fill(existingDraft);
        await seedPage.evaluate(() => window.dispatchEvent(new Event("pagehide")));
        await seedPage.close();

        // Reload in the same browser storage with initial GET /api/tabs deterministically held.
        const page = await context.newPage();
        let releaseInitialTabs = null;
        let sawInitialTabs = null;
        const initialTabsSeen = new Promise((resolve) => { sawInitialTabs = resolve; });
        const initialTabsGate = new Promise((resolve) => { releaseInitialTabs = resolve; });
        let tabsRequests = 0;

        let holdReconnectTabs = false;
        let releaseReconnectTabs = null;
        let sawReconnectTabs = null;
        const reconnectTabsSeen = new Promise((resolve) => { sawReconnectTabs = resolve; });
        const reconnectTabsGate = new Promise((resolve) => { releaseReconnectTabs = resolve; });

        await page.route("**/api/tabs", async (route) => {
          if (route.request().method() !== "GET") {
            await route.continue();
            return;
          }
          tabsRequests += 1;
          if (tabsRequests === 1) {
            sawInitialTabs();
            await initialTabsGate;
            await route.continue().catch(() => {});
            return;
          }
          if (holdReconnectTabs) {
            sawReconnectTabs();
            await reconnectTabsGate;
            await route.continue().catch(() => {});
            return;
          }
          await route.continue();
        });

        try {
          await page.goto(`${server.desktopOrigin}/${mode.query}`, { waitUntil: "load" });
          await initialTabsSeen;

          // Before authoritative tabs arrive, composer input and attachment controls must be locked.
          await expectComposerLocked(page);
          expect(await page.locator("#tabBar [data-tab-id]").count()).toBe(0);

          // Unowned file drop while startup is pending must not attach or show misleading draft notices.
          await page.evaluate(() => {
            const dt = new DataTransfer();
            dt.items.add(new File(["early"], "early.txt", { type: "text/plain" }));
            const event = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
            document.querySelector("#composer")?.dispatchEvent(event);
          });
          await expect(page.locator("#attachmentTray")).toBeHidden();
          await expect(page.locator("#chat")).not.toContainText("Start a conversation before adding attachments");

          // Release initial /api/tabs -> ?tab=tab2 is selected, existing draft hydrates, composer unlocks.
          releaseInitialTabs();
          await expectComposerOwned(page);
          await expect(page.locator(`#tabBar [data-tab-id="${tab2.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
          await expect(page.locator("#promptInput")).toHaveValue(existingDraft);
          if (!mode.isMobile) {
            await expect(page.locator("#promptInput")).toBeFocused();
          }

          // After initial ownership is established, later reconnect keeps composer editable and keeps edits.
          const liveEdit = `edited ${mode.label} text preserved through reconnect`;
          await page.locator("#promptInput").fill(liveEdit);
          await expect(page.locator("#promptInput")).toBeFocused();
          holdReconnectTabs = true;
          const reconnectMarkerTitle = `Reconnect marker ${mode.label}`;
          const reconnectCreated = await apiJson(server.desktopOrigin, "/api/tabs", {
            method: "POST",
            body: { cwd: server.project, title: reconnectMarkerTitle },
          });
          const reconnectTab = reconnectCreated.tab;
          expect(reconnectTab?.id).toBeTruthy();

          await page.evaluate(() => window.dispatchEvent(new Event("online")));
          await reconnectTabsSeen;

          await expectComposerOwned(page);
          await expect(page.locator("#promptInput")).toHaveValue(liveEdit);
          await expect(page.locator("#promptInput")).toBeFocused();
          await expect(page.locator(`#tabBar [data-tab-id="${reconnectTab.id}"]`)).toHaveCount(0);

          holdReconnectTabs = false;
          releaseReconnectTabs();
          await expect(page.locator(`#tabBar [data-tab-id="${reconnectTab.id}"]`)).toHaveCount(1);
          await expect(page.locator(`#tabBar [data-tab-id="${reconnectTab.id}"]`)).toContainText(reconnectMarkerTitle);
          await expectComposerOwned(page);
          await expect(page.locator("#composer")).toHaveAttribute("data-startup-ownership", "ready");
          await expect(page.locator("#promptInput")).toHaveValue(liveEdit);
          await expect(page.locator(`#tabBar [data-tab-id="${tab2.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
          await expect(page.locator("#promptInput")).toBeFocused();
        } finally {
          holdReconnectTabs = false;
          releaseInitialTabs?.();
          releaseReconnectTabs?.();
          await page.close();
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await server.close();
  }
});

test("initial GET /api/tabs 500 with healthy unrelated APIs shows honest reachable Retry and recovers ?tab= on desktop and phone", async ({ browser }) => {
  const server = await createDisposableWorkspaceServer({ sessionCount: 4 });
  try {
    await server.start({ includeCwd: true });
    const created = await apiJson(server.desktopOrigin, "/api/tabs", {
      method: "POST",
      body: { cwd: server.project },
    });
    const targetTabId = created.tab.id;

    for (const mode of [
      { label: "desktop", viewport: DESKTOP_VIEWPORT, isMobile: false, hasTouch: false, query: `?tab=${encodeURIComponent(targetTabId)}` },
      { label: "phone", viewport: PHONE_VIEWPORT, isMobile: true, hasTouch: true, query: `?mobileShell=v2&tab=${encodeURIComponent(targetTabId)}` },
    ]) {
      const context = await browser.newContext({
        viewport: mode.viewport,
        isMobile: mode.isMobile,
        hasTouch: mode.hasTouch,
        serviceWorkers: "block",
      });
      const page = await context.newPage();
      await seedFocusedDesktopLayout(page);

      let failTabs = true;
      let tabsAttempts = 0;
      let unrelatedSuccesses = 0;

      page.on("response", (response) => {
        const pathname = new URL(response.url()).pathname;
        if (response.ok() && ["/api/defaults", "/api/sidebar-output-mode", "/api/health"].includes(pathname)) {
          unrelatedSuccesses += 1;
        }
      });

      await page.route("**/api/tabs", async (route) => {
        if (route.request().method() !== "GET") {
          await route.continue();
          return;
        }
        tabsAttempts += 1;
        if (failTabs) {
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            body: JSON.stringify({
              ok: false,
              error: "Catalog error reading /home/private/secret/sessions.jsonl",
            }),
          });
          return;
        }
        await route.continue();
      });

      try {
        await page.goto(`${server.desktopOrigin}/${mode.query}`, { waitUntil: "load" });
        await expect.poll(() => tabsAttempts).toBe(1);
        await expect.poll(() => unrelatedSuccesses).toBeGreaterThan(0);

        const panel = page.locator("#serverOfflinePanel");
        const retry = page.locator("#retryServerConnectionButton");
        await expect(panel).toBeVisible();
        await expect(panel).toHaveAttribute("data-mode", "startup-failure");
        await expect(panel).not.toContainText("server is offline");
        await expect(panel).not.toContainText("/home/private/secret");
        await expect(page.locator("#copyServerCommandButton")).toBeHidden();
        await expect(retry).toBeVisible();
        await expect(retry).toBeEnabled();
        await expectComposerLocked(page);
        expect(await page.locator("#tabBar [data-tab-id]").count()).toBe(0);

        // Retrying while /api/tabs still fails keeps failure visible and composer locked.
        await retry.click();
        await expect.poll(() => tabsAttempts).toBe(2);
        await expect(panel).toBeVisible();
        await expect(panel).toHaveAttribute("data-mode", "startup-failure");
        await expect(retry).toBeEnabled();
        await expectComposerLocked(page);

        // Once /api/tabs recovers, clicking Retry restores ?tab=, unlocks composer, and allows attachments.
        failTabs = false;
        await retry.click();
        await expect(panel).toBeHidden();
        await expectComposerOwned(page);
        await expect(page.locator(`#tabBar [data-tab-id="${targetTabId}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
        if (!mode.isMobile) {
          await expect(page.locator("#promptInput")).toBeFocused();
        }
        await page.locator("#promptInput").fill(`recovered ${mode.label} prompt`);
        await page.locator("#attachmentInput").setInputFiles({
          name: "recovered.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("ok"),
        });
        await expect(page.locator("#attachmentTray")).toContainText("recovered.txt");
      } finally {
        await page.close();
        await context.close();
      }
    }
  } finally {
    await server.close();
  }
});

test("zero-tab startup blocks unowned input through held fetch and 500 failure, then unlocks legitimate blank draft on Retry", async ({ browser }) => {
  const server = await createDisposableWorkspaceServer({ sessionCount: 4 });
  try {
    await server.start({ includeCwd: false });
    expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);

    const context = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    await seedFocusedDesktopLayout(page);

    let tabsAttempts = 0;
    let releaseFirstTabs = null;
    let sawFirstTabs = null;
    const firstTabsSeen = new Promise((resolve) => { sawFirstTabs = resolve; });
    const firstTabsGate = new Promise((resolve) => { releaseFirstTabs = resolve; });

    await page.route("**/api/tabs", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      tabsAttempts += 1;
      if (tabsAttempts === 1) {
        sawFirstTabs();
        await firstTabsGate;
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ ok: false, error: "Temporary zero-tab catalog failure" }),
        });
        return;
      }
      await route.continue();
    });

    try {
      await page.goto(server.desktopOrigin, { waitUntil: "load" });
      await firstTabsSeen;

      // Held initial load: locked and no unowned blank draft allocated.
      await expectComposerLocked(page);
      expect(await page.locator("#tabBar [data-draft-id]").count()).toBe(0);

      // Fail initial load -> honest startup failure panel, Retry visible, still locked and no blank draft.
      releaseFirstTabs();
      const panel = page.locator("#serverOfflinePanel");
      const retry = page.locator("#retryServerConnectionButton");
      await expect(panel).toBeVisible();
      await expect(panel).toHaveAttribute("data-mode", "startup-failure");
      await expect(retry).toBeVisible();
      await expect(retry).toBeEnabled();
      await expectComposerLocked(page);
      expect(await page.locator("#tabBar [data-draft-id]").count()).toBe(0);

      // Click Retry -> recovers into legitimate zero-tab blank draft, editable, focused, zero live tabs.
      await retry.click();
      await expect(panel).toBeHidden();
      await expect(page.locator("#emptyStartTitle")).toHaveText("Start a conversation");
      await expectComposerOwned(page);
      await expect(page.locator("#promptInput")).toBeFocused();
      expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);

      const draftText = "owned zero-tab draft after retry";
      await page.locator("#promptInput").fill(draftText);
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await page.reload({ waitUntil: "load" });
      await expectComposerOwned(page);
      await expect(page.locator("#promptInput")).toHaveValue(draftText);
      expect((await apiJson(server.desktopOrigin, "/api/tabs")).tabs).toEqual([]);

      // First enabled click on New thread after zero-tab startup opens the dialog and restores focus on Escape.
      await page.locator("#newTabButton").click();
      await expect(page.locator("#newThreadDialog")).toBeVisible();
      await expect(page.locator('#newThreadList [role="option"]').first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("#newThreadDialog")).toBeHidden();
      await expect(page.locator("#newTabButton")).toBeFocused();
    } finally {
      releaseFirstTabs?.();
      await page.close();
      await context.close();
    }
  } finally {
    await server.close();
  }
});

test("New thread stays disabled before app.js binds its listener and startup owns input, then opens on the first enabled click", async ({ browser }) => {
  const server = await createDisposableWorkspaceServer({ sessionCount: 4 });
  try {
    await server.start({ includeCwd: true });

    const context = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      serviceWorkers: "block",
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      if (window.location.protocol !== "http:" && window.location.protocol !== "https:") return;
      localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({
        v: 1,
        desktopLayout: "focused",
        overviewOpen: true,
      }));
    });
    await seedFocusedDesktopLayout(page);

    let sawAppJs = null;
    let releaseAppJs = null;
    const appJsSeen = new Promise((resolve) => { sawAppJs = resolve; });
    const appJsGate = new Promise((resolve) => { releaseAppJs = resolve; });

    let sawInitialTabs = null;
    let releaseInitialTabs = null;
    const initialTabsSeen = new Promise((resolve) => { sawInitialTabs = resolve; });
    const initialTabsGate = new Promise((resolve) => { releaseInitialTabs = resolve; });
    let tabsGets = 0;

    await page.route("**/app.js*", async (route) => {
      sawAppJs?.();
      sawAppJs = null;
      await appJsGate;
      await route.continue().catch(() => {});
    });
    await page.route("**/api/tabs", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      tabsGets += 1;
      if (tabsGets === 1) {
        sawInitialTabs?.();
        sawInitialTabs = null;
        await initialTabsGate;
      }
      await route.continue().catch(() => {});
    });

    try {
      const gotoPromise = page.goto(server.desktopOrigin, { waitUntil: "domcontentloaded" });
      await appJsSeen;
      await gotoPromise;

      // Before app.js loads and binds listeners, New thread is disabled in HTML.
      await expectComposerLocked(page);

      // Release app.js while initial /api/tabs is still held: listener is bound, but New thread stays disabled until ownership resolves.
      releaseAppJs();
      await initialTabsSeen;
      await expectComposerLocked(page);

      // Initiate the click while still gated; Playwright waits for enabled state rather than losing the click,
      // and the very first enabled click opens the New thread palette.
      const firstClick = page.locator("#newTabButton").click();
      releaseInitialTabs();
      await firstClick;

      await expect(page.locator("#newThreadDialog")).toBeVisible();
      await expect(page.locator('#newThreadList [role="option"]').first()).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("#newThreadDialog")).toBeHidden();
      await expect(page.locator("#newTabButton")).toBeFocused();
      await expectComposerOwned(page);
    } finally {
      releaseAppJs?.();
      releaseInitialTabs?.();
      await page.close();
      await context.close();
    }
  } finally {
    await server.close();
  }
});
