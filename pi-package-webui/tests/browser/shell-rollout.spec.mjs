import { navigateFocused } from './focused-navigation-fixture.mjs';
import { expect } from "@playwright/test";
import { capture, holdMetadata, INTERFACE_PATH, settleStartup, SHELL_KEY, shellWrites, test } from "./shell-rollout-fixture.mjs";

test.use({ video: "off", serviceWorkers: "block" });
test.setTimeout(45_000);

const choiceKey = "pi-webui-layout-choice-made-v1";
const preference = desktopLayout => JSON.stringify({ v: 1, desktopLayout });
const destinations = page => page.getByRole("navigation", { name: "Workspace destinations" });

const chooser = page => page.getByRole("dialog", { name: "Choose your desktop layout" });

async function open(rollout, options, query = "") {
  const client = await rollout.newPage(options);
  await client.page.goto(`${client.origin}/${query}`);
  await settleStartup(client.page, client.audit);
  return client;
}

async function chooseDesktop(page, layout) {
  if (await page.locator("#focusedWorkspace").isVisible()) {
    await navigateFocused(page, 'Settings');
  } else if (!await page.locator("#desktopShellSelect").isVisible()) {
    await page.locator("#sidePanelSectionToggleControls").click();
  }
  await expect(page.locator("#desktopShellSelect")).toBeVisible();
  await page.locator("#desktopShellSelect").selectOption(layout);
}

for (const [state, cohort] of [
  ["fresh", "fresh"], ["established", "established"], ["legacy", "established"],
  ["legacy-root", "established"], ["xdg-state", "established"], ["agent-root", "established"],
  ["unknown", null], ["custom", "established"],
]) {
  test.describe(`unmocked ${state} installation`, () => {
    test.use({ rolloutState: state });
    test(`existing interface response reports ${String(cohort)} conservatively`, async ({ rollout }) => {
      const data = await rollout.readInterface();
      expect(data).toHaveProperty("shellRolloutCohort", cohort);
      expect(Object.keys(data).sort()).toEqual(["layout", "layoutRevision", "preferences", "shellRolloutCohort"].sort());
      if (state === "custom") return;
      const before = await rollout.rawSettings();
      expect(await rollout.readInterface()).toEqual(data);
      expect(await rollout.rawSettings(), "Reading metadata must not rewrite settings").toEqual(before);
      if (state === "legacy") {
        expect(data.preferences.sidePanelWidth).toBe(420);
        expect(before.rolloutFixture).toBe("legacy-preserved");
      }
      if (state === "unknown") expect(before.shellRollout).toEqual({ version: 99, cohort: "fresh" });
      else expect(before.shellRollout).toEqual({ version: 1, cohort });
    });
  });
}

for (const cohort of ["fresh", "established"]) {
  test.describe(`valid persisted ${cohort} marker`, () => {
    test.use({ rolloutState: `marked-${cohort}` });
    test("survives server restart and cannot be changed by browser interface writes", async ({ rollout }) => {
      const before = await rollout.rawSettings();
      await rollout.restart();
      expect((await rollout.rawSettings()).shellRollout).toEqual(before.shellRollout);
      const { page } = await open(rollout);
      for (const body of [
        { shellRollout: { version: 1, cohort: cohort === "fresh" ? "established" : "fresh" } },
        { shellRolloutCohort: "fresh" },
      ]) {
        const result = await page.evaluate(async ({ endpoint, body }) => {
          const response = await fetch(endpoint, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          return { status: response.status, payload: await response.json() };
        }, { endpoint: INTERFACE_PATH, body });
        expect(result.status).toBe(400);
        expect(result.payload.ok).toBe(false);
      }
      expect((await rollout.rawSettings()).shellRollout).toEqual(before.shellRollout);
      expect((await rollout.rawSettings()).rolloutFixture).toBe("marker-preserved");
      expect(await rollout.readInterface()).toHaveProperty("shellRolloutCohort", cohort);
    });
  });
}

test.describe("existing installation", () => {
  test.use({ rolloutState: "established" });

  for (const previous of ["classic", "focused"]) {
    test(`an earlier ${previous} preference still gets the chooser until a preview is selected`, async ({ rollout }, testInfo) => {
      const prior = { v: 1, desktopLayout: previous, navigation: "top", pinnedActions: ["view:files"] };
      const { page, audit } = await open(rollout, { storage: { [SHELL_KEY]: JSON.stringify(prior) } });
      await expect(chooser(page)).toBeVisible();
      if (previous === "classic") await capture(page, testInfo, "existing-desktop-choice");
      await page.keyboard.press("Escape");
      await expect(chooser(page)).toBeHidden();
      await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: previous === "focused" });
      expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBeNull();
      expect(await shellWrites(page)).toEqual([]);

      const next = previous === "classic" ? "focused" : "classic";
      await chooseDesktop(page, next);
      await page.reload();
      await settleStartup(page, audit);
      await expect(chooser(page)).toBeVisible();
      await chooser(page).getByRole("button", { name: previous === "classic" ? "Use Classic" : "Use Compact" }).click();
      await expect(chooser(page)).toBeHidden();
      expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), SHELL_KEY)).toEqual(prior);
      expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("1");

      await chooseDesktop(page, next);
      await page.reload();
      await settleStartup(page, audit);
      await expect(chooser(page)).toBeHidden();
      await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: next === "focused" });
    });
  }
});

for (const [label, layout] of [["Classic", "classic"], ["Compact", "focused"]]) {
  test(`first visit offers both screenshots and remembers ${label} after reload`, async ({ rollout }, testInfo) => {
    const { page, audit } = await open(rollout);
    const dialog = chooser(page);
    await expect(dialog).toBeVisible();
    for (const name of ["Classic", "Compact"]) {
      const preview = dialog.getByRole("button", { name: `Use ${name}` }).locator("img");
      await expect(preview).toBeVisible();
      await expect.poll(() => preview.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    }
    expect(await shellWrites(page)).toEqual([]);
    if (layout === "classic") await capture(page, testInfo, "fresh-desktop-choice");
    const choice = dialog.getByRole("button", { name: `Use ${label}` });
    if (layout === "focused") {
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name: "Use Classic" })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(choice).toBeFocused();
      await page.keyboard.press("Enter");
    } else await choice.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: layout === "focused" });
    expect(await shellWrites(page)).toHaveLength(1);
    expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference(layout));
    await page.reload();
    await settleStartup(page, audit);
    await expect(dialog).toBeHidden();
    await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: layout === "focused" });
    expect(await shellWrites(page)).toEqual([]);
  });
}

test("a failed save leaves the chooser open and Escape defers the choice", async ({ rollout }) => {
  const { page, audit } = await open(rollout, { viewport: { width: 1060, height: 540 } });
  await page.keyboard.press("Control+k");
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Storage full", "QuotaExceededError");
      return original.call(this, name, value);
    };
  }, SHELL_KEY);
  await chooser(page).getByRole("button", { name: "Use Classic" }).click();
  await expect(chooser(page).getByRole("alert")).toContainText("Couldn’t save");
  await expect(chooser(page).getByRole("alert")).toBeInViewport();
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBeNull();
  await page.keyboard.press("Escape");
  await expect(chooser(page)).toBeHidden();
  await expect(page.locator("#focusedWorkspace")).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBeNull();
  await page.reload();
  await settleStartup(page, audit);
  await expect(chooser(page)).toBeVisible();
});

test("a failed completion write keeps the saved layout and allows retry", async ({ rollout }) => {
  const { page } = await open(rollout);
  await page.evaluate(key => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) {
        Storage.prototype.setItem = original;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      return original.call(this, name, value);
    };
  }, choiceKey);
  const classic = chooser(page).getByRole("button", { name: "Use Classic" });
  await classic.click();
  await expect(chooser(page).getByRole("alert")).toContainText("Layout saved");
  expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference("classic"));
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBeNull();
  await classic.click();
  await expect(chooser(page)).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key), choiceKey)).toBe("1");
});

test("choosing in one tab dismisses the chooser in another tab", async ({ rollout }) => {
  const { page, context, origin } = await open(rollout);
  const second = await context.newPage();
  await second.goto(origin);
  await expect(chooser(second)).toBeVisible();
  await chooser(page).getByRole("button", { name: "Use Classic" }).click();
  await expect(chooser(second)).toBeHidden();
  await expect(second.locator("#focusedWorkspace")).toBeHidden();
  expect(await shellWrites(second)).toEqual([]);
});

for (const scenario of ["new context", "cleared storage", "alternate localhost origin"]) {
  test(`layout choice returns in ${scenario} after a real explicit Classic choice`, async ({ rollout }) => {
    const first = await open(rollout);
    await chooser(first.page).getByRole("button", { name: "Use Classic" }).click();
    await expect(first.page.locator("#focusedWorkspace")).toBeHidden();
    expect(await shellWrites(first.page)).toHaveLength(1);
    await first.page.reload();
    await settleStartup(first.page, first.audit);
    await expect(first.page.locator("#focusedWorkspace")).toBeHidden();
    expect(await first.page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference("classic"));
    expect(await shellWrites(first.page)).toEqual([]);
    let client;
    if (scenario === "cleared storage") {
      await first.page.evaluate(() => localStorage.clear());
      await first.page.reload();
      await settleStartup(first.page, first.audit);
      client = first;
    } else {
      client = await open(rollout, { origin: scenario === "new context" ? rollout.baseURL : rollout.alternateURL });
      expect(await first.page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference("classic"));
    }
    expect(await client.page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBeNull();
    expect(await shellWrites(client.page)).toEqual([]);
    await expect(chooser(client.page)).toBeVisible();
    await expect(client.page.locator("#focusedWorkspace")).toBeVisible();
  });
}

for (const state of ["established", "legacy", "unknown", "custom"]) {
  test.describe(`${state} browser default`, () => {
    test.use({ rolloutState: state });
    test("keeps Classic in clean and alternate-origin contexts without an implicit preference", async ({ rollout }, testInfo) => {
      for (const origin of [rollout.baseURL, rollout.alternateURL]) {
        const { page } = await open(rollout, { origin });
        await expect(chooser(page)).toBeVisible();
        await expect(page.locator("#focusedWorkspace")).toBeHidden();
        await expect(page.locator("#promptInput")).toBeVisible();
        expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBeNull();
        expect(await shellWrites(page)).toEqual([]);
      }
      if (state === "unknown") {
        const { page } = await open(rollout);
        await capture(page, testInfo, "unknown-marker-classic");
      }
    });
  });
}

for (const [name, raw, expected] of [
  ["explicit Classic", preference("classic"), "classic"],
  ["explicit Focused", preference("focused"), "focused"],
  ["malformed record", "{broken", "classic"],
  ["future record", JSON.stringify({ v: 99, desktopLayout: "focused" }), "classic"],
  ["invalid optional field", JSON.stringify({ v: 1, desktopLayout: "focused", navigation: "future" }), "classic"],
]) {
  test(`${name} wins over fresh metadata and remains byte-for-byte unchanged`, async ({ rollout }) => {
    const { page, audit } = await open(rollout, { storage: { [SHELL_KEY]: raw } });
    await expect(chooser(page)).toBeVisible();
    await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: expected === "focused" });
    expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(raw);
    expect(await shellWrites(page)).toEqual([]);
    await page.reload();
    await settleStartup(page, audit);
    await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: expected === "focused" });
    expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(raw);
    expect(await shellWrites(page)).toEqual([]);
  });
}

test("unavailable shell storage stays Classic without a repair write", async ({ rollout }, testInfo) => {
  testInfo.annotations.push({ type: "fault injection", description: "Only the shell preference getItem throws SecurityError; the rest of storage remains live." });
  const { page } = await open(rollout, { unavailable: true });
  await expect(chooser(page)).toBeVisible();
  await expect(page.locator("#focusedWorkspace")).toBeHidden();
  await expect(page.locator("#promptInput")).toBeVisible();
  expect(await shellWrites(page)).toEqual([]);
});

for (const metadata of ["old-server", "unavailable"]) {
  test(`${metadata} metadata conservatively keeps an absent preference Classic`, async ({ rollout }, testInfo) => {
    testInfo.annotations.push({ type: "HTTP mock", description: `${metadata}: only GET ${INTERFACE_PATH}; all mutations and other endpoints stay real.` });
    const { page, audit } = await rollout.newPage();
    await page.route(url => url.pathname === INTERFACE_PATH, async route => {
      if (route.request().method() !== "GET") return route.continue();
      if (metadata === "unavailable") return route.fulfill({ status: 503, json: { ok: false, error: "Fixture metadata unavailable" } });
      const response = await route.fetch();
      const payload = await response.json();
      delete payload.data.shellRolloutCohort;
      await route.fulfill({ response, json: payload });
    });
    await page.goto(rollout.baseURL);
    await settleStartup(page, audit);
    await expect(chooser(page)).toBeVisible();
    await expect(page.locator("#focusedWorkspace")).toBeHidden();
    expect(await shellWrites(page)).toEqual([]);
  });
}

for (const explicit of [null, "focused"]) {
  test(`Classic URL recovery wins across all viewports with ${explicit ? "an explicit Focused" : "an absent"} preference`, async ({ rollout }, testInfo) => {
    const storage = explicit ? { [SHELL_KEY]: preference(explicit) } : {};
    const { page, audit } = await open(rollout, { storage }, "?shell=classic&mobileShell=v2&tabletShell=v2");
    await expect(chooser(page)).toBeHidden();
    await page.locator("#promptInput").fill("recovery keeps this draft");
    await page.locator("#promptInput").evaluate(node => { window.rolloutPrompt = node; });
    for (const width of [390, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("#focusedWorkspace")).toBeHidden();
      await expect(page.locator("#mobileShellV2")).toBeHidden();
      await expect(page.locator("#promptInput")).toHaveValue("recovery keeps this draft");
      expect(await page.locator("#promptInput").evaluate(node => node === window.rolloutPrompt)).toBe(true);
    }
    expect(await shellWrites(page)).toEqual([]);
    expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(explicit ? preference(explicit) : null);
    if (explicit) await capture(page, testInfo, "classic-recovery");
    await page.goto(rollout.baseURL);
    await settleStartup(page, audit);
    await expect(page.locator("#focusedWorkspace")).toBeVisible();
  });
}

test("real layout controls keep canonical composer, draft and settings nodes through rollback and reload", async ({ rollout }, testInfo) => {
  const { page, audit } = await open(rollout, { storage: { [SHELL_KEY]: preference("focused"), [choiceKey]: "1" } });
  await page.locator("#promptInput").fill("W7 canonical draft survives presentation changes");
  await page.evaluate(() => {
    window.rolloutNodes = Object.fromEntries(["promptInput", "sendButton", "modelSelect", "desktopShellSelect"].map(id => [id, document.getElementById(id)]));
  });
  await chooseDesktop(page, "classic");
  await expect(page.locator("#focusedWorkspace")).toBeHidden();
  await expect(page.locator("#promptInput")).toHaveValue("W7 canonical draft survives presentation changes");
  await chooseDesktop(page, "focused");
  await destinations(page).getByRole("button", { name: "Conversation", exact: true }).click();
  await expect(page.locator("#promptInput")).toHaveValue("W7 canonical draft survives presentation changes");
  expect(await page.evaluate(() => Object.entries(window.rolloutNodes).every(([id, node]) => node === document.getElementById(id) && document.querySelectorAll(`#${id}`).length === 1))).toBe(true);
  expect((await shellWrites(page)).map(write => JSON.parse(write.value).desktopLayout)).toEqual(["classic", "focused"]);
  await capture(page, testInfo, "explicit-focused-canonical-draft");
  await chooseDesktop(page, "classic");
  await page.reload();
  await settleStartup(page, audit);
  await expect(page.locator("#focusedWorkspace")).toBeHidden();
  expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference("classic"));
  expect(await shellWrites(page)).toEqual([]);
});

test("delayed real fresh metadata preserves the initial Focused deep link, canonical draft and Back history", async ({ rollout }, testInfo) => {
  testInfo.annotations.push({ type: "HTTP delay", description: "Only real interface GET responses are held, with an eight-second maximum; no payload is changed." });
  const { page, audit } = await rollout.newPage();
  const gate = await holdMetadata(page);
  try {
    await page.goto(`${rollout.baseURL}/?view=project&inspector=files`);
    await gate.seen;
    await expect(page.locator("#modelSelect")).not.toBeEmpty();
    await chooser(page).getByRole("button", { name: "Close without saving" }).click();
    await page.locator("#promptInput").fill("draft entered before cohort hydration");
    await page.evaluate(() => {
      window.rolloutPrompt = document.getElementById("promptInput");
      window.rolloutFiles = document.getElementById("fileTreeSearchInput");
    });
    gate.release();
    await settleStartup(page, audit);
    expect(gate.expired).toBe(false);
    await capture(page, testInfo, "delayed-deep-link-observed");
    await expect(page.locator("#focusedWorkspace")).toBeVisible();
    await expect(page.locator("#focusedWorkspace")).toHaveAttribute("data-destination", "project");
    await expect(page.locator("#fileTreeSearchInput")).toBeVisible();
    await page.locator("#fileTreeSearchInput").fill("retain W7 file filter");
    const mutationsAfterMigration = audit.mutations.length;
    await navigateFocused(page, 'Settings');
    await expect(page.locator("#desktopShellSelect")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#focusedWorkspace")).toHaveAttribute("data-destination", "project");
    await expect(page).toHaveURL(/\?view=project&inspector=files$/);
    await expect(page.locator("#fileTreeSearchInput")).toHaveValue("retain W7 file filter");
    await destinations(page).getByRole("button", { name: "Conversation", exact: true }).click();
    await expect(page.locator("#promptInput")).toHaveValue("draft entered before cohort hydration");
    expect(await page.evaluate(() => window.rolloutPrompt === document.getElementById("promptInput") && window.rolloutFiles === document.getElementById("fileTreeSearchInput"))).toBe(true);
    await settleStartup(page, audit);
    expect(audit.mutations.slice(mutationsAfterMigration), "Navigation after the real migration must not save layout").toEqual([]);
    expect(await shellWrites(page)).toEqual([]);
  } finally {
    gate.release();
  }
});

for (const choice of ["classic", "focused"]) {
  test(`an explicit ${choice} control choice wins while real cohort metadata is delayed`, async ({ rollout }, testInfo) => {
    testInfo.annotations.push({ type: "HTTP delay", description: "Real interface GET responses held for at most eight seconds while a desktop layout control is used." });
    const { page, audit } = await rollout.newPage();
    const gate = await holdMetadata(page);
    try {
      await page.goto(rollout.baseURL);
      await gate.seen;
      await expect(page.locator("#modelSelect")).not.toBeEmpty();
      await chooser(page).getByRole("button", { name: "Close without saving" }).click();
      await chooseDesktop(page, choice);
      expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference(choice));
      const beforeHydration = await shellWrites(page);
      expect(beforeHydration).toHaveLength(1);
      gate.release();
      await settleStartup(page, audit);
      expect(gate.expired).toBe(false);
      await expect(page.locator("#focusedWorkspace")).toBeVisible({ visible: choice === "focused" });
      expect(await page.evaluate(key => localStorage.getItem(key), SHELL_KEY)).toBe(preference(choice));
      expect(await shellWrites(page), "Late hydration cannot overwrite the explicit control choice").toEqual(beforeHydration);
    } finally {
      gate.release();
    }
  });
}

for (const [phone, tablet] of [["preview", "legacy"], ["legacy", "preview"]]) {
  test(`fresh desktop rollout leaves phone=${phone} and tablet=${tablet} independent`, async ({ rollout }, testInfo) => {
    const { page } = await open(rollout, {
      storage: { "pi-webui-mobile-shell-v2": phone, "pi-webui-tablet-shell-v2": tablet }, viewport: { width: 390, height: 844 },
    });
    await expect(page.locator("#focusedWorkspace")).toBeHidden();
    await expect(page.locator("#mobileShellV2")).toBeVisible({ visible: phone === "preview" });
    await expect(chooser(page)).toBeHidden();
    await page.locator("#promptInput").fill("independent compact mode draft");
    await page.locator("#promptInput").evaluate(node => { window.rolloutPrompt = node; });
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(page.locator("#focusedWorkspace")).toBeHidden();
    await expect(page.locator("#mobileShellV2")).toBeVisible({ visible: tablet === "preview" });
    if (tablet === "preview") await capture(page, testInfo, "independent-tablet-mode");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator("#focusedWorkspace")).toBeVisible();
    await expect(page.locator("#mobileShellV2")).toBeHidden();
    await expect(chooser(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(chooser(page)).toBeHidden();
    await expect(page.locator("#promptInput")).toHaveValue("independent compact mode draft");
    expect(await page.locator("#promptInput").evaluate(node => node === window.rolloutPrompt)).toBe(true);
    expect(await page.evaluate(() => [localStorage.getItem("pi-webui-mobile-shell-v2"), localStorage.getItem("pi-webui-tablet-shell-v2")])).toEqual([phone, tablet]);
    expect(await shellWrites(page)).toEqual([]);
  });
}

test.describe("metadata-only hydration", () => {
  test.use({ rolloutState: "established" });
  test("does not need a layout revision and causes no preference, layout or pending-journal write", async ({ rollout }, testInfo) => {
    testInfo.annotations.push({ type: "HTTP mock", description: "After real startup migration, interface GET supplies fresh cohort metadata, null width/layout and no layoutRevision. The width cache is removed before reload to isolate cohort-only hydration. All mutations remain real and are counted." });
    const { page, audit } = await open(rollout);
    const serverBefore = await rollout.readInterface();
    await page.evaluate(() => localStorage.removeItem("pi-webui-side-panel-width"));
    const mutationStart = audit.mutations.length;
    const gate = await holdMetadata(page, payload => {
      const data = { ...payload.data, preferences: { sidePanelWidth: null }, shellRolloutCohort: "fresh", layout: null };
      delete data.layoutRevision;
      return { ...payload, data };
    });
    try {
      await page.reload();
      await gate.seen;
      await expect(page.locator("#modelSelect")).not.toBeEmpty();
      // Let synchronous cache startup finish while the metadata response is held.
      await page.waitForTimeout(350);
      const storageStart = await page.evaluate(() => window.rolloutStorageWrites.length);
      gate.release();
      await settleStartup(page, audit);
      expect(gate.expired).toBe(false);
      await capture(page, testInfo, "metadata-only-hydration-observed");
      await expect.soft(page.locator("#focusedWorkspace")).toBeVisible();
      expect(await shellWrites(page)).toEqual([]);
      expect(audit.mutations.slice(mutationStart), "Every interface mutation since reload is counted, including migration").toEqual([]);
      const layoutWrites = await page.evaluate(start => {
        const keys = new Set([
          "pi-webui-control-deck-layout-v2", "pi-webui-side-panel-width", "pi-webui-file-viewer-width",
          "pi-webui-composer-action-order-v1", "pi-webui-composer-action-layout-v2", "pi-webui-control-visibility-hidden-ids-v1",
          "pi-webui-terminal-tabs-layout", "pi-webui-terminal-custom-groups-v1", "pi-webui-terminal-tabs-sidebar-width",
          "pi-webui-footer-scoped-model-order-v1", "pi-webui-side-panel-collapsed", "pi-webui-side-panel-sections-collapsed",
          "pi-webui-side-panel-sections-hidden", "pi-webui-side-panel-section-order-v1",
        ]);
        return window.rolloutStorageWrites.slice(start).filter(write => write.method === "clear" || keys.has(write.key) || write.key?.startsWith("pi-webui-ui-layout-pending-"));
      }, storageStart);
      expect(layoutWrites, "Metadata alone must not write layout caches or mutation journals").toEqual([]);
      const serverAfter = await rollout.readInterface();
      expect(serverAfter.layout).toEqual(serverBefore.layout);
      expect(serverAfter.layoutRevision).toBe(serverBefore.layoutRevision);
    } finally {
      gate.release();
    }
  });
});
