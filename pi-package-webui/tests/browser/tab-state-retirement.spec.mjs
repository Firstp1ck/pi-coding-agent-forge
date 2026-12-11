import { expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "./empty-startup-fixture.mjs";

test.use({ video: "off", serviceWorkers: "block", viewport: { width: 1440, height: 900 }, actionTimeout: 10_000 });
test.setTimeout(60_000);

async function createThreadIn(fixture, name) {
  const dir = join(fixture.root, name);
  await mkdir(dir, { recursive: true });
  const { tab } = await fixture.api("/api/tabs", { cwd: dir });
  return { tab, dir };
}

test("closing a thread retires its persisted prompt history and last-user-prompt state without affecting sibling or new threads", async ({ page, emptyStartup }) => {
  const { tab: tabA } = await createThreadIn(emptyStartup, "retire-history-a");
  const { tab: tabB } = await createThreadIn(emptyStartup, "retire-history-b");
  const recordedTranscripts = new Map([
    [tabA.id, []],
    [tabB.id, []],
  ]);

  await page.route("**/api/prompt?*", async (route) => {
    const url = new URL(route.request().url());
    const tabId = url.searchParams.get("tab");
    if (route.request().method() === "POST" && recordedTranscripts.has(tabId)) {
      const body = route.request().postDataJSON();
      if (body?.message) {
        recordedTranscripts.get(tabId).push({
          role: "user",
          content: [{ type: "text", text: body.message }],
          timestamp: Date.now(),
        });
      }
    }
    return route.continue();
  });

  await page.route("**/api/messages?*", async (route) => {
    const url = new URL(route.request().url());
    const tabId = url.searchParams.get("tab");
    const messages = recordedTranscripts.get(tabId);
    if (messages?.length) {
      await route.fulfill({ status: 200, json: { ok: true, data: { messages } } });
      return;
    }
    return route.continue();
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(`${emptyStartup.baseURL}/?tab=${encodeURIComponent(tabA.id)}`);
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#promptInput")).toBeEditable();

  // Populate prompt history and last-user-prompt on Tab A.
  await page.locator("#promptInput").fill("Alpha prompt history item");
  await page.locator("#sendButton").click();
  await expect.poll(async () => page.evaluate((id) => ({
    history: JSON.parse(localStorage.getItem("pi-webui-prompt-history") || "{}")[id] || [],
    last: JSON.parse(localStorage.getItem("pi-webui-last-user-prompts") || "{}")[id]?.text || "",
  }), tabA.id), { timeout: 8_000 }).toEqual({
    history: ["Alpha prompt history item"],
    last: "Alpha prompt history item",
  });

  // Confirm ArrowUp recalls Tab A's history while Tab A is live.
  await expect(page.locator("#promptInput")).toHaveValue("");
  await page.locator("#promptInput").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#promptInput")).toHaveValue("Alpha prompt history item");
  await page.locator("#promptInput").fill("");

  // Switch to Tab B and populate its own prompt history + last-user-prompt (negative control).
  await page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`).click();
  await expect(page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await page.locator("#promptInput").fill("Beta prompt history item");
  await page.locator("#sendButton").click();
  await expect.poll(async () => page.evaluate((id) => ({
    history: JSON.parse(localStorage.getItem("pi-webui-prompt-history") || "{}")[id] || [],
    last: JSON.parse(localStorage.getItem("pi-webui-last-user-prompts") || "{}")[id]?.text || "",
  }), tabB.id), { timeout: 8_000 }).toEqual({
    history: ["Beta prompt history item"],
    last: "Beta prompt history item",
  });

  // Close Tab A externally so retirement runs through syncTabMetadata -> tabScopedState.retireMissing.
  await emptyStartup.api("/api/tabs/close", { ids: [tabA.id], allowEmpty: false });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"]`)).toHaveCount(0, { timeout: 8_000 });
  await expect(page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");

  // Persisted prompt history and last-user-prompt caches must drop Tab A while keeping Tab B.
  await expect.poll(async () => page.evaluate((id) => {
    const history = JSON.parse(localStorage.getItem("pi-webui-prompt-history") || "{}");
    const lastPrompts = JSON.parse(localStorage.getItem("pi-webui-last-user-prompts") || "{}");
    return { hasHistory: Object.prototype.hasOwnProperty.call(history, id), hasLast: Object.prototype.hasOwnProperty.call(lastPrompts, id) };
  }, tabA.id), { timeout: 8_000 }).toEqual({ hasHistory: false, hasLast: false });

  const tabBStorage = await page.evaluate((id) => ({
    history: JSON.parse(localStorage.getItem("pi-webui-prompt-history") || "{}")[id] || [],
    last: JSON.parse(localStorage.getItem("pi-webui-last-user-prompts") || "{}")[id]?.text || "",
  }), tabB.id);
  expect(tabBStorage.history).toContain("Beta prompt history item");
  expect(tabBStorage.last).toBe("Beta prompt history item");

  // Open a fresh third thread and verify zero history or last-prompt leaks into it.
  const { tab: tabC } = await createThreadIn(emptyStartup, "retire-history-c");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(`#tabBar [data-tab-id="${tabC.id}"]`)).toHaveCount(1, { timeout: 8_000 });
  await page.locator(`#tabBar [data-tab-id="${tabC.id}"] .terminal-tab-button`).click();
  await expect(page.locator(`#tabBar [data-tab-id="${tabC.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await page.locator("#promptInput").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#promptInput")).toHaveValue("");
  await expect(page.locator("#stickyUserPromptButton")).toBeHidden();
});

test("reopened thread with reused tab ID receives zero stale queue, history, draft, or feature-decision state", async ({ page, emptyStartup }) => {
  const { tab: tabA } = await createThreadIn(emptyStartup, "reuse-state-a");
  const { tab: tabB } = await createThreadIn(emptyStartup, "reuse-state-b");
  const health = await (await page.request.get(`${emptyStartup.baseURL}/api/health`)).json();

  let tabAPhase = "initial"; // "initial" | "closed" | "reopened"

  await page.route("**/api/events?*", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("tab") !== tabA.id) return route.continue();
    const connected = {
      type: "webui_connected",
      bootIdentity: health.bootIdentity,
      version: health.webuiVersion || "0.11.7",
      agent: "pi",
      piVersion: health.piVersion || "0.0.0-test",
      tabId: tabA.id,
      tabTitle: tabA.title,
      cwd: tabA.cwd,
    };
    const events = [connected];
    if (tabAPhase === "initial") {
      events.push(
        {
          type: "queue_update",
          tabId: tabA.id,
          source: "pi-runtime",
          steering: [],
          followUp: ["Stale queued follow-up on Tab A"],
        },
        {
          type: "extension_ui_request",
          id: "ext-feature-output-a",
          tabId: tabA.id,
          method: "setStatus",
          statusKey: "feature-decision-output",
          statusText: JSON.stringify({ kind: "feature_complex", reason: "Tab A stale classifier output." }),
        },
        {
          type: "extension_ui_request",
          id: "ext-feature-category-a",
          tabId: tabA.id,
          method: "setStatus",
          statusKey: "feature-category",
          statusText: "complex-feature",
        },
      );
    }
    const body = `: connected\n\n${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("")}`;
    await route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
      body,
    });
  });

  await page.route("**/api/tabs*", async (route) => {
    if (route.request().method() !== "GET" || tabAPhase !== "reopened") return route.continue();
    const response = await route.fetch();
    const payload = await response.json();
    const currentTabs = Array.isArray(payload.data?.tabs) ? payload.data.tabs : [];
    const withReopenedTabA = currentTabs.some((item) => item.id === tabA.id)
      ? currentTabs
      : [...currentTabs, { ...tabA, running: true, activity: { status: "idle", isWorking: false, runStarted: false, completionSerial: 0 } }];
    await route.fulfill({ response, json: { ...payload, data: { ...payload.data, tabs: withReopenedTabA } } });
  });

  await page.route("**/api/messages?*", async (route) => {
    const url = new URL(route.request().url());
    if (tabAPhase === "reopened" && url.searchParams.get("tab") === tabA.id) {
      await route.fulfill({ status: 200, json: { ok: true, data: { messages: [] } } });
      return;
    }
    return route.continue();
  });

  await page.route("**/api/state?*", async (route) => {
    const url = new URL(route.request().url());
    if (tabAPhase === "reopened" && url.searchParams.get("tab") === tabA.id) {
      await route.fulfill({ status: 200, json: { ok: true, data: { isStreaming: false, isCompacting: false, pendingMessageCount: 0 } } });
      return;
    }
    return route.continue();
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(`${emptyStartup.baseURL}/?tab=${encodeURIComponent(tabA.id)}`);
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");

  // Confirm Tab A received queued message and feature-decision state.
  await expect(page.locator("#followUpQueueTrigger")).toBeVisible({ timeout: 8_000 });
  await expect(page.locator("#followUpQueueTriggerCount")).toHaveText("1");
  await expect(page.locator("#featureCategoryTag")).toBeVisible({ timeout: 8_000 });
  await expect(page.locator("#featureCategoryTag")).toHaveText("complex-feature");
  await expect(page.locator("#featureCategoryTag")).toBeEnabled();

  // Populate prompt history AND an unsent composer draft on Tab A.
  await page.locator("#promptInput").fill("Stale Tab A prompt");
  await page.locator("#sendButton").click();
  await expect.poll(async () => {
    const raw = await page.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-prompt-history") || "{}"));
    return raw[tabA.id] || [];
  }, { timeout: 8_000 }).toContain("Stale Tab A prompt");
  await page.locator("#promptInput").fill("Stale Tab A unsent draft");

  // Switch to Tab B and keep a distinct live draft + history (negative control).
  await page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`).click();
  await expect(page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await page.locator("#promptInput").fill("Live Tab B prompt");
  await page.locator("#sendButton").click();
  await expect.poll(async () => {
    const raw = await page.evaluate(() => JSON.parse(localStorage.getItem("pi-webui-prompt-history") || "{}"));
    return raw[tabB.id] || [];
  }, { timeout: 8_000 }).toContain("Live Tab B prompt");
  await page.locator("#promptInput").fill("Live Tab B draft");

  // Close Tab A on the real server so syncTabMetadata retires all Tab A state.
  tabAPhase = "closed";
  await emptyStartup.api("/api/tabs/close", { ids: [tabA.id], allowEmpty: false });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"]`)).toHaveCount(0, { timeout: 8_000 });

  // Reopen a clean thread reusing Tab A's ID and activate it.
  tabAPhase = "reopened";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"]`)).toHaveCount(1, { timeout: 8_000 });
  await page.locator(`#tabBar [data-tab-id="${tabA.id}"] .terminal-tab-button`).click();
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");

  // Zero stale queue, feature decision, draft, or prompt history may reappear on the reopened ID.
  await expect(page.locator("#followUpQueueTrigger")).toBeHidden();
  await expect(page.locator("#featureCategoryTag")).toBeHidden();
  await expect(page.locator("#promptInput")).toHaveValue("");
  await page.locator("#promptInput").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#promptInput")).toHaveValue("");

  // Negative control: Tab B's live draft and history remain completely intact.
  await page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`).click();
  await expect(page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#promptInput")).toHaveValue("Live Tab B draft");
  await page.locator("#promptInput").fill("");
  await page.locator("#promptInput").focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#promptInput")).toHaveValue("Live Tab B prompt");
});
