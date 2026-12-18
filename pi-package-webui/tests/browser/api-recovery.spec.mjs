import { expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "./empty-startup-fixture.mjs";
import { navigateFocused } from "./focused-navigation-fixture.mjs";
import { routeMatchedScopedModels } from "./scoped-models-fixture.mjs";

test.use({ video: "off", serviceWorkers: "block", viewport: { width: 1440, height: 900 }, actionTimeout: 10_000 });
test.setTimeout(60_000);

async function createThreadIn(fixture, name) {
  const dir = join(fixture.root, name);
  await mkdir(dir, { recursive: true });
  const { tab } = await fixture.api("/api/tabs", { cwd: dir });
  return { tab, dir };
}

test("hung GET expires within bounded deadline, evicts dedup entry, and subsequent retry succeeds", async ({ page, emptyStartup }) => {
  const { tab } = await createThreadIn(emptyStartup, "hung-get-project");

  // Shorten the browser's default GET deadline deterministically so the test
  // proves bounded expiration and deduplication eviction without waiting 15s.
  await page.route("**/api-recovery.mjs*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    expect(source).toContain("DEFAULT_GET_API_TIMEOUT_MS = 15_000");
    await route.fulfill({
      response,
      body: source.replace("DEFAULT_GET_API_TIMEOUT_MS = 15_000", "DEFAULT_GET_API_TIMEOUT_MS = 450"),
    });
  });

  let hangMessagesRequests = false;
  let messagesAttempt = 0;
  let hungRequestsSeen = 0;
  await page.route("**/api/messages?*", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("tab") !== tab.id || !hangMessagesRequests) {
      return route.continue();
    }
    messagesAttempt += 1;
    if (messagesAttempt === 1) {
      hungRequestsSeen += 1;
      // Hold well beyond the 450ms bounded GET timeout; browser fetch must abort it.
      await delay(5_000);
      await route.fulfill({ json: { ok: true, data: { messages: [] } } }).catch(() => {});
      return;
    }
    await route.fulfill({
      status: 200,
      json: {
        ok: true,
        data: {
          messages: [
            {
              role: "assistant",
              content: [{ type: "text", text: "Recovered after bounded GET timeout" }],
              timestamp: Date.now(),
            },
          ],
        },
      },
    });
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(`${emptyStartup.baseURL}/?tab=${encodeURIComponent(tab.id)}`);
  await expect(page.locator(`#tabBar [data-tab-id="${tab.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#promptInput")).toBeEditable();

  // Trigger a hung GET /api/messages via foreground reconcile (online event),
  // confirm it times out within budget without tripping the full offline panel,
  // evicts the dedup entry, and succeeds on the next refresh.
  hangMessagesRequests = true;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });

  await expect.poll(() => hungRequestsSeen, { timeout: 5_000 }).toBe(1);
  // Wait for the 450ms GET timeout to reject and evict inFlightGetRequests.
  await expect.poll(async () => {
    const text = await page.locator("#eventLog").textContent();
    return text || "";
  }, { timeout: 5_000 }).toMatch(/timed out/i);
  await expect(page.locator("#serverOfflinePanel")).toBeHidden();

  // Trigger a retry: because the timed-out dedup entry was evicted, a fresh
  // GET /api/messages is issued and renders the recovered message.
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });
  await expect.poll(() => messagesAttempt, { timeout: 5_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#chat")).toContainText("Recovered after bounded GET timeout", { timeout: 8_000 });
});

test("tab switch during slow GET rejects stale result from the previous tab", async ({ page, emptyStartup }) => {
  const { tab: tabA } = await createThreadIn(emptyStartup, "slow-tab-a");
  const { tab: tabB } = await createThreadIn(emptyStartup, "fast-tab-b");
  // Give tabB a genuinely distinct model in fake-pi so HTTP and SSE agree.
  await emptyStartup.api(`/api/model?tab=${encodeURIComponent(tabB.id)}`, {
    provider: "fake",
    modelId: "fake-model-alt",
  });
  const stateA = await emptyStartup.api(`/api/state?tab=${encodeURIComponent(tabA.id)}`);

  let holdTabAState = false;
  let releaseTabAState;
  const tabAStateHeld = new Promise((resolve) => {
    releaseTabAState = resolve;
  });
  let tabAStateArrived;
  const sawHeldTabAState = new Promise((resolve) => {
    tabAStateArrived = resolve;
  });

  await page.route("**/api/state?*", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("tab") === tabA.id && holdTabAState) {
      holdTabAState = false;
      tabAStateArrived();
      await Promise.race([tabAStateHeld, delay(5_000)]);
      await route.fulfill({
        status: 200,
        json: {
          ok: true,
          data: {
            ...stateA,
            model: { provider: "fake", id: "stale-tab-a-model", name: "Stale Tab A Model" },
          },
        },
      });
      return;
    }
    return route.continue();
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(`${emptyStartup.baseURL}/?tab=${encodeURIComponent(tabA.id)}`);
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");

  // Start a slow GET /api/state for tabA, then switch to tabB before it resolves.
  holdTabAState = true;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("online"));
  });
  await sawHeldTabAState;

  await page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`).click();
  await expect(page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#statusBar")).toContainText("fake-model-alt");

  // Release tabA's stale response and confirm tabB's status bar is untouched.
  releaseTabAState();
  await delay(300);
  await expect(page.locator("#statusBar")).toContainText("fake-model-alt");
  await expect(page.locator("#statusBar")).not.toContainText("stale-tab-a-model");
});

test("fast external restart resets server action controls via /api/health or webui_connected bootIdentity without /api/health failing", async ({ page, emptyStartup }) => {
  const { tab } = await createThreadIn(emptyStartup, "external-restart-project");
  const originalHealth = await (await page.request.get(`${emptyStartup.baseURL}/api/health`)).json();
  const restartedBootId = "99999999-9999-4999-8999-999999999999";

  let restartedExternally = false;
  let streamGeneration = 0;

  await page.route("**/api/health*", async (route) => {
    await route.fulfill({
      json: {
        ...originalHealth,
        bootIdentity: restartedExternally ? restartedBootId : originalHealth.bootIdentity,
      },
    });
  });

  await page.route("**/api/events?*", async (route) => {
    streamGeneration += 1;
    const connected = {
      type: "webui_connected",
      bootIdentity: restartedExternally ? restartedBootId : originalHealth.bootIdentity,
      version: originalHealth.webuiVersion || "0.11.7",
      agent: "pi",
      piVersion: originalHealth.piVersion || "0.0.0-test",
      tabId: tab.id,
      tabTitle: tab.title,
      cwd: tab.cwd,
    };
    // Keep the first SSE stream closed quickly only after external restart is triggered;
    // on fast restart, /api/health never fails and immediately returns the new bootIdentity.
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
      },
      body: `: connected\n\ndata: ${JSON.stringify(connected)}\n\n`,
    });
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "focused" })));
  await page.goto(`${emptyStartup.baseURL}/?tab=${encodeURIComponent(tab.id)}`);
  await expect(page.locator("#promptInput")).toBeEditable();

  await navigateFocused(page, "Settings");
  await page.getByRole("navigation", { name: "Settings categories" }).getByRole("button", { name: "System", exact: true }).click();
  await expect(page.locator("#serverActionSelect")).toBeVisible();

  // Select a server action so the panel holds pending state from the previous boot.
  await page.locator("#serverActionSelect").selectOption("restart");
  await expect(page.locator("#serverActionSelect")).toHaveValue("restart");
  await expect(page.locator("#runServerActionButton")).toBeEnabled();

  // Flip to the new server bootIdentity without ever making /api/health fail.
  // The SSE reconnect / handleSessionStreamError health probe must detect the
  // new bootIdentity and reset server action controls automatically.
  restartedExternally = true;

  await expect(page.locator("#serverActionSelect")).toHaveValue("", { timeout: 10_000 });
  await expect(page.locator("#serverActionSelect")).toBeEnabled();
  await expect(page.locator("#runServerActionButton")).toBeDisabled();
  await expect(page.locator("#serverActionStatus")).toContainText("Server restarted and reconnected.");
  expect(streamGeneration).toBeGreaterThanOrEqual(2);
});

test("webui_tab_closing stops EventSource reconnect loop and refreshes tabs", async ({ page, emptyStartup }) => {
  const { tab: tabA } = await createThreadIn(emptyStartup, "closing-tab-a");
  const { tab: tabB } = await createThreadIn(emptyStartup, "remaining-tab-b");

  const tabAEventRequests = [];
  let closedAtCount = 0;
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/events" && url.searchParams.get("tab") === tabA.id) {
      tabAEventRequests.push(request.url());
    }
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(`${emptyStartup.baseURL}/?tab=${encodeURIComponent(tabA.id)}`);
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => tabAEventRequests.length, { timeout: 5_000 }).toBeGreaterThanOrEqual(1);
  closedAtCount = tabAEventRequests.length;

  // Close tabA externally via API; the real server emits webui_tab_closing and ends SSE.
  await emptyStartup.api("/api/tabs/close", { ids: [tabA.id], allowEmpty: false });

  // Tab A should disappear from the tab bar and Tab B should become active.
  await expect(page.locator(`#tabBar [data-tab-id="${tabA.id}"]`)).toHaveCount(0, { timeout: 8_000 });
  await expect(page.locator(`#tabBar [data-tab-id="${tabB.id}"] .terminal-tab-button`)).toHaveAttribute("aria-selected", "true", { timeout: 8_000 });

  // Wait briefly to confirm the browser did NOT enter a 404 reconnect loop for closed tabA.
  await delay(600);
  expect(tabAEventRequests.length).toBe(closedAtCount);
});

test("draft-to-tab promotion aborts dispatch and keeps prompt text on /api/model failure, and avoids duplicate optimistic bubbles on success", async ({ page, emptyStartup }) => {
  const workDir = join(emptyStartup.root, "draft-promotion-project");
  await mkdir(workDir, { recursive: true });
  await emptyStartup.api("/api/path-fast-picks", { picks: [{ cwd: workDir, displayCwd: workDir }] });

  // Ensure the draft model catalog and scoped picker offer the same deterministic selectable models.
  const draftModels = [
    { provider: "fake", id: "default-model", name: "Default Model", reasoning: true },
    { provider: "fake", id: "chosen-draft-model", name: "Chosen Draft Model", reasoning: true },
  ];
  await page.route("**/api/models?*", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    await route.fulfill({
      json: {
        ok: true,
        data: {
          models: draftModels,
          defaultProvider: "fake",
          defaultModel: "default-model",
          defaultThinkingLevel: "low",
          enabledModels: draftModels.map((model) => `${model.provider}/${model.id}`),
        },
      },
    });
  });
  await routeMatchedScopedModels(page, draftModels);

  let modelShouldFail = true;
  let thinkingShouldFail = false;
  let promptRequests = 0;
  let holdPrompt = false;
  let releasePrompt;
  let promptHeld = new Promise((resolve) => {
    releasePrompt = resolve;
  });

  await page.route("**/api/model?*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (modelShouldFail) {
      await route.fulfill({ status: 400, json: { ok: false, error: "Selected model fake/chosen-draft-model is unavailable" } });
      return;
    }
    await route.fulfill({ json: { ok: true, data: { model: { provider: "fake", id: "chosen-draft-model" } } } });
  });

  await page.route("**/api/thinking?*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    if (thinkingShouldFail) {
      await route.fulfill({ status: 400, json: { ok: false, error: "Thinking level unsupported by provider" } });
      return;
    }
    await route.fulfill({ json: { ok: true, data: { thinkingLevel: "high" } } });
  });

  await page.route("**/api/prompt?*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    promptRequests += 1;
    if (holdPrompt) {
      await Promise.race([promptHeld, delay(5_000)]);
    }
    return route.continue();
  });

  await page.addInitScript(() => localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({ v: 1, desktopLayout: "classic" })));
  await page.goto(emptyStartup.baseURL);
  await expect(page.locator("#emptyStartTitle")).toHaveText("Start a conversation");
  await expect(page.locator("#promptInput")).toBeEditable();

  // Select folder and draft model via the git footer picker before sending.
  await page.locator(".empty-start-recent-item").click();
  const selectDraftFooterModel = async () => {
    await page.locator("#statusBar .footer-model, #statusBar .footer-tui-model").first().click();
    const picker = page.locator("#statusBar .footer-model-picker");
    await expect(picker).toBeVisible();
    await picker.locator('[data-footer-model-key="fake/chosen-draft-model"]').click();
    await expect(page.locator("#statusBar .footer-model, #statusBar .footer-tui-model").first()).toContainText("chosen-draft-model");
  };
  await selectDraftFooterModel();

  // 1. /api/model failure must abort dispatch, keep text in the promoted tab,
  //    remove any optimistic user bubble, and display a clear error card.
  const abortedText = "Do not dispatch on the wrong model";
  await page.locator("#promptInput").fill(abortedText);
  await page.locator("#sendButton").click();

  await expect(page.locator("#chat")).toContainText("Model switch failed", { timeout: 8_000 });
  await expect(page.locator("#chat")).toContainText("fake/chosen-draft-model");
  await expect(page.locator("#promptInput")).toHaveValue(abortedText);
  await expect(page.locator("#chat .message.user")).toHaveCount(0);
  expect(promptRequests).toBe(0);
  expect((await emptyStartup.commands()).filter((item) => item.type === "prompt" && item.message === abortedText)).toEqual([]);
  expect((await emptyStartup.api("/api/tabs")).tabs).toHaveLength(1);

  // 2. Open a fresh draft with model + thinking, let /api/model succeed and
  //    /api/thinking fail: warn visibly, dispatch once, and never render duplicate
  //    optimistic user bubbles while /api/prompt is in flight.
  modelShouldFail = false;
  thinkingShouldFail = true;
  holdPrompt = true;

  await page.locator("#newTabButton").click();
  await expect(page.locator("#newThreadDialog")).toBeVisible();
  await page.locator("#newThreadList").getByRole("option", { name: /draft-promotion-project/ }).click();
  await expect(page.locator("#emptyStartTitle")).toHaveText("Start a conversation");

  await selectDraftFooterModel();
  await page.locator("#statusBar .footer-thinking").first().click();
  const thinkingPicker = page.locator("#statusBar .footer-thinking-picker");
  await expect(thinkingPicker).toBeVisible();
  await thinkingPicker.locator('[data-footer-thinking-level="high"]').click();

  const successText = "Exactly one optimistic user bubble";
  await page.locator("#promptInput").fill(successText);
  await page.locator("#sendButton").click();

  await expect.poll(() => promptRequests, { timeout: 8_000 }).toBe(1);
  await expect(page.locator("#chat")).toContainText("Thinking level warning");
  await expect(page.locator("#chat .message.user")).toHaveCount(1);
  await expect(page.locator("#chat .message.user").first()).toContainText(successText);

  releasePrompt();
  await expect.poll(async () => (await emptyStartup.commands()).filter((item) => item.type === "prompt" && item.message === successText).length, { timeout: 8_000 }).toBe(1);
  await expect(page.locator("#chat .message.user")).toHaveCount(1);
});
