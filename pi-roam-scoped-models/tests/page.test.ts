// The picker in a real browser: on a session, in the command menu and in a settings row.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, person } from "@earendil-works/pi-roam/v1/testing";
import { TerminalScope } from "../src/own.ts";
import { scopeTerminal, type World, world } from "./world.ts";

let w: World;
const TRIGGER = "[data-providers-model-trigger]";
const WINDOW = "[data-scoped-models]";
const SEARCH = `${WINDOW} [data-providers-search]`;
const evaluate = <T>(expression: string) => w.page.browser.evaluate<T>(expression);
/** Fails by itself, with what it waited for, before the run's own limit ends everything. */
async function wait(expression: string): Promise<void> {
	const end = Date.now() + 10_000;
	while (!(await evaluate<boolean>(`!!(${expression})`))) {
		if (Date.now() > end) throw new Error(`never: ${expression}`);
		await new Promise((done) => setTimeout(done, 25));
	}
}
const shows = (...models: string[]) =>
	wait(
		`JSON.stringify([...document.querySelectorAll("${WINDOW} [data-providers-model]")].map((row) => row.dataset.providersModel)) === ${JSON.stringify(JSON.stringify(models))}`,
	);
const triggerSays = (text: string) =>
	wait(`document.querySelector("${TRIGGER}")?.innerText.replace(/\\s+/g, " ").includes(${JSON.stringify(text)})`);
/** A reload before a change is saved would lose it. */
async function saved(...models: string[]): Promise<void> {
	const end = Date.now() + 10_000;
	while (JSON.stringify(await w.stored()) !== JSON.stringify(models)) {
		if (Date.now() > end) assert.deepEqual(await w.stored(), models);
		await new Promise((done) => setTimeout(done, 25));
	}
}
const focused = (selector: string) => wait(`document.activeElement?.matches(${JSON.stringify(selector)})`);

const CODES: Readonly<Record<string, number>> = {
	Enter: 13,
	Escape: 27,
	ArrowLeft: 37,
	ArrowUp: 38,
	ArrowRight: 39,
	ArrowDown: 40,
};
const ALT = 1;
const CTRL = 2;
const SHIFT = 8;
async function press(key: string, modifiers = 0): Promise<void> {
	const digit = /^\d$/.test(key);
	const event = {
		key,
		code: digit ? `Digit${key}` : key.length === 1 ? `Key${key.toUpperCase()}` : key,
		windowsVirtualKeyCode: CODES[key] ?? key.toUpperCase().charCodeAt(0),
		modifiers,
	};
	const text = key === "Enter" ? { text: "\r" } : {};
	await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event, ...text });
	await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
}
const write = (text: string) => w.page.browser.call("Input.insertText", { text });

async function openSession(): Promise<void> {
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await wait(`document.querySelector("${TRIGGER}") && document.querySelector("[data-composer-field]")`);
}
async function openWindow(): Promise<void> {
	await w.page.browser.click(TRIGGER);
	await focused(SEARCH);
}

before(async () => {
	if (BROWSER_SKIP !== false) return;
	w = await world({ viewport: DESKTOP });
	await openSession();
});
after(async () => {
	if (w === undefined) return;
	await w.page.close(ctx);
});

it("offers an owner the models enabled in Pi while there are no favorites", { skip: BROWSER_SKIP }, async () => {
	scopeTerminal("anthropic/claude-test-opus:high", "lmstudio/qwen4-35b-a3b", "openai/gpt-test-sol", "gone/model");
	await openWindow();
	// Without favorites the window shows the chosen model's provider.
	await wait(`document.querySelector('${WINDOW} [data-scoped-models-tab="OpenAI"][aria-pressed="true"]')`);
	await wait(
		`document.querySelector('${WINDOW} [data-scoped-models-chosen="true"]')?.dataset.providersModel === "gpt-test-sol"`,
	);
	await w.page.browser.click('[data-scoped-models-tab="favorites"]');
	await wait(`document.querySelector("[data-scoped-models-import]")?.innerText.includes("3 models")`);
	await w.page.browser.click("[data-scoped-models-import]");
	await shows("claude-test-opus", "qwen4-35b-a3b", "gpt-test-sol");
	await focused(SEARCH);
	assert.deepEqual(await w.stored(), ["claude-test-opus", "qwen4-35b-a3b", "gpt-test-sol"]);
	await press("Escape");
	await wait(`!document.querySelector("${WINDOW}")`);
});

it("keeps the terminal's scope from everyone but an owner", { skip: BROWSER_SKIP }, async () => {
	const other = await person(w.page.server, { name: "Grace" }, ctx);
	const client = await w.page.server.client(other, ctx);
	try {
		await assert.rejects(client.root(async (own) => (await own.get(TerminalScope, {})).read({}, own), ctx));
	} finally {
		await client.close(ctx);
	}
});

it(
	"chooses a favorite by its key, then its level, and gives the focus back to the message",
	{ skip: BROWSER_SKIP },
	async () => {
		await openWindow();
		await shows("claude-test-opus", "qwen4-35b-a3b", "gpt-test-sol");
		await press("1", CTRL);
		await triggerSays("Claude Opus 7 High");
		await focused('[data-scoped-models-level="high"][aria-checked="true"]');
		// The arrows only move; Enter chooses.
		await press("ArrowDown");
		await focused('[data-scoped-models-level="xhigh"]');
		await triggerSays("Claude Opus 7 High");
		await press("Enter");
		await triggerSays("Claude Opus 7 Extra High");
		await press("ArrowLeft");
		await focused(SEARCH);
		await press("Escape");
		await wait(`!document.querySelector("${WINDOW}")`);
		await wait(`document.activeElement?.closest("[data-composer]")`);
		await openSession();
		await triggerSays("Claude Opus 7 Extra High");
	},
);

it("moves a favorite and removes one with the keys, and adds one with its star", { skip: BROWSER_SKIP }, async () => {
	await openWindow();
	await shows("claude-test-opus", "qwen4-35b-a3b", "gpt-test-sol");
	await wait(`document.querySelector("${WINDOW} [data-highlighted]")?.dataset.providersModel === "claude-test-opus"`);
	await press("ArrowDown", ALT);
	await press("ArrowDown", ALT);
	await shows("qwen4-35b-a3b", "gpt-test-sol", "claude-test-opus");
	await press("ArrowUp", ALT);
	await shows("qwen4-35b-a3b", "claude-test-opus", "gpt-test-sol");
	await press("d", CTRL);
	await shows("qwen4-35b-a3b", "gpt-test-sol");
	await w.page.browser.click('[data-scoped-models-tab="Anthropic"]');
	const star = '[data-providers-model="claude-test-sonnet"] [data-scoped-models-star]';
	await evaluate(`document.querySelector('${star}').scrollIntoView({ block: "center" })`);
	await w.page.browser.click(star);
	await wait(`document.querySelector('${star}')?.getAttribute("aria-pressed") === "true"`);
	// A star isn't a choice.
	await triggerSays("Claude Opus 7 Extra High");
	await focused(SEARCH);
	await saved("qwen4-35b-a3b", "gpt-test-sol", "claude-test-sonnet");
	await openSession();
	await openWindow();
	await shows("qwen4-35b-a3b", "gpt-test-sol", "claude-test-sonnet");
	await press("Escape");
});

it("searches every provider, and Enter takes the best match", { skip: BROWSER_SKIP }, async () => {
	await openWindow();
	await write("gemma");
	await wait(`document.querySelector("${WINDOW} [data-providers-model]")?.innerText.includes("lmstudio")`);
	await write("zzz");
	await wait(`document.querySelector("${WINDOW} [data-scoped-models-empty]")`);
	await evaluate(`document.querySelector("${SEARCH}").select()`);
	await write("lmstudio gemma5");
	await shows("gemma-5-9b");
	await press("Enter");
	await triggerSays("Gemma 5 9B");
	// The search stays as typed, and a model without levels says so.
	assert.equal(await evaluate(`document.querySelector("${SEARCH}").value`), "lmstudio gemma5");
	await wait(
		`document.querySelector("${WINDOW} [data-scoped-models-levels]")?.innerText.includes("no thinking levels")`,
	);
	await w.page.browser.click('[data-scoped-models-tab="favorites"]');
	await shows("qwen4-35b-a3b", "gpt-test-sol", "claude-test-sonnet");
	assert.equal(await evaluate(`document.querySelector("${SEARCH}").value`), "");
	// From the empty search to the side and back.
	await focused(SEARCH);
	await press("ArrowLeft");
	await focused('[data-scoped-models-tab="favorites"]');
	await press("ArrowDown");
	await press("Enter");
	await wait(`document.querySelector("${WINDOW} [aria-pressed='true']:not([data-scoped-models-tab='favorites'])")`);
	await focused(SEARCH);
	await press("ArrowLeft");
	await press("ArrowRight");
	await focused(SEARCH);
	await press("Escape");
});

it("lists the favorites first under Change model in the command menu", { skip: BROWSER_SKIP }, async () => {
	await openSession();
	await press("k", CTRL);
	await wait(`document.activeElement?.matches("[role=dialog] input, [role=combobox]")`);
	await write("Change model");
	await wait(`document.querySelector("[role=dialog] [role=option]")?.innerText.includes("Change model")`);
	await press("Enter");
	await wait(`document.querySelector("[role=dialog]")?.innerText.includes("Favorites")`);
	const text = await evaluate<string>(`document.querySelector("[role=dialog]").innerText`);
	assert.match(text, /Favorites\s+Qwen4 35B\s+lmstudio\s+GPT-7 Sol\s+OpenAI\s+Claude Sonnet 7\s+Anthropic/);
	await write("sonnet");
	await wait(`document.querySelector("[role=dialog] [role=option]")?.innerText.includes("Claude Sonnet 7")`);
	await press("Enter");
	await triggerSays("Claude Sonnet 7");
});

it("chooses a model by a key of two steps", { skip: BROWSER_SKIP }, async () => {
	await w.addKeys({ "firstpick.scoped-models.pick-2": ["mod+shift+8 z"] });
	await openSession();
	await openWindow();
	await wait(`document.querySelectorAll("${WINDOW} [data-providers-model]")[1]?.innerText.includes("Ctrl+Shift+8 Z")`);
	await press("8", CTRL | SHIFT);
	await wait(`document.querySelector("[data-key-pending]")`);
	await press("z");
	await triggerSays("GPT-7 Sol");
	assert.equal(await evaluate(`document.querySelector("${SEARCH}").value`), "");
	await w.addKeys({});
	// The command menu doesn't list the picker's keys: they only work in it.
	await press("k", CTRL);
	await wait(`document.activeElement?.matches("input:not([data-providers-search])")`);
	await write("model");
	const listed = `[...document.querySelectorAll("[role=option]")].map((each) => each.innerText).join()`;
	await wait(`${listed}.includes("Set default model")`);
	assert.ok(!(await evaluate<string>(listed)).includes("Model picker:"));
});

it("says that the favorites are full, and adds one again once there is room", { skip: BROWSER_SKIP }, async () => {
	const before = [w.model("lmstudio", "Qwen4 35B"), w.model("OpenAI", "GPT-7 Sol")];
	const { provider } = w.model("OpenRouter", "MoonshotAI: Kimi");
	const others = Array.from({ length: 198 }, (_, at) => ({ provider, model: `other-${at}` }) as (typeof before)[0]);
	await w.store([...before, ...others]);
	await openSession();
	await openWindow();
	await shows("qwen4-35b-a3b", "gpt-test-sol");
	await write("claude-test-opus");
	await shows("claude-test-opus");
	const star = '[data-providers-model="claude-test-opus"] [data-scoped-models-star]';
	await w.page.browser.click(star);
	await wait(`document.querySelector("${WINDOW} [role=alert]")?.innerText.includes("Remove one first")`);
	assert.equal(await evaluate(`document.querySelector('${star}').getAttribute("aria-pressed")`), "false");
	await evaluate(`document.querySelector("${SEARCH}").select()`);
	await write("lmstudio qwen4");
	await shows("qwen4-35b-a3b");
	await press("d", CTRL);
	await wait(`!document.querySelector("${WINDOW} [role=alert]")`);
	await evaluate(`document.querySelector("${SEARCH}").select()`);
	await write("claude-test-opus");
	await shows("claude-test-opus");
	await press("d", CTRL);
	await wait(`document.querySelector('${star}')?.getAttribute("aria-pressed") === "true"`);
	await w.page.browser.click('[data-scoped-models-tab="favorites"]');
	await shows("gpt-test-sol", "claude-test-opus");
	await saved("gpt-test-sol", ...others.map(({ model }) => model), "claude-test-opus");
	await press("Escape");
	await w.store([w.model("lmstudio", "Qwen4 35B"), w.model("OpenAI", "GPT-7 Sol")]);
});

it("says how many favorites are too many for an import, hidden ones too", { skip: BROWSER_SKIP }, async () => {
	const { provider } = w.model("OpenRouter", "MoonshotAI: Kimi");
	const hidden = Array.from({ length: 199 }, (_, at) => ({ provider, model: `other-${at}` }) as never);
	scopeTerminal("anthropic/claude-test-opus", "lmstudio/qwen4-35b-a3b", "openai/gpt-test-sol");
	await w.store(hidden);
	await openSession();
	await openWindow();
	await w.page.browser.click('[data-scoped-models-tab="favorites"]');
	await wait(`document.querySelector("[data-scoped-models-import]")`);
	await w.page.browser.click("[data-scoped-models-import]");
	const alert = `document.querySelector("${WINDOW} [role=alert]")?.innerText`;
	await wait(`${alert}?.includes("Remove 2 first") && ${alert}.includes("not offered here count too")`);
	// Room made in another browser.
	await w.store(hidden.slice(2));
	await wait(`!document.querySelector("${WINDOW} [role=alert]")`);
	await w.page.browser.click("[data-scoped-models-import]");
	await shows("claude-test-opus", "qwen4-35b-a3b", "gpt-test-sol");
	await press("Escape");
});

it("says that a favorite is added once it is saved, and takes it back if not", { skip: BROWSER_SKIP }, async () => {
	await w.store([w.model("lmstudio", "Qwen4 35B"), w.model("OpenAI", "GPT-7 Sol")]);
	await openSession();
	await openWindow();
	await write("claude-test-opus");
	await shows("claude-test-opus");
	const star = '[data-providers-model="claude-test-opus"] [data-scoped-models-star]';
	const pressed = (on: boolean) => wait(`document.querySelector('${star}')?.getAttribute("aria-pressed") === "${on}"`);
	// The region is there from the first thing said on.
	const said = `document.querySelector("[data-elanor-announcer]")`;
	await evaluate(`{
		const send = WebSocket.prototype.send;
		WebSocket.prototype.send = function (data) {
			if (window.refuse) data = data.replace('"claude-test-opus"', '""');
			if (window.held) window.held.push(() => send.call(this, data));
			else send.call(this, data);
		};
		window.refuse = true;
	}`);
	await w.page.browser.click(star);
	await wait(`document.querySelector("${WINDOW} [role=alert]")`);
	await pressed(false);
	assert.equal(await evaluate(`!!${said}`), false);
	await evaluate(`{ window.refuse = false; window.held = []; }`);
	await w.page.browser.click(star);
	await pressed(true);
	assert.equal(await evaluate(`!!${said}`), false);
	await evaluate(`{ const { held } = window; window.held = undefined; for (const send of held) send(); }`);
	await wait(`${said}?.textContent.includes("Claude Opus 7 added to favorites")`);
	await pressed(true);
	assert.deepEqual(await w.stored(), ["qwen4-35b-a3b", "gpt-test-sol", "claude-test-opus"]);
	await openSession();
	await w.store([w.model("lmstudio", "Qwen4 35B"), w.model("OpenAI", "GPT-7 Sol")]);
});

it("leaves the arrows to a key of two steps beside the search too", { skip: BROWSER_SKIP }, async () => {
	await w.addKeys({ "firstpick.scoped-models.pick-1": ["mod+shift+8 down"] });
	await openSession();
	for (const [side, first] of [
		["ArrowLeft", '[data-scoped-models-tab="favorites"]'],
		["ArrowRight", "[data-scoped-models-level]"],
	] as const) {
		await openWindow();
		await shows("qwen4-35b-a3b", "gpt-test-sol");
		await press("2", CTRL);
		await triggerSays("GPT-7 Sol");
		await w.page.browser.click(SEARCH);
		await focused(SEARCH);
		await press(side);
		await focused(first);
		await press("8", CTRL | SHIFT);
		await wait(`document.querySelector("[data-key-pending]")`);
		await press("ArrowDown");
		await triggerSays("Qwen4 35B");
		await press("Escape");
		await wait(`!document.querySelector("${WINDOW}")`);
	}
	await w.addKeys({});
});

it("offers no level for a model that is gone, and lets another be chosen", { skip: BROWSER_SKIP }, async () => {
	await openSession();
	await openWindow();
	await shows("qwen4-35b-a3b", "gpt-test-sol");
	await press("2", CTRL);
	await triggerSays("GPT-7 Sol");
	await wait(`document.querySelector("${WINDOW} [data-scoped-models-level]")`);
	await w.withdraw("gpt-test-sol");
	await shows("qwen4-35b-a3b");
	await wait(
		`document.querySelector("${WINDOW} [data-scoped-models-levels]").innerText.includes("This model isn't offered here.")`,
	);
	assert.equal(await evaluate(`document.querySelectorAll("${WINDOW} [data-scoped-models-level]").length`), 0);
	await press("1", CTRL);
	await triggerSays("Qwen4 35B");
	await focused("[data-scoped-models-level][aria-checked='true']");
	await w.withdraw();
	await shows("qwen4-35b-a3b", "gpt-test-sol");
	await press("Escape");
});

it("sets the default model in a settings row, and takes it back", { skip: BROWSER_SKIP }, async () => {
	const ROW = `${TRIGGER}[data-variant="rows"]`;
	await w.page.open("/?app=pi.coding.app");
	await wait(`document.querySelector('[aria-label="Settings"]')`);
	await w.page.browser.click('[aria-label="Settings"]');
	const defaults = `[...document.querySelectorAll("button, a")].findLast((each) => each.innerText.trim().startsWith("Session defaults"))`;
	await wait(defaults);
	await evaluate(`void ${defaults}.click()`);
	await wait(`document.querySelector('${ROW}')?.innerText.includes("Choose a model")`);
	await w.page.browser.click(ROW);
	await focused(SEARCH);
	await press("2", CTRL);
	await wait(`/GPT-7 Sol\\s+Medium/.test(document.querySelector('${ROW}')?.innerText)`);
	await w.page.browser.click("[data-providers-no-model]");
	await wait(`!document.querySelector("${WINDOW}")`);
	await wait(`document.querySelector('${ROW}')?.innerText.includes("Choose a model")`);
});

it("leaves no error behind", { skip: BROWSER_SKIP }, () => {
	assert.deepEqual(w.page.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
});

it("doesn't raise a phone's keyboard, and sets the levels below the models", { skip: BROWSER_SKIP }, async () => {
	const phone = await world({ viewport: PHONE });
	try {
		await phone.store([phone.model("Anthropic", "Claude Opus 7")]);
		const { browser } = phone.page;
		await phone.page.open(`/at/w/${phone.session}?from=pi.coding.app`);
		await browser.wait(`!!document.querySelector("${TRIGGER}")`);
		await browser.click(TRIGGER);
		await browser.wait(`!!document.querySelector("${WINDOW} [data-providers-model]")`);
		await browser.wait(`document.activeElement?.matches("${WINDOW}")`);
		await browser.click("[data-providers-model]");
		await browser.wait(`document.querySelector("${TRIGGER}").innerText.includes("Claude Opus 7")`);
		const fits = `(() => {
			const box = (part) => document.querySelector(part).getBoundingClientRect();
			const [window, models, levels] = ["${WINDOW}", "${WINDOW} [role=listbox]", "${WINDOW} [data-scoped-models-levels]"].map(box);
			return window.left >= 0 && window.right <= innerWidth && window.top >= 0 && window.bottom <= innerHeight && levels.top >= models.bottom;
		})()`;
		assert.ok(await browser.evaluate(fits));
		// The last level starts below the pane's edge; Right from the search brings it into view.
		const last = '[data-scoped-models-level="max"]';
		await browser.evaluate(`document.querySelector('${last}').click()`);
		await browser.wait(`document.querySelector('${last}').getAttribute("aria-checked") === "true"`);
		await phone.page.open(`/at/w/${phone.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("${TRIGGER}")?.innerText.includes("Max")`);
		await browser.click(TRIGGER);
		await browser.wait(`!!document.querySelector("${SEARCH}")`);
		await browser.click(SEARCH);
		const right = { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: CODES.ArrowRight };
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...right });
		await browser.wait(`document.activeElement?.matches('${last}')`);
		const seen = `(() => {
			const level = document.activeElement.getBoundingClientRect();
			const pane = document.querySelector("${WINDOW} [role=radiogroup]").getBoundingClientRect();
			return level.top >= pane.top && level.bottom <= pane.bottom;
		})()`;
		assert.ok(await browser.evaluate(seen), "the focused level is out of sight");
		assert.deepEqual(browser.errors, []);
	} finally {
		await phone.page.close(ctx);
	}
});
