// The rail in a real Pi and Chromium. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import {
	away,
	CARD,
	click,
	count,
	current,
	displayed,
	isCurrent,
	LINES,
	lineOf,
	PAINTED,
	pause,
	placeOf,
	pointAt,
	press,
	pressAt,
	RAIL,
	rowOf,
	SCROLLER,
	touch,
	wheel,
} from "./hands.ts";
import { answered, said, step } from "./history.ts";
import { type Options, type World, world } from "./world.ts";

let opened: World | undefined;
afterEach(async () => {
	const w = opened;
	opened = undefined;
	if (w === undefined) return;
	const errors = [w.browser.errors, w.page.server.errors].map((each) => [...each]);
	await w.page.close(ctx);
	assert.deepEqual(errors, [[], []]);
});

const LONG = "It reads the file twice and then streams the rows, so a row with a long name is dropped. ".repeat(6);

/** `count` prompts, each with a step and an answer. */
const turns = (count: number, name = "Prompt") =>
	Array.from({ length: count }, (_, at) => [
		said(`${name} ${at + 1}: why does the nightly import lose rows with a long name?`),
		...step("I'll look."),
		answered(`**Answer ${at + 1}.** ${LONG}`),
	]).flat();

/** A session with `history` in it on the page; the entries' ids, and those of its prompts (one in four, see `turns`). */
async function chat(history = turns(45), options: Partial<Options> = {}) {
	const w = await world({ viewport: DESKTOP, ...options });
	opened = w;
	const ids = history.length === 0 ? [] : await w.seed(history);
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	if (ids.length > 0) {
		await w.browser.wait(`document.querySelector("${RAIL}") !== null && document.querySelector("${SCROLLER} [data-row-key]") !== null`);
		// The list settles: its rows are laid out, the composer comes in.
		await pause(500);
	}
	return { w, browser: w.browser, ids, prompts: ids.filter((_, at) => at % 4 === 0) };
}

const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

describe("the lines", { skip: BROWSER_SKIP }, () => {
	it("B1: are one per prompt, also for those the list hasn't drawn", async () => {
		const { browser, prompts } = await chat();
		assert.ok((await count(browser, '[data-transcript-user]')) < 45, "some prompts aren't drawn");
		const lines = await browser.evaluate<number[]>(`[...document.querySelectorAll("${RAIL} ${LINES}")].map((line) => Number(line.dataset.promptRailLine))`);
		assert.deepEqual(lines, prompts);
		assert.equal(await current(browser), prompts.at(-1));
	});

	it("B5: gain one with a new prompt, whose card gains the answer when the run ends", async () => {
		const answer = "The limit is in one place. ".repeat(20);
		const { w, browser } = await chat(turns(2), { slow: true, script: ["unused", "unused", "unused", "unused", answer] });
		await w.send("And how large is the change?");
		await browser.wait(`document.querySelectorAll("${LINES}").length === 3`);
		const entry = await browser.evaluate<EntryId>(`Number([...document.querySelectorAll("${LINES}")].at(-1).dataset.promptRailLine)`);
		await pointAt(browser, entry);
		assert.equal(await browser.text(CARD), "And how large is the change?");
		await browser.wait(`document.querySelector("${CARD}")?.innerText.includes("The limit is in one place.")`);
		assert.match(await browser.text(CARD), /^And how large is the change\?\s*The limit is in one place\./);
	});

	it("B9: show to a viewer, who can't send", async () => {
		const { browser } = await chat(turns(3), { role: "viewer" });
		assert.equal(await count(browser, "[data-message]"), 0, "no message field");
		assert.equal(await count(browser, LINES), 3);
		assert.equal(await displayed(browser), true);
	});

	it("aren't there in a chat without prompts", async () => {
		const { w, browser } = await chat([]);
		await browser.wait(there("[data-message]"));
		await pause(500);
		assert.equal(await count(browser, RAIL), 0);
		await w.send("Hello?");
		await browser.wait(`document.querySelectorAll("${LINES}").length === 1`);
	});
});

describe("a jump", { skip: BROWSER_SKIP }, () => {
	it("B2: brings an undrawn prompt into view about a quarter down, and marks it", async () => {
		const { browser, prompts } = await chat();
		// The oldest has nothing above it to fill that quarter; the one after it has.
		for (const entry of [prompts[0]!, prompts[2]!]) {
			if (entry === prompts[0]) assert.equal(await count(browser, rowOf(entry)), 0, "not drawn yet");
			await click(browser, entry);
			await browser.wait(`${there(rowOf(entry))} && ${isCurrent(entry)}`);
			await pause(500);
			const place = await placeOf(browser, entry);
			assert.ok(entry === prompts[0] ? place > 0 && place <= 0.26 : Math.abs(place - 0.25) < 0.02, `at ${place}`);
			assert.equal(await current(browser), entry);
		}
	});

	it("B3: works again on the same line after scrolling away, with no further step back", async () => {
		const { browser, prompts } = await chat();
		const entry = prompts[20]!;
		const before = await browser.evaluate<number>("history.length");
		await click(browser, entry);
		await browser.wait(isCurrent(entry));
		await pause(500);
		assert.equal(await browser.evaluate("history.length"), before + 1);
		await away(browser);
		await wheel(browser, 3000);
		assert.ok(!(Math.abs((await placeOf(browser, entry)) - 0.25) < 0.5), "scrolled away");
		await click(browser, entry);
		await browser.wait(isCurrent(entry));
		await pause(500);
		assert.ok(Math.abs((await placeOf(browser, entry)) - 0.25) < 0.02);
		assert.equal(await browser.evaluate("history.length"), before + 1);
		// One step back is where the chat was read before the jump: its end.
		await browser.back();
		await browser.wait(isCurrent(prompts.at(-1)!));
	});

	it("goes to the line pressed when it is pressed twice quickly", async () => {
		const { browser, prompts } = await chat(turns(45), { viewport: { width: 1600, height: 900, phone: false } });
		const entry = prompts[3]!;
		const before = await browser.evaluate<number>("history.length");
		const at = await pointAt(browser, entry);
		await pressAt(browser, at);
		await pressAt(browser, at, 2);
		await browser.wait(there(rowOf(entry)));
		await pause(800);
		assert.match(await browser.evaluate<string>("location.pathname"), new RegExp(`/~entry/${entry}$`));
		assert.equal(await browser.evaluate("history.length"), before + 1);
		assert.equal(await current(browser), entry);
	});

	/** A long chat at its end, the rail wheeled to its first line and the pointer on the second. */
	const wheeled = async () => {
		const { browser, prompts } = await chat(turns(120));
		const { x, y } = await browser.box(RAIL);
		const at = { x: x + 16, y: y + 15 };
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
		await wheel(browser, -9000, at);
		const top = () => browser.evaluate<number>(`document.querySelector("${RAIL}").scrollTop`);
		const under = () =>
			browser.evaluate<number>(`Number(document.elementFromPoint(${at.x}, ${at.y})?.closest("${LINES}")?.dataset.promptRailLine)`);
		assert.equal(await top(), 0);
		assert.equal(await under(), prompts[1]);
		return { browser, prompts, at, top, under };
	};

	it("keeps the line pressed under the pointer, in a rail that was scrolled to it", async () => {
		const { browser, prompts, at, under } = await wheeled();
		await pressAt(browser, at);
		await browser.wait(isCurrent(prompts[1]!));
		await pause(500);
		assert.equal(await under(), prompts[1]);
		const steps = await browser.evaluate<number>("history.length");
		await pressAt(browser, at);
		await pause(500);
		assert.equal(await browser.evaluate("history.length"), steps);
		assert.equal(await current(browser), prompts[1]);
	});

	it("isn't needed to keep the rail where it was scrolled: it moves again when the chat is read on", async () => {
		const { browser, prompts, top } = await wheeled();
		await away(browser);
		assert.equal(await top(), 0);
		await wheel(browser, -3000);
		assert.notEqual(await current(browser), prompts.at(-1));
		assert.ok((await top()) > 0);
	});

	it("B4: stays where it went while an answer is written", async () => {
		// Short paragraphs: the chat grows many times a second, and its list follows the end.
		const answer = Array.from({ length: 900 }, (_, at) => `Row ${at}.`).join("\n\n");
		const { w, browser } = await chat(turns(5), { slow: true, script: [...Array.from({ length: 10 }, () => "unused"), answer] });
		await w.send("List the rows.");
		await browser.wait(`document.querySelectorAll("${LINES}").length === 6`);
		const entry = await browser.evaluate<EntryId>(`Number([...document.querySelectorAll("${LINES}")].at(-1).dataset.promptRailLine)`);
		// As the list carries the prompt past the place a jump puts it: a scroll that small is the one the list undoes.
		const at = await pointAt(browser, entry);
		await browser.wait(`(() => {
			const [row, list] = [${JSON.stringify(rowOf(entry))}, "${SCROLLER}"].map((each) => document.querySelector(each).getBoundingClientRect());
			return row.top - list.top < list.height / 5;
		})()`);
		await pressAt(browser, at);
		await pause(500);
		const height = () => browser.evaluate<number>(`document.querySelector("${SCROLLER}").scrollHeight`);
		const before = await height();
		for (let look = 0; look < 15; look++) {
			const place = await placeOf(browser, entry);
			assert.ok(Math.abs(place - 0.25) < 0.02, `look ${look}: at ${place}`);
			await pause(100);
		}
		assert.ok((await height()) > before, "still being written");
	});
});

describe("the card", { skip: BROWSER_SKIP }, () => {
	it("B6: shows the prompt on one line and at most three of the answer, and its line is longer", async () => {
		const { browser, prompts } = await chat();
		const length = (entry: EntryId) =>
			browser.evaluate<number>(`parseFloat(getComputedStyle(document.querySelector(${JSON.stringify(lineOf(entry))}), "::before").inlineSize)`);
		for (const entry of [prompts[0]!, prompts[22]!, prompts.at(-1)!]) {
			const short = await length(entry);
			await pointAt(browser, entry);
			await browser.wait(there(`${CARD.slice(0, -1)}="${entry}"]`));
			assert.ok((await length(entry)) >= 2 * short);
			const seen = await browser.evaluate<{ title: string; lines: number[]; inside: boolean; beside: boolean }>(`(() => {
				const card = document.querySelector("${CARD}");
				const box = card.getBoundingClientRect();
				const line = document.querySelector(${JSON.stringify(lineOf(entry))}).getBoundingClientRect();
				return {
					title: card.children[0].textContent,
					lines: [...card.children].map((each) => Math.round(each.clientHeight / parseFloat(getComputedStyle(each).lineHeight))),
					inside: box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth,
					beside: box.left >= line.right && box.top < line.bottom && box.bottom > line.top,
				};
			})()`);
			assert.match(seen.title, /^Prompt \d+: why does/);
			assert.deepEqual({ ...seen, title: "" }, { title: "", lines: [1, 3], inside: true, beside: true });
			await away(browser);
			await browser.wait(`!${there(CARD)}`);
		}
	});

	it("stays while the pointer moves onto it, and goes when it leaves or the wheel is turned there", async () => {
		const { browser, prompts } = await chat();
		const entry = prompts[22]!;
		const shown = `Number(document.querySelector("${CARD}")?.dataset.promptRailCard ?? 0)`;
		const move = async (x: number, y: number) => {
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
			// Longer than the card takes to go.
			await pause(300);
		};
		const ontoCard = async () => {
			await pointAt(browser, entry);
			await browser.wait(`${shown} === ${entry}`);
			const line = await browser.box(lineOf(entry));
			const box = await browser.box(CARD);
			for (const x of [line.x + line.width + 1, box.x - 1, box.x + 1, box.x + 40]) {
				await move(x, line.y + line.height / 2);
				assert.equal(await browser.evaluate(shown), entry, `${x - line.x - line.width} pixels beside the line`);
			}
			await move(box.x + box.width - 5, box.y + box.height - 5);
			assert.equal(await browser.evaluate(shown), entry, "at its far corner");
			return box;
		};
		const box = await ontoCard();
		await move(box.x + box.width + 20, box.y);
		assert.equal(await browser.evaluate(shown), 0, "left");
		await ontoCard();
		const at = { x: box.x + 40, y: box.y + 20 };
		const fromEnd = () =>
			browser.evaluate<number>(`(({ scrollHeight, clientHeight, scrollTop }) => scrollHeight - clientHeight - scrollTop)(document.querySelector("${SCROLLER}"))`);
		const before = await fromEnd();
		await wheel(browser, -100, at);
		assert.equal(await browser.evaluate(shown), 0, "closed by the wheel");
		assert.ok(Math.abs((await fromEnd()) - before - 100) <= 1, `the same turn scrolls the chat, by ${(await fromEnd()) - before}`);
		await wheel(browser, -100, at);
		assert.ok(Math.abs((await fromEnd()) - before - 200) <= 1, "and the next one");
	});

	it("lets the pointer through to the chat when the keyboard opened it", async () => {
		const { browser, prompts } = await chat();
		await away(browser);
		await browser.evaluate(`document.querySelector(${JSON.stringify(lineOf(prompts[22]!))}).focus({ focusVisible: true })`);
		await browser.wait(there(CARD));
		const box = await browser.box(CARD);
		const under = (x: number, y: number) =>
			browser.evaluate<string>(`document.elementFromPoint(${x}, ${y}).closest('${CARD}, ${SCROLLER}')?.matches('${CARD}') ? "card" : "chat"`);
		assert.equal(await under(box.x + box.width / 2, box.y + box.height / 2), "chat");
		await pointAt(browser, prompts[22]!);
		assert.equal(await under(box.x + box.width / 2, box.y + box.height / 2), "card", "pointed at, it is the pointer's");
	});

	it("B7: and the rail work by keyboard, with one Tab stop", async () => {
		const { browser, prompts } = await chat();
		const focused = () => browser.evaluate<number>("Number(document.activeElement?.dataset.promptRailLine ?? 0)");
		const shows = (entry: EntryId) => there(`${CARD.slice(0, -1)}="${entry}"]`);
		assert.equal(await count(browser, `${LINES}[tabindex="0"]`), 1);
		// From the message field back into the rail: one stop, at the current line.
		await browser.evaluate(`document.querySelector("[data-message]").focus()`);
		for (let tries = 0; tries < 30 && (await focused()) === 0; tries++) await press(browser, "Tab", true);
		assert.equal(await focused(), prompts.at(-1));
		await browser.wait(shows(prompts.at(-1)!));
		await press(browser, "ArrowUp");
		await press(browser, "ArrowUp");
		await press(browser, "ArrowDown");
		assert.equal(await focused(), prompts.at(-2));
		await browser.wait(shows(prompts.at(-2)!));
		assert.equal(await count(browser, `${LINES}[tabindex="0"]`), 1);
		await press(browser, "Home");
		assert.equal(await focused(), prompts[0]);
		await press(browser, "End");
		assert.equal(await focused(), prompts.at(-1));
		await press(browser, "Home");
		await press(browser, "ArrowDown");
		await browser.wait(shows(prompts[1]!));
		await press(browser, "Escape");
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await focused(), prompts[1]);
		await press(browser, "Enter");
		await browser.wait(isCurrent(prompts[1]!));
		await pause(500);
		assert.equal(await focused(), prompts[1], "the focus is where it was");
		// One more Tab leaves the rail.
		await press(browser, "Tab");
		assert.equal(await focused(), 0);
	});
});

describe("the card and Escape", { skip: BROWSER_SKIP }, () => {
	/** A long answer being written, the focus in the empty message field, and the card of a line the pointer is on. */
	const running = async () => {
		const answer = "The limit is in one place. ".repeat(200);
		const { w, browser, prompts } = await chat(turns(45), { slow: true, script: Array.from({ length: 10 }, () => answer) });
		await browser.evaluate(`document.querySelector("[data-message]").focus()`);
		await w.send("And how large is the change?");
		await browser.wait(there("[data-composer-stop]"));
		const at = await pointAt(browser, prompts[20]!);
		await browser.wait(there(CARD));
		return { browser, prompts, at };
	};
	const stops = (browser: World["browser"]) => count(browser, "[data-composer-stop]");

	it("closes the card alone while the message field has the focus, and the run goes on", async () => {
		const { browser, prompts, at } = await running();
		await press(browser, "Escape");
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await browser.evaluate(`document.activeElement.matches("[data-message]")`), true, "the focus stays");
		const length = () => browser.evaluate<number>(`document.querySelector("${SCROLLER}").innerText.length`);
		const before = await length();
		await browser.wait(`document.querySelector("${SCROLLER}").innerText.length > ${before + 40} || !${there("[data-composer-stop]")}`);
		assert.equal(await count(browser, "[data-composer-stop]"), 1, "the run goes on");
		// The field grows, and the rail moves under a pointer at rest.
		const under = `document.elementFromPoint(${at.x}, ${at.y})?.closest("${LINES}")?.dataset.promptRailLine`;
		await browser.call("Input.insertText", { text: "One\nTwo\nThree\nFour\nFive\nSix" });
		await browser.wait(`${under} !== "${prompts[20]}"`);
		await pause(300);
		assert.equal(await count(browser, CARD), 0, "it stays closed");
		await browser.evaluate(`document.execCommand("selectAll")`);
		await press(browser, "Backspace");
		await browser.wait(`document.querySelector("[data-message]").innerText.trim() === ""`);
		// With no card this key is Pi's.
		await press(browser, "Escape");
		await browser.wait(`!${there("[data-composer-stop]")}`);
	});

	it("does one thing however long it is held, in the message field and in the rail", async () => {
		const { browser, prompts } = await running();
		await press(browser, "Escape", false, 5);
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await stops(browser), 1, "the run goes on");
		await browser.evaluate(`document.querySelector(${JSON.stringify(lineOf(prompts[20]!))}).focus({ focusVisible: true })`);
		await browser.wait(there(CARD));
		await press(browser, "Escape", false, 5);
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await browser.evaluate(`document.activeElement.matches(${JSON.stringify(lineOf(prompts[20]!))})`), true);
		assert.equal(await stops(browser), 1, "the run still goes on");
		await browser.evaluate(`document.querySelector("[data-message]").focus()`);
		await press(browser, "Escape");
		await browser.wait(`!${there("[data-composer-stop]")}`);
	});

	it("closes the card at once after a key in the rail, a tooltip elsewhere still open", async () => {
		const { browser, prompts } = await chat();
		const invite = await browser.box(`button[aria-label^="Invite people"]`);
		await browser.evaluate(`document.querySelector("[data-message]").focus()`);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: invite.x + invite.width / 2, y: invite.y + invite.height / 2 });
		await browser.wait(`[...document.querySelectorAll("[data-open]")].some((each) => each.innerText.startsWith("Invite people"))`);
		// Over Invite into the rail. Sent together: nothing is drawn between the keys.
		await Promise.all([press(browser, "Tab", true), press(browser, "Tab", true), press(browser, "Home"), press(browser, "Escape")]);
		await pause(400);
		assert.equal(await browser.evaluate(`Number(document.activeElement.dataset.promptRailLine)`), prompts[0], "the focus stays");
		assert.equal(await count(browser, CARD), 0);
	});

	it("closes an open dialog or list first, and the card with the next press", async () => {
		const { browser, prompts } = await running();
		const again = async () => {
			await away(browser);
			await pointAt(browser, prompts[20]!);
			await browser.wait(there(CARD));
		};
		/** How many of `front` and of the card are there once what closes has faded out. */
		const left = async (front: string) => {
			await pause(400);
			return [await count(browser, front), await count(browser, CARD)];
		};
		const MODELS = `[role="dialog"] [role="listbox"]`;
		await browser.evaluate(`document.querySelector("[data-composer-footer] [aria-label=Model]").click()`);
		await browser.wait(`document.activeElement.closest("[role=dialog]") !== null && ${there(MODELS)}`);
		await again();
		// Held: its repeats aren't the card's either.
		await press(browser, "Escape", false, 3);
		assert.deepEqual(await left(MODELS), [0, 1], "the dialog goes, the card stays");
		await press(browser, "Escape");
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await stops(browser), 1, "the run goes on");

		const LIST = `[role="listbox"][aria-label="Suggestions"]`;
		await browser.evaluate(`document.querySelector("[data-message]").focus()`);
		await browser.call("Input.insertText", { text: "/" });
		await browser.wait(there(LIST));
		await again();
		await press(browser, "Escape");
		assert.deepEqual(await left(LIST), [0, 1], "the list goes, the card stays");
		await press(browser, "Escape");
		await browser.wait(`!${there(CARD)}`);
		assert.equal(await browser.text("[data-message]"), "/");
	});
});

describe("the card after a press", { skip: BROWSER_SKIP }, () => {
	it("stays closed until the pointer goes to another line or comes back", async () => {
		const { browser, prompts } = await chat();
		const entry = prompts[3]!;
		const move = async (x: number, y: number) => {
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
			await pause(300);
		};
		const shown = () => browser.evaluate<number>(`Number(document.querySelector("${CARD}")?.dataset.promptRailCard ?? 0)`);
		const at = await pointAt(browser, entry);
		assert.equal(await shown(), entry);
		await pressAt(browser, at);
		await browser.wait(isCurrent(entry));
		// The rail moves under the pointer while Pi looks for the message, and back.
		for (let look = 0; look < 10; look++) {
			await pause(100);
			if (look > 2) assert.equal(await shown(), 0, `look ${look}`);
		}
		await move(at.x + 3, at.y + 1);
		assert.equal(await shown(), 0, "moved within the line");
		await move(at.x + 3, at.y + 10);
		assert.equal(await shown(), prompts[4]);
		await pressAt(browser, { x: at.x + 3, y: at.y + 10 });
		await browser.wait(isCurrent(prompts[4]!));
		await pause(300);
		assert.equal(await shown(), 0);
		await away(browser);
		await pointAt(browser, prompts[4]!);
		assert.equal(await shown(), prompts[4], "come back");
	});

	it("stays closed after Enter until an arrow key", async () => {
		const { browser, prompts } = await chat();
		await browser.evaluate(`document.querySelector(${JSON.stringify(lineOf(prompts[3]!))}).focus({ focusVisible: true })`);
		await browser.wait(there(CARD));
		await press(browser, "Enter");
		await browser.wait(isCurrent(prompts[3]!));
		await pause(500);
		assert.equal(await count(browser, CARD), 0);
		await press(browser, "ArrowDown");
		await browser.wait(there(`${CARD.slice(0, -1)}="${prompts[4]}"]`));
	});
});

describe("its room", { skip: BROWSER_SKIP }, () => {
	/** The chat's width, and how much room is between the rail and what stands left in the chat. */
	const room = (w: World) =>
		w.browser.evaluate<{ chat: number; gap: number }>(`(() => {
			const list = document.querySelector("${SCROLLER}");
			const rows = [...list.querySelectorAll("[data-row-key]")].map((row) => row.getBoundingClientRect().left);
			return {
				chat: list.parentElement.clientWidth,
				gap: Math.min(...rows) - document.querySelector("${RAIL}").getBoundingClientRect().right,
			};
		})()`);

	it("B8: is beside the chat's column: as the chat gets narrower the rail goes before it touches it", async () => {
		const { w, browser } = await chat(turns(5));
		const { chat: wide } = await room(w);
		const at = async (chat: number) => {
			await browser.size({ ...DESKTOP, width: DESKTOP.width - wide + chat });
			await browser.evaluate(PAINTED);
			assert.equal((await room(w)).chat, chat);
			return displayed(browser);
		};
		assert.equal(await at(912), true);
		assert.ok((await room(w)).gap >= 0, JSON.stringify(await room(w)));
		assert.equal(await at(911), false);
	});

	it("B8: is taken by a side pane, and a card open then closes", async () => {
		const { browser, prompts } = await chat(turns(5));
		assert.equal(await displayed(browser), true);
		await browser.evaluate(`document.querySelector(${JSON.stringify(lineOf(prompts[1]!))}).focus({ focusVisible: true })`);
		await browser.wait(there(CARD));
		const item = `[...document.querySelectorAll("[role=menuitem]")].find((each) => /^Files/.test(each.innerText.trim()))`;
		await browser.evaluate(`document.querySelector("[data-pane-tabs] button[aria-haspopup=menu]").click()`);
		await browser.wait(`${item} !== undefined`);
		await browser.evaluate(`${item}.click()`);
		await browser.wait(`document.querySelector("${RAIL}").getClientRects().length === 0`);
		await browser.wait(`!${there(CARD)}`);
	});

	it("B8: isn't there on a phone", async () => {
		const { browser } = await chat(turns(5), { viewport: PHONE });
		assert.equal(await count(browser, LINES), 5);
		assert.equal(await displayed(browser), false);
	});

	it("is enough for a finger on a wide touch screen: a tap a little off a line still goes to its prompt", async () => {
		const { browser, prompts } = await chat(turns(45), { viewport: { width: 1440, height: 900, phone: true } });
		assert.equal(await browser.evaluate(`matchMedia("(pointer: coarse)").matches`), true);
		const entry = prompts.at(-4)!;
		const { x, y, width, height } = await browser.box(lineOf(entry));
		await touch(browser, { x: x + width / 2, y: y + height / 2 + 6 });
		await browser.wait(`location.pathname.includes("/~entry/")`);
		assert.match(await browser.evaluate<string>("location.pathname"), new RegExp(`/~entry/${entry}$`));
		assert.ok(height >= 24, `${height} pixels high`);
	});

	it("keeps the current line in view after a tap too", async () => {
		const { browser, prompts } = await chat(turns(45), { viewport: { width: 1440, height: 900, phone: true } });
		const { x, y, height } = await browser.box(RAIL);
		const at = { x: x + 16, y: y + 50 };
		await touch(browser, at, 300);
		await browser.wait(`document.querySelector("${RAIL}").scrollTop < document.querySelector("${RAIL}").scrollHeight - 1.5 * ${height}`);
		// A tap on a rail still gliding only stops it.
		await pause(700);
		await touch(browser, at);
		await browser.wait(`location.pathname.endsWith("/" + document.querySelector("${LINES}[aria-current]").dataset.promptRailLine)`);
		await pause(500);
		await browser.evaluate(`document.querySelector("${SCROLLER}").scrollTop = 1e9`);
		await browser.wait(isCurrent(prompts.at(-1)!));
		const line = await browser.box(lineOf(prompts.at(-1)!));
		assert.ok(line.y + line.height <= y + height + 1, `its line ends at ${line.y + line.height}, the rail at ${y + height}`);
	});

	it("leaves the sidebar's grip to be pulled beside it", async () => {
		const { browser } = await chat(turns(5));
		const { x, y, height } = await browser.box(RAIL);
		const hit = (right: number, selector: string) =>
			browser.evaluate<boolean>(`document.elementFromPoint(${x + right}, ${y + height / 2}).matches(${JSON.stringify(selector)})`);
		// The grip's hit area goes 4 pixels into the chat.
		assert.equal(await hit(2, "[role=separator]"), true, "the grip");
		assert.equal(await hit(6, LINES), true, "a line right of it");
	});

	it("leaves the wheel to the chat above and below the lines", async () => {
		const { browser } = await chat(turns(5));
		const { x, y, height } = await browser.box(RAIL);
		assert.equal(height, 50);
		const top = () => browser.evaluate<number>(`document.querySelector("${SCROLLER}").scrollTop`);
		const before = await top();
		await wheel(browser, -400, { x: x + 10, y: y - 10 });
		const above = await top();
		assert.ok(above < before);
		await wheel(browser, -200, { x: x + 10, y: y + height + 10 });
		assert.ok((await top()) < above);
	});
});

describe("the current line", { skip: BROWSER_SKIP }, () => {
	it("B10: follows the reading, also inside a long answer whose prompt isn't drawn", async () => {
		const { browser, ids } = await chat([
			said("First"),
			answered(LONG),
			said("Second"),
			...Array.from({ length: 60 }, () => answered(LONG)),
			said("Third"),
			...Array.from({ length: 6 }, () => answered(LONG)),
		]);
		const [first, second, third] = [ids[0]!, ids[2]!, ids[63]!];
		assert.equal(await current(browser), third);
		const up = async (until: EntryId) => {
			for (let turn = 0; turn < 200 && (await current(browser)) !== until; turn++) await wheel(browser, -250);
			assert.equal(await current(browser), until);
		};
		await up(second);
		assert.equal(await count(browser, rowOf(second)), 0, "its prompt isn't drawn");
		await click(browser, first);
		await browser.wait(isCurrent(first));
		await away(browser);
		await wheel(browser, 1200);
		assert.equal(await current(browser), second);
		await browser.evaluate(`document.querySelector("${SCROLLER}").scrollTop = 1e9`);
		await browser.wait(isCurrent(third));
	});

	it("stays in the rail's own view when there are more lines than fit", async () => {
		const { browser, prompts } = await chat(turns(120));
		const inView = (entry: EntryId) => `(() => {
			const [rail, line] = ["${RAIL}", ${JSON.stringify(lineOf(entry))}].map((each) => document.querySelector(each).getBoundingClientRect());
			return line.top >= rail.top - 1 && line.bottom <= rail.bottom + 1;
		})()`;
		assert.equal(await browser.evaluate(inView(prompts.at(-1)!)), true);
		assert.equal(await browser.evaluate(inView(prompts[0]!)), false);
		await click(browser, prompts[0]!);
		await browser.wait(isCurrent(prompts[0]!));
		await away(browser);
		await browser.evaluate(`document.querySelector("${SCROLLER}").scrollTop = 1e9`);
		await pause(500);
		const now = (await current(browser)) as EntryId;
		assert.notEqual(now, prompts[0]);
		assert.equal(await browser.evaluate(inView(now)), true);
	});
});

describe("two sessions", { skip: BROWSER_SKIP }, () => {
	it("B11: have a rail each, with their own prompts", async () => {
		const { w, browser } = await chat(turns(4, "Import"));
		const other = await w.another("Release notes");
		await w.seed(turns(6, "Release"), other);
		const titles = () => browser.evaluate<string[]>(`[...document.querySelectorAll("${RAIL} ${LINES}")].map((line) => line.getAttribute("aria-label").split(":")[0])`);
		assert.deepEqual(await titles(), ["Import 1", "Import 2", "Import 3", "Import 4"]);
		// Another session's frame, earlier in the document: its main conversation has the same key.
		await browser.evaluate(`(() => {
			const key = document.querySelector("[data-transcript]").dataset.transcript;
			document.body.insertAdjacentHTML("afterbegin", '<div id="other" hidden><section data-transcript="' + key + '"><div><div data-transcript-scroller><div data-selectable></div></div></div></section></div>');
		})()`);
		await browser.evaluate(`document.querySelector('a[href*="${other}"]').click()`);
		await browser.wait(`location.pathname.includes("${other}") && document.querySelectorAll("${LINES}").length === 6`);
		assert.deepEqual(await titles(), Array.from({ length: 6 }, (_, at) => `Release ${at + 1}`));
		assert.equal(await count(browser, `#other ${RAIL}`), 0);
		assert.equal(await displayed(browser), true);
		await browser.evaluate(`document.querySelector('a[href*="${w.session}"]').click()`);
		await browser.wait(`document.querySelectorAll("${LINES}").length === 4`);
		assert.deepEqual(await titles(), ["Import 1", "Import 2", "Import 3", "Import 4"]);
	});
});
