import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect } from "@playwright/test";
import { test } from "./session-fixture.mjs";
import { navigateFocused } from "./focused-navigation-fixture.mjs";

test.use({ video: "off", serviceWorkers: "block", reducedMotion: "reduce" });
test.setTimeout(60_000);

async function dismissUpdateBanner(page) {
  await page.addStyleTag({ content: "#updateNotification { display: none !important; }" });
}

test("Compact 1080p: Overview Escape, Sampling in Activity/Settings, Options flyout, and non-blocking error toast", async ({ page, ownership }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "focused" })));
  await page.goto(ownership.baseURL);
  await dismissUpdateBanner(page);
  await expect(page.locator("#focusedWorkspace")).toBeVisible();
  await expect(page.locator("#modelSelect")).not.toBeEmpty();

  // 1. Overview closes immediately on Escape while focus stays on its trigger.
  const overviewTrigger = page.getByRole("button", { name: "Overview", exact: true });
  await overviewTrigger.click();
  await expect(overviewTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("region", { name: "Conversation overview" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overviewTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("region", { name: "Conversation overview" })).toBeHidden();
  await expect(overviewTrigger).toBeFocused();

  // 2. Activity -> Sampling parameters renders live controls (not blank), and Settings -> Resources still owns them when opened.
  await navigateFocused(page, "Activity");
  await page.getByRole("combobox", { name: "Activity section", exact: true }).selectOption("sampling");
  await expect(page.locator("#focusedWorkspaceInspectorPanel .sampling-parameters")).toBeVisible();
  await expect(page.locator("#focusedWorkspaceInspectorPanel #reloadSamplingParametersButton")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("compact-activity-sampling.png") });
  await navigateFocused(page, "Settings");
  await page.getByRole("button", { name: "Models and resources", exact: true }).click();
  await expect(page.locator(".settings-workspace .sampling-parameters")).toBeVisible();
  await navigateFocused(page, "Activity");
  await page.getByRole("combobox", { name: "Activity section", exact: true }).selectOption("sampling");
  await expect(page.locator("#focusedWorkspaceInspectorPanel .sampling-parameters")).toBeVisible();

  // 3. More -> Options -> Session flyout stays inside 1920x1080 viewport and items are pointer-clickable.
  await page.locator("#composerActionsButton").click();
  await page.locator("#optionsMenuButton").click();
  const sessionTrigger = page.locator("#optionsSessionSubmenuButton");
  await sessionTrigger.focus();
  await page.keyboard.press("ArrowRight");
  const submenu = page.locator("#optionsSessionSubmenu");
  await expect(submenu).toBeVisible();
  const box = await submenu.boundingBox();
  expect(box).not.toBeNull();
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(1912);
  await page.screenshot({ path: testInfo.outputPath("compact-options-flyout.png") });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // 4. Long stack-trace error toast is condensed and does not obstruct clicking #promptInput.
  await page.route("**/api/prompt?*", (route) => route.fulfill({
    status: 500,
    contentType: "application/json",
    body: JSON.stringify({
      ok: false,
      error: "TypeError: boom\n    at nativeSettingsPayload (file:///very/long/path/bin/pi-webui.mjs:8858:45)\n    at Server.emit (node:events:514:20)\n    at line3\n    at line4",
    }),
  }));
  await page.locator("#promptInput").fill("trigger toast");
  await page.locator("#sendButton").click();
  const toast = page.locator("#noticeToastStack .notice-toast.error").first();
  await expect(toast).toBeVisible();
  const toastText = await toast.locator(".notice-toast-message").textContent();
  expect(toastText).not.toContain("file:///very/long/path");
  await page.screenshot({ path: testInfo.outputPath("compact-toast-top.png") });
  await page.locator("#promptInput").click({ timeout: 2000 });
  await expect(page.locator("#promptInput")).toBeFocused();
  await page.unroute("**/api/prompt?*");
});

test("Classic 1080p: overflowing tabs keep New thread reachable without flipping scroller overflow", async ({ page, ownership }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(`${ownership.baseURL}/?shell=classic`);
  await dismissUpdateBanner(page);
  await expect(page.locator("#tabBar")).toBeVisible();

  // Create 8 extra draft tabs so the top bar overflows horizontally.
  for (let i = 0; i < 8; i += 1) {
    await page.locator("#newTabButton").click();
    await page.locator("#newThreadDialog").getByText("No project", { exact: true }).click();
    await page.locator("#promptInput").fill(`Overflow draft ${i + 1}`);
  }
  await page.locator("#newTabButton").hover();
  const overflowX = await page.locator("#tabBar").evaluate((el) => getComputedStyle(el).overflowX);
  expect(overflowX).not.toBe("visible");
  await page.screenshot({ path: testInfo.outputPath("classic-overflow-tabs.png") });
  await page.locator("#newTabButton").click({ timeout: 3000 });
  await expect(page.locator("#newThreadDialog")).toBeVisible();
  await page.keyboard.press("Escape");
});

test("Mobile & Tablet v2: file viewer visible above chrome, Clear diagnostics works, Close exits surface, Guided Git mirrors disabled, Worktree picker accessible", async ({ browser, ownership }, testInfo) => {
  const sampleFile = join(ownership.tabs[0].cwd, "README.md");
  await writeFile(sampleFile, "# Mobile viewer test\n\nVisible content.\n");

  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await phoneContext.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(`${ownership.baseURL}/?mobileShell=v2`);
  await dismissUpdateBanner(page);
  await expect(page.locator("#mobileShellV2")).toBeVisible();

  // 1. Phone v2 file viewer paints above mobile chrome and Close is hit-testable.
  await page.locator(".mobile-shell-nav").getByRole("button", { name: "Project", exact: true }).click();
  await page.locator("#mobileShellDestination").getByText("README.md", { exact: true }).click();
  await expect(page.locator("#fileViewerPane")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("phone-v2-file-viewer.png") });
  const closeBox = await page.locator("#fileViewerCloseButton").boundingBox();
  expect(closeBox).not.toBeNull();
  const hitClose = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return !!el?.closest("#fileViewerPane");
  }, { x: closeBox.x + closeBox.width / 2, y: closeBox.y + closeBox.height / 2 });
  expect(hitClose).toBe(true);
  await page.locator("#fileViewerCloseButton").click();
  await expect(page.locator("body")).not.toHaveClass(/file-viewer-open/);

  // 2. Guided Git proxy in Project -> Workflows mirrors disabled state of #gitWorkflowButton.
  await page.locator("#mobileProjectTopics").getByRole("tab", { name: "Workflows", exact: true }).click();
  const underlyingDisabled = await page.locator("#gitWorkflowButton").isDisabled();
  expect(await page.getByRole("button", { name: "Guided Git workflow", exact: true }).isDisabled()).toBe(underlyingDisabled);

  // 3. More -> Continuity & diagnostics -> Clear diagnostics succeeds with zero pageerror.
  await page.locator("#mobileMoreButton").click();
  await page.getByRole("button", { name: "Continuity & diagnostics", exact: true }).click();
  await page.getByRole("button", { name: "Clear diagnostics", exact: true }).click();
  expect(pageErrors).toEqual([]);

  // 4. Close on a nested More page dismisses the entire surface in one click.
  await page.locator("#mobileSurfaceCloseButton").click();
  await expect(page.locator("#mobileShellSurface")).toBeHidden();

  // 5. Sessions -> Worktree navigates out of inert layout and shows an interactive picker.
  await page.locator(".mobile-shell-nav").getByRole("button", { name: "Sessions", exact: true }).click();
  await page.locator("#mobileNewWorktreeButton").click();
  const branchPicker = page.locator(".footer-branch-picker");
  await expect(branchPicker).toBeVisible();
  const branchInert = await branchPicker.evaluate((el) => !!el.closest("[inert], [aria-hidden='true']"));
  expect(branchInert).toBe(false);
  await page.screenshot({ path: testInfo.outputPath("phone-v2-worktree-picker.png") });

  await phoneContext.close();

  // 6. Tablet v2 file viewer also paints above .mobile-shell-v2.
  const tabletContext = await browser.newContext({ viewport: { width: 768, height: 1024 } });
  const tabletPage = await tabletContext.newPage();
  await tabletPage.goto(`${ownership.baseURL}/?mobileShell=v2&tabletShell=v2`);
  await dismissUpdateBanner(tabletPage);
  await expect(tabletPage.locator("#mobileShellV2")).toBeVisible();
  await tabletPage.locator(".mobile-shell-nav").getByRole("button", { name: "Project", exact: true }).click();
  await tabletPage.locator("#mobileShellDestination").getByText("README.md", { exact: true }).click();
  await expect(tabletPage.locator("#fileViewerPane")).toBeVisible();
  const tabletLayoutZ = await tabletPage.locator(".layout").evaluate((el) => Number(getComputedStyle(el).zIndex));
  const tabletShellZ = await tabletPage.locator("#mobileShellV2").evaluate((el) => Number(getComputedStyle(el).zIndex));
  expect(tabletLayoutZ).toBeGreaterThan(tabletShellZ);
  await tabletPage.screenshot({ path: testInfo.outputPath("tablet-v2-file-viewer.png") });
  await tabletPage.locator("#fileViewerCloseButton").click();
  await expect(tabletPage.locator("body")).not.toHaveClass(/file-viewer-open/);
  await tabletContext.close();
});
