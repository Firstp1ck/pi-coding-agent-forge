import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { test } from "./session-fixture.mjs";

test.use({
  launchOptions: { executablePath: process.env.PI_WEBUI_TEST_CHROMIUM },
  viewport: { width: 1280, height: 800 },
  serviceWorkers: "block", reducedMotion: "reduce", video: "off",
});

async function open(page, ownership) {
  await page.route("**/api/update-status*", route => route.fulfill({ json: { ok: true, data: { components: {} } } }));
  await page.goto(ownership.baseURL + "/?tab=" + ownership.tabs[0].id);
  await expect(page.locator("#chat .assistant").first()).toContainText("fake answer");
}

async function cite(page) {
  await page.locator("#chat .assistant .markdown-body").first().evaluate(el => {
    const text = el.querySelector("p").firstChild;
    window.getSelection().setBaseAndExtent(text, 5, text, 11);
  });
  await page.getByRole("button", { name: "Cite selection in composer" }).click();
}

async function react(page, name = "Explain this") {
  const bubble = page.locator("#chat .message.assistant").first();
  await bubble.hover();
  await bubble.locator(".feedback-trigger").click();
  await page.locator("#feedbackMenu").getByRole("button", { name, exact: true }).click();
}

test("Feedback matches Copy and keeps its keyboard focus on dismissal", async ({ page, ownership }) => {
  await open(page, ownership);
  const bubble = page.locator("#chat .message.assistant").first();
  await bubble.hover();
  const trigger = bubble.getByRole("button", { name: /Feedback/ });
  const copy = bubble.locator(".message-copy-button");
  const appearance = button => button.evaluate(el => {
    const { color, background, boxShadow, borderRadius } = getComputedStyle(el);
    return { color, background, boxShadow, borderRadius };
  });
  expect(await appearance(trigger)).toEqual(await appearance(copy));
  await trigger.press("Enter");
  await expect(page.locator("#feedbackMenu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("Reply adds the finished answer to the current draft and sends only on request", async ({ page, ownership }) => {
  await open(page, ownership);
  const sent = [];
  page.on("request", req => {
    if (new URL(req.url()).pathname === "/api/prompt") sent.push(req);
  });
  const answer = page.locator("#chat .message.assistant").first();
  await page.locator("#promptInput").fill("Existing question");
  await answer.getByRole("button", { name: "Reply to this message" }).click();
  const editor = page.locator("#citationEditor");
  await expect(editor).toBeFocused();
  await expect(editor).toContainText("Existing question");
  await expect(editor.locator(".citation-link")).toHaveText("❞ fake answer");
  await page.keyboard.type("Why?");
  await editor.locator(".citation-link").click();
  await expect(answer).toHaveClass(/citation-source/);
  expect(sent).toHaveLength(0);
  await page.locator("#sendButton").click();
  await expect.poll(() => sent.length).toBe(1);
  expect(new URL(sent[0].url()).searchParams.get("tab")).toBe(ownership.tabs[0].id);
  expect(sent[0].postDataJSON().message).toContain("Existing question [assistant-quote-1] Why?");
  expect(sent[0].postDataJSON().message).toContain('"text":"fake answer"');
});

test("Fork from here includes the answer, leaves out later turns and preserves the source draft", async ({ page, ownership }) => {
  await open(page, ownership);
  await page.locator("#promptInput").fill("Keep this draft");
  const response = page.waitForResponse(res => new URL(res.url()).pathname === "/api/fork");
  await page.getByRole("button", { name: "Fork from here" }).click();
  const { data } = await (await response).json();
  expect(data.sourceTab.id).toBe(ownership.tabs[0].id);
  expect(data.tab.id).not.toBe(data.sourceTab.id);
  const entries = (await readFile(data.sessionFile, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  expect(entries.slice(1).map(entry => entry.id)).toEqual(["u0000001", "a0000001"]);
  await expect(page.locator("#promptInput")).toHaveValue("");
  await page.locator('#tabBar [data-tab-id="' + data.sourceTab.id + '"] .terminal-tab-button').click();
  await expect(page.locator("#promptInput")).toHaveValue("Keep this draft");
  await expect(page.locator("#chat")).toContainText("fake follow-up");
});

test("only settled answers have reply actions, including a newly finished stream", async ({ page, ownership }) => {
  await open(page, ownership);
  await page.locator("#promptInput").fill("fixture continuity delayed stream");
  await page.locator("#sendButton").click();
  const live = page.locator("#chat .message.assistant.streaming").last();
  await expect(live).toContainText("continuity");
  await expect(live.locator(".reply-actions")).toHaveCount(0);
  const settled = page.locator("#chat .message.assistant:not(.streaming)").filter({ hasText: "continuity stream complete" });
  await expect(settled.getByRole("button", { name: "Fork from here" })).toBeVisible();
  await settled.getByRole("button", { name: "Reply to this message" }).click();
  await expect(page.locator("#citationEditor .citation-link")).toHaveText("❞ continuity stream complete");
  await expect(page.locator("#chat .message.user .reply-actions")).toHaveCount(0);
});

test("only the final answer is quoted, without private thinking or later output", async ({ page, ownership }) => {
  await page.route("**/api/messages?*", async route => {
    const response = await route.fetch();
    const json = await response.json();
    const assistant = { role: "assistant", content: "unfinished" };
    json.data.messages = [
      { ...assistant, stopReason: "stop", timestamp: 2000, content: [
        { type: "thinking", thinking: "private thinking" },
        { type: "text", text: "fake answer **in Markdown**" },
      ] },
      { ...assistant, stopReason: "toolUse", timestamp: 3000 },
      { ...assistant, stopReason: "aborted", timestamp: 4000 },
      { ...assistant, stopReason: "error", timestamp: 5000 },
    ];
    await route.fulfill({ response, json });
  });
  await open(page, ownership);
  await expect(page.locator("#chat .reply-actions")).toHaveCount(1);
  await page.getByRole("button", { name: "Reply to this message" }).click();
  const draft = await page.locator("#promptInput").inputValue();
  expect(draft).toContain("fake answer **in Markdown**");
  expect(draft).not.toMatch(/private thinking|unfinished/);
});

test("an old session or a user timestamp cannot be used as an assistant fork point", async ({ ownership, request }) => {
  const tab = ownership.tabs[0].id;
  const { sessionId } = await ownership.api("/api/state?tab=" + tab);
  for (const afterAssistant of [{ sessionId: "stale", timestamp: 2000 }, { sessionId, timestamp: 3000 }]) {
    const result = await request.post(ownership.baseURL + "/api/fork?tab=" + tab, { data: { afterAssistant } });
    expect(result.status()).toBe(409);
  }
  expect((await ownership.api("/api/tabs")).tabs).toHaveLength(2);
});

test("feedback can be toggled, cleared or hidden without sending", async ({ page, ownership }) => {
  const requests = [];
  page.on("request", request => {
    if (/^\/api\/(steer|follow-up|action-feedback|prompt)$/.test(new URL(request.url()).pathname)) requests.push(request);
  });
  await open(page, ownership);
  const tray = page.locator("#feedbackTray");
  await react(page);
  await expect(tray).toContainText("fake answer");
  await expect(tray.getByRole("button", { name: "Send & create LEARNING" })).toBeVisible();
  const tooltip = page.locator("#footerFloatingTooltip");
  await tray.getByRole("button", { name: /Remove Explain this from message/ }).hover();
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveText("Remove only this feedback item");
  await tray.getByRole("button", { name: "Clear", exact: true }).hover();
  await expect(tooltip).toHaveText("Remove all unsent feedback from this thread");
  await expect(tooltip).toBeVisible();
  await react(page);
  await expect(tray).toBeHidden();
  await react(page, "Good job");
  await tray.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(tray).toBeHidden();
  expect(requests).toHaveLength(0);
  const trigger = page.locator("#chat .feedback-trigger").first();
  await page.locator("#chat .message.assistant").first().hover();
  await trigger.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Hide Message feedback" }).click();
  await expect(trigger).toBeHidden();
  await page.reload();
  await expect(page.locator("#chat")).toContainText("fake answer");
  await expect(trigger).toBeHidden();
});

test.describe("live feedback", () => {
  test.use({ running: true });
  test("drafts reach only the selected RPC queue, survive errors and leave the composer intact", async ({ page, ownership }) => {
    const commands = async () => (await readFile(ownership.commandLog, "utf8")).trim().split("\n")
      .map(line => JSON.parse(line)).filter(c => ["prompt", "steer", "follow_up"].includes(c.type)
        && !c.message?.startsWith("/webui-helper "));
    await open(page, ownership);
    await page.locator("#promptInput").fill("Unrelated draft");
    await react(page);
    const tray = page.locator("#feedbackTray");
    await expect(tray.getByRole("button", { name: "Follow-up" })).toBeVisible();
    await expect(page.locator("#sendFeedbackButton")).toBeHidden();
    expect(await commands()).toEqual([]);
    await page.route("**/api/follow-up?*", route => route.fulfill({
      status: 503, json: { ok: false, error: "Cannot queue feedback" },
    }), { times: 1 });
    await page.locator("#followFeedbackButton").click();
    await expect(page.locator("#chat")).toContainText("Cannot queue feedback");
    await expect(tray).toContainText("fake answer");
    await page.locator("#followFeedbackButton").click();
    await expect(tray).toBeHidden();
    expect((await commands()).map(c => c.type)).toEqual(["follow_up"]);
    await react(page, "Good job");
    await page.locator("#steerFeedbackButton").click();
    await expect(tray).toBeHidden();
    expect(await commands()).toMatchObject([
      { type: "follow_up", message: expect.stringContaining("fake answer") },
      { type: "steer", message: expect.stringContaining("Good job") },
    ]);
    await expect(page.locator("#promptInput")).toHaveValue("Unrelated draft");
  });
});

test("Cite preserves draft text, optional comment, source, and thread ownership", async ({ page, ownership }) => {
  await open(page, ownership);
  const input = page.locator("#promptInput");
  await input.fill("Explain ");
  await cite(page);
  const comment = page.getByRole("textbox", { name: "Comment on selected text" });
  const save = page.locator("#citationComment").getByRole("button", { name: "Save" });
  await expect(save).toBeDisabled();
  await comment.fill("Why?");
  await save.click();
  const editor = page.locator("#citationEditor");
  await expect(editor).toContainText("Explain");
  await expect(editor).toContainText("Why?");
  await editor.getByRole("button", { name: "Edit citation comment" }).click();
  await comment.fill("Which answer?");
  await comment.press("Enter");
  await page.keyboard.type(" in detail");
  await expect(editor).toContainText("in detail");
  const tab = id => page.locator('#tabBar [data-tab-id="' + id + '"] .terminal-tab-button');
  await tab(ownership.tabs[1].id).click();
  await expect(editor).toBeHidden();
  await expect(input).toHaveValue("");
  await tab(ownership.tabs[0].id).click();
  await expect(editor).toContainText("Which answer?");
  await page.reload();
  await expect(editor).toContainText("Which answer?");
  await editor.locator(".citation-link").hover();
  await expect(page.locator(".citation-preview")).toContainText("fake answer");
  await expect(page.locator(".citation-preview mark")).toHaveText("answer");
  await editor.getByRole("button", { name: /View cited assistant text/ }).click();
  await expect(page.locator("#chat .assistant.citation-source")).toBeVisible();
  const request = page.waitForRequest(req => new URL(req.url()).pathname === "/api/prompt");
  await page.locator("#sendButton").click();
  const sent = await request;
  expect(new URL(sent.url()).searchParams.get("tab")).toBe(ownership.tabs[0].id);
  const { message } = sent.postDataJSON();
  expect(message).toContain("Explain [assistant-quote-1]");
  expect(message).toContain("in detail");
  expect(message).toContain('"text":"answer"');
  expect(message).toContain('"comment":"Which answer?"');
  expect(message).not.toContain("fake answer");
  await expect(editor).toBeHidden();
});

test("a quote spanning paragraphs keeps its source and can be removed without a comment", async ({ page, ownership }) => {
  await open(page, ownership);
  await page.locator("#chat .assistant .markdown-body").first().evaluate(el => {
    const first = el.querySelector("p").firstChild;
    const second = document.createElement("p");
    second.textContent = "Second paragraph";
    el.append(second);
    window.getSelection().setBaseAndExtent(first, 5, second.firstChild, 6);
  });
  await page.getByRole("button", { name: "Cite selection in composer" }).click();
  await page.locator("#citationComment textarea").press("Escape");
  const link = page.locator("#citationEditor .citation-link");
  await link.hover();
  await expect(page.locator(".citation-preview mark")).toHaveText("answer Second");
  await expect(page.locator(".citation-preview")).toContainText("fake answer Second paragraph");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect(page.locator("#citationEditor")).toBeHidden();
  await expect(page.locator("#promptInput")).toHaveValue("");

  await cite(page);
  await page.locator("#citationComment textarea").press("Escape");
  await page.keyboard.press("Home");
  await page.keyboard.press("Delete");
  await expect(page.locator("#citationEditor")).toBeHidden();
  await expect(page.locator("#promptInput")).toHaveValue("");
});

for (const navigation of ["left", "top"]) {
  test(`returning with keyboard Enter to a live tab with a citation draft focuses #citationEditor (${navigation} navigation)`, async ({ page, ownership }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((nav) => {
      localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({
        v: 1,
        desktopLayout: "focused",
        navigation: nav,
      }));
    }, navigation);
    await open(page, ownership);
    await expect(page.locator("#focusedWorkspace")).toHaveAttribute("data-navigation", navigation);

    const input = page.locator("#promptInput");
    const editor = page.locator("#citationEditor");
    const tabButton = (id) => page.locator(`#tabBar [data-tab-id="${id}"] .terminal-tab-button`);

    await input.fill("Check ");
    await cite(page);
    const comment = page.getByRole("textbox", { name: "Comment on selected text" });
    await comment.fill("Clarify this");
    await comment.press("Enter");
    await expect(editor).toBeVisible();
    await expect(editor).toBeFocused();
    await page.keyboard.type("please");
    await expect(editor).toContainText("Check");
    await expect(editor).toContainText("please");
    await expect(editor.locator(".citation-link")).toHaveText("❞ Clarify this");
    await expect(input).toBeHidden();

    // Switch away to Tab 1 via real keyboard navigation and enter a plain-text draft.
    await tabButton(ownership.tabs[0].id).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabButton(ownership.tabs[1].id)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tabButton(ownership.tabs[1].id)).toHaveAttribute("aria-selected", "true");
    await expect(editor).toBeHidden();
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await input.fill("Other tab plain draft");

    // Return to Tab 0 via real keyboard navigation + Enter.
    await tabButton(ownership.tabs[1].id).focus();
    await page.keyboard.press("ArrowLeft");
    await expect(tabButton(ownership.tabs[0].id)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tabButton(ownership.tabs[0].id)).toHaveAttribute("aria-selected", "true");
    await expect(input).toBeHidden();
    await expect(editor).toBeVisible();
    await expect(editor).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("citationEditor");
    await expect(editor).toContainText("Check");
    await expect(editor).toContainText("please");
    await expect(editor.locator(".citation-link")).toHaveText("❞ Clarify this");

    // Typing goes directly into the restored citation editor without losing the chip.
    await page.keyboard.type("Note: ");
    await expect(editor).toContainText("Note:");
    await expect(editor.locator(".citation-link")).toHaveText("❞ Clarify this");

    // Switching back to Tab 1 still focuses the plain-text composer and keeps its draft.
    await tabButton(ownership.tabs[0].id).focus();
    await page.keyboard.press("ArrowRight");
    await expect(tabButton(ownership.tabs[1].id)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(tabButton(ownership.tabs[1].id)).toHaveAttribute("aria-selected", "true");
    await expect(editor).toBeHidden();
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("Other tab plain draft");
  });
}

test("deferred citation composer focus respects later Stop focus and open modal dialogs", async ({ page, ownership }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    localStorage.setItem("pi-webui-shell-preferences-v1", JSON.stringify({
      v: 1,
      desktopLayout: "focused",
      navigation: "left",
    }));
  });
  await open(page, ownership);

  const input = page.locator("#promptInput");
  const editor = page.locator("#citationEditor");
  const tabButton = (id) => page.locator(`#tabBar [data-tab-id="${id}"] .terminal-tab-button`);

  await input.fill("Keep ");
  await cite(page);
  const comment = page.getByRole("textbox", { name: "Comment on selected text" });
  await comment.fill("Protected chip");
  await comment.press("Enter");
  await expect(editor).toBeVisible();
  await expect(editor.locator(".citation-link")).toHaveText("❞ Protected chip");

  // Start a held stream on Tab 0 so the Stop button is active when returning.
  await ownership.api(`/api/prompt?tab=${ownership.tabs[0].id}`, {
    message: "fixture continuity held stream",
    requestId: "citation-focus-stop-protection",
  });
  const abortButton = page.locator(".focused-run-controls #abortButton");
  await expect(abortButton).toBeVisible();
  await expect(abortButton).toBeEnabled();

  // Switch away to Tab 1.
  await tabButton(ownership.tabs[1].id).click();
  await expect(tabButton(ownership.tabs[1].id)).toHaveAttribute("aria-selected", "true");
  await expect(editor).toBeHidden();

  // Move focus to Stop before deferred focus runs when returning to Tab 0.
  await page.evaluate(() => {
    document.addEventListener("click", () => {
      document.querySelector(".focused-run-controls #abortButton")?.focus();
    }, { once: true });
  });
  await tabButton(ownership.tabs[0].id).click();
  await expect(editor).toBeVisible();
  await expect(editor.locator(".citation-link")).toHaveText("❞ Protected chip");
  await expect(abortButton).toBeVisible();
  await expect(abortButton).toBeEnabled();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(abortButton).toBeFocused();

  // Stop the held stream cleanly before checking modal protection.
  await ownership.api(`/api/abort?tab=${ownership.tabs[0].id}`, {});
  await expect.poll(async () => (await ownership.api(`/api/state?tab=${ownership.tabs[0].id}`)).isStreaming).toBe(false);

  // Switch away and back while opening the tools/command palette modal; the dialog must keep focus.
  await tabButton(ownership.tabs[1].id).click();
  await expect(tabButton(ownership.tabs[1].id)).toHaveAttribute("aria-selected", "true");
  await page.evaluate(() => {
    document.addEventListener("click", () => {
      document.querySelector("#commandPaletteButton")?.click();
    }, { once: true });
  });
  await tabButton(ownership.tabs[0].id).click();
  const openDialog = page.locator("dialog[open]");
  await expect(openDialog).toBeVisible();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => document.querySelector("dialog[open]")?.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(openDialog).toHaveCount(0);
});
