// The panel in a real Pi and Chromium. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { NEXT, option, PANEL, PROMPT, pause, press, QUESTIONS, type World, world, write } from "./world.ts";

const OTHER = `${PANEL} [data-questionnaire-other]`;
const DISMISS = `${PANEL} [data-questionnaire-dismiss]`;

let open: World | undefined;

afterEach(async () => {
	await open?.page.close(ctx);
	open = undefined;
});

/** A session whose agent has asked, its page open and the panel there. */
async function asked(options: Partial<Parameters<typeof world>[0]> = {}): Promise<World> {
	open = await world({ viewport: DESKTOP, ...options });
	await show(open);
	return open;
}

async function show({ page, browser, session }: World) {
	await page.open(`/at/w/${session}?from=pi.coding.app`);
	await browser.wait(there(PANEL));
}

const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const text = (browser: Browser, selector: string) =>
	browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).innerText`);
const progress = (browser: Browser, at: string) =>
	browser.wait(`document.querySelector("${PANEL} header").innerText.includes(${JSON.stringify(at)})`);
const checked = (browser: Browser) =>
	browser.evaluate<string[]>(`[...document.querySelectorAll("${PANEL} [data-control][data-checked]")].map((each) => each.dataset.control)`);
const focused = (browser: Browser, selector: string) =>
	browser.wait(`document.activeElement?.closest(${JSON.stringify(selector)}) != null`);

/** Whether nothing was sent, nor is on its way. */
const unsent = `document.querySelector("${NEXT}")?.ariaDisabled === null`;

/** Counts the clicks and the Enter presses the page gets, a held key's repeats too, as `presses`. */
const countPresses = (browser: Browser) =>
	browser.evaluate(`(() => {
		window.presses = { clicks: 0, enters: 0 };
		addEventListener("click", ({ detail }) => { if (detail > 0) presses.clicks++; });
		addEventListener("keydown", ({ key }) => { if (key === "Enter") presses.enters++; });
	})()`);

const ENTER = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 };
const enterDown = (browser: Browser, autoRepeat: boolean) =>
	browser.call("Input.dispatchKeyEvent", { type: "keyDown", autoRepeat, ...ENTER, text: "\r" });

/** Two clicks in one place, as close together as a person's double-click. */
async function doubleClick(browser: Browser, selector: string, counts = [1, 2]) {
	const { x, y, width, height } = await browser.box(selector);
	for (const clickCount of counts)
		for (const type of ["mousePressed", "mouseReleased"])
			await browser.call("Input.dispatchMouseEvent", {
				type,
				x: x + width / 2,
				y: y + height / 2,
				button: "left",
				clickCount,
			});
}
/** One click the browser still counts as the second in its place. */
const secondClick = (browser: Browser, selector: string) => doubleClick(browser, selector, [2]);

/** Opens the questions in the Inbox's sheet, on a page of size `viewport` from there on. */
async function openInInbox(browser: Browser, viewport = DESKTOP) {
	// By the page's own link: a load would clear the draft.
	await browser.evaluate(`[...document.querySelectorAll("a, button")].find((each) => /inbox/i.test(each.getAttribute("aria-label") ?? each.innerText)).click()`);
	await browser.wait(`document.querySelector("${PROMPT}") === null`);
	await browser.size(viewport);
	await pause(1_000);
	if (!(await browser.evaluate(there("[data-questionnaire=sheet]"))))
		await browser.evaluate(`[...document.querySelectorAll("main a, main button")].find((each) => /Which database/.test(each.innerText)).click()`);
	await browser.wait(there("[data-questionnaire=sheet] [data-questionnaire-next]"));
}

async function answers({ browser, result }: World) {
	await browser.wait(`!${there(PANEL)}`);
	for (let tries = 0; tries < 100; tries++) {
		const got = await result();
		if (got !== undefined) return JSON.parse(got);
		await pause(50);
	}
	throw new Error("no tool result");
}

describe("the panel", { skip: process.env.PI_ROAM_BROWSER_TESTS !== "1" }, () => {
	it("asks one question at a time above the field, with the pointer, and sends all answers at the end", async () => {
		const w = await asked();
		const { browser } = w;
		const [panel, field] = [await browser.box(PANEL), await browser.box("[data-composer-field]")];
		assert.ok(panel.y + panel.height <= field.y, "above the field");
		assert.ok(Math.abs(panel.x - field.x) <= 1 && Math.abs(panel.width - field.width) <= 1, "as wide as it");
		assert.match(await text(browser, "[data-transcript-column], main"), /Answer above the message field/);
		await browser.click(option("pg"));
		await browser.click(NEXT);
		await progress(browser, "2/3");
		await browser.click(option("unit"));
		await browser.click(option("types"));
		await browser.click(NEXT);
		await progress(browser, "3/3");
		assert.equal(await text(browser, NEXT), "Send answers");
		await browser.click(OTHER);
		await write(browser, "tiny-store");
		await browser.click(NEXT);
		assert.deepEqual(await answers(w), {
			status: "answered",
			answers: [
				{ question: "db", selected: [{ id: "pg", label: "PostgreSQL" }] },
				{ question: "checks", selected: [{ id: "types", label: "Type check" }, { id: "unit", label: "Unit tests" }] },
				{ question: "name", selected: [], other: "tiny-store" },
			],
		});
		await browser.wait(there("[data-questionnaire-answers]"));
		assert.match(await text(browser, "[data-questionnaire-answers]"), /PostgreSQL[^]*Type check, Unit tests[^]*tiny-store/);
	});

	it("is worked by Alt and a digit from the message field, then Enter; Escape in it doesn't stop the agent", async () => {
		const w = await asked();
		const { browser } = w;
		await browser.click(PROMPT);
		await write(browser, "a draft");
		await press(browser, "2", true);
		assert.deepEqual(await checked(browser), ["pg"]);
		await focused(browser, option("pg"));
		await press(browser, "Enter");
		await progress(browser, "2/3");
		await focused(browser, option("types"));
		await press(browser, "Escape");
		await pause(500);
		assert.ok(await browser.evaluate(there(PANEL)), "still asked");
		await press(browser, "1", true);
		await press(browser, "3", true);
		await press(browser, "1", true);
		assert.deepEqual(await checked(browser), ["e2e"], "a second press takes a choice back");
		await press(browser, "9", true);
		await press(browser, "Enter");
		await progress(browser, "3/3");
		await press(browser, "1", true);
		await press(browser, "Enter");
		assert.equal((await answers(w)).answers[2].selected[0].id, "store");
		assert.equal(await text(browser, PROMPT), "a draft", "the draft is untouched");
	});

	it("goes on one question for a double-click or a held Enter, and sends nothing with it", async () => {
		const optional = ["first", "second", "third"].map((id) => ({
			...QUESTIONS[1]!,
			id,
			label: id,
			minSelections: 0,
		}));
		const w = await asked({ questions: optional });
		const { browser } = w;
		await countPresses(browser);
		await doubleClick(browser, NEXT);
		await browser.wait("presses.clicks === 2");
		assert.match(await text(browser, `${PANEL} header`), /2\/3/, "the second click turns no page");
		await focused(browser, option("types"));
		await enterDown(browser, false);
		await progress(browser, "3/3");
		await focused(browser, option("types"));
		await enterDown(browser, true);
		await browser.wait("presses.enters === 2");
		assert.ok(await browser.evaluate(unsent), "the held key sends nothing");
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...ENTER });
		assert.equal(await w.result(), undefined);
		await press(browser, "Enter");
		assert.equal((await answers(w)).status, "answered", "a press of its own does");
	});

	it("goes on one question for a double-tap whose taps the page gets as two clicks", async () => {
		const w = await asked({ questions: [QUESTIONS[2]!, { ...QUESTIONS[1]!, minSelections: 0 }] });
		const { browser } = w;
		await browser.click(option("data"));
		await browser.evaluate(`(async () => {
			const next = document.querySelector("${NEXT}");
			const tap = () => {
				next.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
				next.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
			};
			tap();
			await new Promise(requestAnimationFrame);
			tap();
		})()`);
		assert.match(await text(browser, `${PANEL} header`), /2\/2/);
		assert.ok(await browser.evaluate(unsent), "sends nothing");
		await browser.click(option("unit"));
		await browser.click(NEXT);
		assert.equal((await answers(w)).answers[1].selected[0].id, "unit", "sent at once after a pick");
	});

	it("sends at once for a click of its own right after Enter", async () => {
		const optional = ["first", "second", "third"].map((id) => ({ ...QUESTIONS[1]!, id, minSelections: 0 }));
		const w = await asked({ questions: optional });
		const { browser } = w;
		await browser.click(NEXT);
		await progress(browser, "2/3");
		await focused(browser, option("types"));
		await press(browser, "Enter");
		await progress(browser, "3/3");
		await secondClick(browser, NEXT);
		assert.deepEqual((await answers(w)).answers.map(({ selected }: { selected: unknown[] }) => selected.length), [0, 0, 0]);
	});

	it("takes one's own words for an option in a single question, and says what is missing or too much", async () => {
		const w = await asked();
		const { browser } = w;
		await browser.click(NEXT);
		await browser.wait(there(`${PANEL} [role=alert]`));
		await progress(browser, "1/3");
		await browser.click(option("sqlite"));
		assert.equal(await browser.evaluate(there(`${PANEL} [role=alert]`)), false);
		await browser.click(OTHER);
		await write(browser, "MariaDB");
		assert.deepEqual(await checked(browser), []);
		await press(browser, "Enter");
		await progress(browser, "2/3");
		for (const id of ["types", "unit", "e2e"]) await browser.click(option(id));
		assert.match(await text(browser, `${PANEL} [role=alert]`), /at most 2/);
		await browser.click(NEXT);
		await progress(browser, "2/3");
		await browser.click(`${PANEL} [data-questionnaire-back]`);
		await progress(browser, "1/3");
		assert.equal(await browser.evaluate(`document.querySelector("${OTHER}").value`), "MariaDB");
	});

	it("can be hidden, and dismissed: the agent is told", async () => {
		const w = await asked();
		const { browser } = w;
		await browser.click(option("pg"));
		const tall = (await browser.box(PANEL)).height;
		await browser.click(`${PANEL} [data-questionnaire-hide]`);
		await browser.wait(`document.querySelector("${PANEL}").offsetHeight < ${tall / 2}`);
		await press(browser, "1", true);
		await browser.click(`${PANEL} [data-questionnaire-hide]`);
		await browser.wait(there(option("pg")));
		assert.deepEqual(await checked(browser), ["pg"], "hidden, it takes no keys, and keeps what was picked");
		await browser.click(DISMISS);
		assert.equal((await answers(w)).status, "declined");
	});

	it("takes no keys while the focus is in a menu over the conversation", async () => {
		const w = await asked();
		const { browser } = w;
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: 2 });
		await focused(browser, "[role=dialog]");
		await press(browser, "2", true);
		await pause(300);
		assert.deepEqual(await checked(browser), []);
		await press(browser, "Escape");
		await browser.wait(`!${there("[role=dialog]")}`);
		await browser.click(PROMPT);
		await press(browser, "2", true);
		assert.deepEqual(await checked(browser), ["pg"]);
	});

	it("shows the keys that are set, and none where a person took one away", async () => {
		const w = await asked({
			keys: {
				"firstpick.questionnaire.pick-option-2": { remove: ["alt+2"] },
				"firstpick.questionnaire.pick-option-3": { add: ["alt+x"], remove: ["alt+3"] },
			},
		});
		const { browser } = w;
		await browser.wait(`document.querySelector(${JSON.stringify(option("duckdb"))}).innerText.includes("Alt+X")`);
		assert.match(await text(browser, option("sqlite")), /Alt\+1/);
		assert.doesNotMatch(await text(browser, option("pg")), /Alt/);
		await browser.click(PROMPT);
		await press(browser, "2", true);
		assert.deepEqual(await checked(browser), []);
	});

	it("is whole in the Inbox while it is hidden above the field, with what was picked there", async () => {
		const w = await asked();
		const { browser } = w;
		await browser.click(option("pg"));
		await browser.click(`${PANEL} [data-questionnaire-hide]`);
		await browser.wait(`!${there(option("pg"))}`);
		await openInInbox(browser);
		assert.deepEqual(
			await browser.evaluate(`[...document.querySelectorAll("[data-questionnaire=sheet] [data-control][data-checked]")].map((each) => each.dataset.control)`),
			["pg"],
		);
	});

	it("shows a question whose id every object has", async () => {
		const w = await asked({ questions: [{ ...QUESTIONS[2]!, id: "constructor" }] });
		await w.browser.click(option("data"));
		await w.browser.click(NEXT);
		assert.equal((await answers(w)).answers[0].selected[0].id, "data");
	});

	it("is there again after a reload", async () => {
		const w = await asked({ questions: QUESTIONS.slice(2) });
		await show(w);
		await w.browser.click(option("data"));
		assert.equal(await text(w.browser, NEXT), "Send answers");
		await w.browser.click(NEXT);
		assert.equal((await answers(w)).answers[0].selected[0].id, "data");
	});

	it("takes 4,000 emoji as one's own answer, as many characters as it says", async () => {
		const w = await asked({ questions: QUESTIONS.slice(2) });
		const { browser } = w;
		await browser.click(OTHER);
		await write(browser, "🧪".repeat(4_001));
		await browser.wait(there(`${PANEL} [role=alert]`));
		await press(browser, "Backspace");
		await browser.wait(`document.querySelector("${OTHER}").value === "🧪".repeat(4_000)`);
		assert.equal(await browser.evaluate(there(`${PANEL} [role=alert]`)), false);
		await press(browser, "Enter");
		assert.equal((await answers(w)).answers[0].other, "🧪".repeat(4_000));
	});

	it("leaves no gap under the composer, and scrolls a long list in itself", async () => {
		const options = Array.from({ length: 30 }, (_, index) => ({ id: `o${index}`, label: `Option ${index + 1}` }));
		const w = await asked({ questions: [{ id: "many", prompt: "Which one?", type: "single", options }] });
		const { browser } = w;
		assert.equal(await browser.evaluate(`document.querySelector("[data-composer-below]").offsetHeight`), 0);
		const { height } = await browser.box(PANEL);
		assert.ok(height < DESKTOP.height * 0.65, `${height}`);
		const next = await browser.box(NEXT);
		assert.ok(next.y + next.height < DESKTOP.height);
	});

	it("opens a question longer than a phone at its start, the focus there too", async () => {
		const prompt = `${"A criterion to read before the decision. ".repeat(40)}\n\nWhich one?`;
		const w = await asked({ viewport: PHONE, questions: [QUESTIONS[0]!, { ...QUESTIONS[2]!, prompt }] });
		const { browser } = w;
		await browser.click(option("pg"));
		await browser.click(NEXT);
		await progress(browser, "2/2");
		const focus = "document.activeElement?.dataset.control ?? document.activeElement?.tagName";
		assert.equal(await browser.evaluate(focus), "P", "the first option is out of view");
		const isShown = async (selector: string) => {
			const { y, height } = await browser.box(selector);
			const shown = `document.elementFromPoint(${PHONE.width / 2}, ${y + height / 2})`;
			return y > 0 && (await browser.evaluate(`${shown}?.closest(${JSON.stringify(selector)}) != null`));
		};
		assert.ok(await isShown(`${PANEL} header`), "its start shows");
		await press(browser, "Tab");
		await focused(browser, option("store"));
		assert.ok(await isShown(option("store")), "Tab leads to the first option");
	});

	it("keeps the focus on a long question in the Inbox's sheet too", async () => {
		const prompt = `${"A criterion to read before the decision.\n\n".repeat(20)}Which one?`;
		const w = await asked({ questions: [QUESTIONS[0]!, { ...QUESTIONS[2]!, prompt }] });
		const { browser } = w;
		await openInInbox(browser, PHONE);
		const sheet = "[data-questionnaire=sheet]";
		await browser.evaluate(`document.querySelector("${sheet} [data-questionnaire-other]").focus()`);
		await write(browser, "MariaDB");
		// The sheet takes a focus it finds lost, and again a frame later, which the question may or may not survive.
		await browser.evaluate(`(() => {
			window.taken = 0;
			addEventListener("focusin", ({ target }) => { if (!target.closest("${sheet}")) taken++; });
		})()`);
		await press(browser, "Enter");
		await browser.wait(`document.querySelector("${sheet} header").innerText.includes("2/2")`);
		await focused(browser, `${sheet} [data-questionnaire-prompt]`);
		assert.equal(await browser.evaluate("taken"), 0, "the sheet never has the focus itself");
		await press(browser, "Tab");
		await focused(browser, `${sheet} ${option("store")}`);
	});

	for (const where of ["docked", "sheet"])
		it(`moves by the arrows from the option that has the focus, after Next and Back (${where})`, async () => {
			const again = { ...QUESTIONS[0]!, id: "again", label: "Again" };
			const w = await asked({ questions: [QUESTIONS[0]!, again, QUESTIONS[2]!] });
			const { browser } = w;
			if (where === "sheet") await openInInbox(browser);
			const panel = `[data-questionnaire=${where}]`;
			const at = (wanted: string) =>
				browser.wait(`document.querySelector("${panel} header").innerText.includes("${wanted}")`);
			const moved: string[] = [];
			const down = async () => {
				await press(browser, "ArrowDown");
				moved.push(await browser.evaluate<string>("document.activeElement.dataset.control"));
			};
			await browser.evaluate(`document.querySelector("${panel} [data-questionnaire-other]").focus()`);
			await write(browser, "MariaDB");
			await press(browser, "Enter");
			await at("2/3");
			await focused(browser, `${panel} ${option("sqlite")}`);
			await down();
			await browser.click(`${panel} ${option("pg")}`);
			await browser.click(`${panel} [data-questionnaire-next]`);
			await at("3/3");
			await browser.click(`${panel} [data-questionnaire-back]`);
			await at("2/3");
			await focused(browser, `${panel} ${option("pg")}`);
			await down();
			assert.deepEqual(moved, ["pg", "duckdb"], "from the first option, then from the picked second");
			await browser.wait(there(`${panel} [data-control=duckdb][data-checked]`));
		});

	it("fits a phone, in German", async () => {
		const w = await asked({ viewport: PHONE, language: "de" });
		const { browser } = w;
		assert.match(await text(browser, PANEL), /Empfohlen[^]*Verwerfen[^]*Weiter/);
		assert.doesNotMatch(await text(browser, "body"), /Waiting for/);
		const { x, width } = await browser.box(PANEL);
		assert.ok(x >= 0 && x + width <= PHONE.width);
		assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		await browser.click(DISMISS);
		assert.equal((await answers(w)).status, "declined");
	});
});
