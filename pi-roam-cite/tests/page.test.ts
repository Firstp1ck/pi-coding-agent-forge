// Cite in a real Pi and Chromium: the selection, the comment, the chip in the draft and in the sent message, the side
// chat, and what someone without the right sees. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	ANSWERS,
	CHIP,
	COMMENT,
	draft,
	dragOver,
	FIELD,
	mouse,
	PROMPT,
	pause,
	press,
	select,
	spot,
	TOOLBAR,
	write,
} from "./hands.ts";
import { eventually, FIRST, LATER, RICH, type World, world } from "./world.ts";

let opened: World | undefined;
afterEach(async () => {
	const page = opened?.page;
	opened = undefined;
	await page?.close(ctx);
});

/** The session open in the Coding app, its answers and (but for a Viewer) its composer drawn. */
async function chat(options: Partial<Parameters<typeof world>[0]> = {}): Promise<World> {
	const w = await world({ viewport: DESKTOP, ...options });
	opened = w;
	await show(w);
	if (options.role !== "viewer") await w.browser.wait(`document.querySelector("${PROMPT}")`);
	return w;
}

async function show(w: World): Promise<void> {
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await w.browser.wait(`document.querySelector("${ANSWERS} time")`);
	// The foot fades in and the list finds its place: a drag aimed before that lands elsewhere.
	await pause(500);
}

const there = (selector: string) => `(document.querySelector(${JSON.stringify(selector)}) !== null)`;
const shown = (browser: Browser) => browser.evaluate<boolean>(there(TOOLBAR));
/** The toolbar stays away: longer than any selection takes to count as made. */
const stays = async (browser: Browser, away: string) => {
	await pause(600);
	assert.equal(await shown(browser), false, away);
};
const text = (browser: Browser, selector: string) => browser.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).innerText`);
const focused = (browser: Browser, selector: string) => browser.wait(`document.activeElement?.matches(${JSON.stringify(selector)})`);
const noErrors = (w: World) => {
	assert.deepEqual(w.browser.errors, []);
	assert.deepEqual(w.page.server.errors, []);
};

/** Cites `words` of an answer with `comment`, saved. */
async function cite(browser: Browser, words: string, comment = ""): Promise<void> {
	await select(browser, words);
	await browser.click("[data-cite]");
	await focused(browser, FIELD);
	if (comment !== "") await write(browser, comment);
	await press(browser, "Enter");
	await browser.wait(`!${there(COMMENT)}`);
	await focused(browser, PROMPT);
}

/** Drops a file on the conversation over a slow line, the focus staying where it is; `finish` lets it land. */
async function uploading(browser: Browser): Promise<{ finish(): Promise<void> }> {
	const speed = (uploadThroughput: number) =>
		browser.call("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput });
	await browser.call("Network.enable");
	await speed(2_000_000);
	await browser.evaluate(`(() => {
		const dataTransfer = new DataTransfer();
		dataTransfer.items.add(new File([new Uint8Array(20_000_000)], "rows.bin"));
		for (const type of ["dragenter", "dragover", "drop"])
			document.querySelector("${ANSWERS}").dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
	})()`);
	await browser.wait(there("[data-upload=uploading]"));
	const finish = async () => {
		await speed(-1);
		await browser.wait(`!${there("[data-upload]")}`);
	};
	return { finish };
}

/** The subjects of the citations in the conversation's newest message, and how many messages it has. */
async function newest(w: World, conversation?: Parameters<World["transcript"]>[0]) {
	const inputs = (await w.transcript(conversation)).filter(({ kind }) => kind === "pi.harness.input");
	const last = inputs.at(-1)!;
	return {
		count: inputs.length,
		said: last.text.replace(/<sender [^>]*\/>/, ""),
		cited: last.mentions.map(({ subject }) => subject),
		outcomes: last.mentions.map(({ outcome }) => outcome),
	};
}

describe("the toolbar", { skip: BROWSER_SKIP }, () => {
	it("comes at the selection once the mouse is let go, and cites exactly the words selected", async () => {
		const w = await chat();
		const { browser } = w;
		const words = "checks the header first";
		const { x1, y1, x2, y2 } = await spot(browser, words);
		await dragOver(browser, { x: x1, y: y1 }, { x: x2, y: y2 }, () => stays(browser, "while the mouse is down"));
		await browser.wait(there(TOOLBAR));
		assert.equal(await browser.evaluate(`document.querySelector("${TOOLBAR}").getAttribute("role")`), "toolbar");
		assert.deepEqual((await text(browser, TOOLBAR)).split(/\s*\n\s*/), ["Cite", "Ask in side chat"]);
		const box = await browser.box(TOOLBAR);
		assert.ok(box.y > y2 && box.y < y2 + 30 && box.x < x2 && box.x + box.width > x1, JSON.stringify(box));
		assert.equal(await browser.evaluate("getSelection().toString()"), words);
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		assert.equal(await shown(browser), false, "the comment takes its place");
		await press(browser, "Enter");
		await browser.wait(there(CHIP));
		assert.equal((await draft(browser)).trim(), `[${words}]`);
		noErrors(w);
	});

	it("cites a word by double click, a paragraph by triple click, and code and lists as they are copied", async () => {
		const w = await chat();
		const { browser } = w;
		const at = await spot(browser, "importer");
		const middle = { x: (at.x1 + at.x2) / 2, y: at.y1 };
		const clicks = async (count: number) => {
			for (let n = 1; n <= count; n++) for (const type of ["Pressed", "Released"] as const) await mouse(browser, type, middle, n);
		};
		const send = async () => {
			await browser.click("[data-cite]");
			await focused(browser, FIELD);
			await press(browser, "Enter", "ctrl");
		};
		const expected = [
			["importer", () => clicks(2)],
			["The importer reads the file twice. It checks the header first, then it streams the rows.", () => clicks(3)],
		] as const;
		let count = 1;
		for (const [words, gesture] of expected) {
			await gesture();
			await send();
			count += 1;
			await eventually(async () => (await newest(w)).count === count);
			assert.deepEqual((await newest(w)).cited, [{ text: words }]);
			await pause(700);
		}
		const [from, to] = [await spot(browser, "if (name"), await spot(browser, "log each dropped row")];
		await dragOver(browser, { x: from.x1, y: from.y1 }, { x: to.x2, y: to.y2 });
		await send();
		await eventually(async () => (await newest(w)).count === count + 1);
		const [cited] = (await newest(w)).cited as readonly { readonly text: string }[];
		assert.match(cited!.text, /^if \(name\.length > 200\) return;\n\tkeep\(row\);\n+Raise the limit\n+Or log each dropped row$/);
		noErrors(w);
	});

	it("cites a formula once, as its TeX, a chip as a copy gives it, and leaves page and selection as they were", async () => {
		const w = await chat({ script: [RICH] });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("[data-tex][data-state=drawn]").length === 2`);
		await pause(500);
		await browser.evaluate(`globalThis.before = document.querySelector("${ANSWERS}").cloneNode(true), undefined`);
		await browser.evaluate(`document.addEventListener("copy", () => { globalThis.asked = (globalThis.asked ?? 0) + 1; }, true)`);
		const folder = (await w.folder()) ?? "";
		const cited = async (count: number) => {
			await browser.click("[data-cite]");
			await focused(browser, FIELD);
			await press(browser, "Enter", "ctrl");
			await eventually(async () => (await newest(w)).count === count);
			await pause(700);
			return ((await newest(w)).cited[0] as { readonly text: string }).text;
		};
		const [from, to] = [await spot(browser, "Energy"), await spot(browser, "After it.")];
		await dragOver(browser, { x: from.x1, y: from.y1 }, { x: to.x2, y: to.y2 });
		await browser.wait(there(TOOLBAR));
		await pause(1000);
		assert.equal(await browser.evaluate("asked"), 1, "read once, not again for its own reading");
		// Pi's own copy leaves an empty `style` on a chip.
		const same = `(() => { const now = document.querySelector("${ANSWERS}").cloneNode(true); for (const e of now.querySelectorAll('[style=""]')) e.removeAttribute("style"); return now.isEqualNode(before); })()`;
		assert.ok(await browser.evaluate(same), "the page as it was");
		assert.match(await browser.evaluate<string>("getSelection().toString()"), /^Energy[^]*After it\.$/);
		assert.match(
			(await cited(2)).replace(`${folder}/src/app.ts`, "PATH"),
			/^Energy is \$E = mc\^2\$ here, see PATH and @pi now\.\n+\$\$a\^2 \+ b\^2\$\$\n+After it\.$/,
		);
		// From within one formula back to within the other: both whole, the selection still backward.
		await browser.evaluate(`(() => { const [a, b] = [...document.querySelectorAll("[data-tex]")].map((e) => { const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); walker.nextNode(); return walker.currentNode; }); getSelection().setBaseAndExtent(b, b.length, a, 0); })()`);
		await browser.wait(there(TOOLBAR));
		assert.ok(await browser.evaluate(`document.querySelector("[data-tex]").contains(getSelection().focusNode)`));
		assert.match((await cited(3)).replace(`${folder}/src/app.ts`, "PATH"), /^\$E = mc\^2\$ here, see PATH and @pi now\.\n+\$\$a\^2 \+ b\^2\$\$$/);
		noErrors(w);
	});

	it("reads the selection itself where something takes the copy and gives no text, a formula still once", async () => {
		const w = await chat({ script: [RICH] });
		const { browser } = w;
		await browser.wait(`document.querySelectorAll("[data-tex][data-state=drawn]").length === 2`);
		await pause(500);
		await browser.evaluate(`window.addEventListener("copy", (event) => { event.preventDefault(); event.stopImmediatePropagation(); }, true)`);
		const [from, to] = [await spot(browser, "Energy"), await spot(browser, " here,")];
		await dragOver(browser, { x: from.x1, y: from.y1 }, { x: to.x2, y: to.y2 });
		await browser.wait(there(TOOLBAR));
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await press(browser, "Enter", "ctrl");
		await eventually(async () => (await newest(w)).count === 2);
		assert.deepEqual((await newest(w)).cited, [{ text: "Energy is $E = mc^2$ here," }]);
		noErrors(w);
	});

	it("goes as a fold closes over the selection", async () => {
		const w = await chat({ script: [RICH] });
		const { browser } = w;
		await select(browser, "Hidden words");
		await browser.wait(there(TOOLBAR));
		await browser.evaluate(`document.querySelector("${ANSWERS} details").open = false`);
		await browser.wait(`!${there(TOOLBAR)}`);
		await stays(browser, "folded away");
		noErrors(w);
	});

	it("leaves out the answer's own time when a drag goes on past its last line", async () => {
		const w = await chat();
		const { browser } = w;
		const from = await spot(browser, "Raise the limit");
		const time = await browser.box(`${ANSWERS} time`);
		await dragOver(browser, { x: from.x1, y: from.y1 }, { x: time.x + time.width - 1, y: time.y + time.height / 2 });
		assert.match(await browser.evaluate<string>("getSelection().toString()"), /\d$/, "the time is selected");
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await press(browser, "Enter", "ctrl");
		await eventually(async () => (await newest(w)).count === 2);
		assert.match(((await newest(w)).cited[0] as { readonly text: string }).text, /^Raise the limit\n+Or log each dropped row$/);
		noErrors(w);
	});

	it("goes with a press elsewhere, a scroll, Escape and the selection, and follows the keyboard's", async () => {
		const w = await chat({ viewport: { ...DESKTOP, height: 420 }, turns: 2 });
		const { browser } = w;
		const words = "The limit is in one place";
		await select(browser, words);
		await browser.wait(there(TOOLBAR));
		const { x, y } = await browser.box(`${ANSWERS} time`);
		await mouse(browser, "Pressed", { x: x + 300, y });
		assert.equal(await shown(browser), false);
		await mouse(browser, "Released", { x: x + 300, y });
		await stays(browser, "after a press elsewhere");

		await select(browser, words);
		await browser.wait(there(TOOLBAR));
		await press(browser, "Escape");
		await stays(browser, "after Escape");
		await press(browser, "ArrowRight", "shift");
		await browser.wait(there(TOOLBAR));
		assert.equal(await browser.evaluate("getSelection().toString()"), `${words},`);

		await browser.evaluate("getSelection().removeAllRanges()");
		await stays(browser, "without a selection");
		await select(browser, words);
		await browser.wait(there(TOOLBAR));
		const over = await spot(browser, words);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: over.x1, y: over.y1, deltaX: 0, deltaY: -120 });
		await browser.wait(`!${there(TOOLBAR)}`);
		await stays(browser, "after a scroll");

		// The transcript's own scroll, as it follows an answer being written: the toolbar goes along.
		await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: over.x1, y: over.y1, deltaX: 0, deltaY: 500 });
		await pause(1500);
		await select(browser, words);
		await browser.wait(there(TOOLBAR));
		await pause(700);
		const [line, box] = [await spot(browser, words), await browser.box(TOOLBAR)];
		await browser.evaluate(`(() => { let e = document.querySelector("${ANSWERS}"); while (e.scrollHeight <= e.clientHeight || getComputedStyle(e).overflowY === "visible") e = e.parentElement; e.scrollTop += e.scrollTop > 30 ? -30 : 30; })()`);
		await pause(200);
		const by = (await spot(browser, words)).y1 - line.y1;
		assert.equal(Math.abs(by), 30);
		assert.ok(Math.abs((await browser.box(TOOLBAR)).y - box.y - by) <= 1, "still under its line");
		noErrors(w);
	});

	it("is worked by the keyboard: Tab goes into it, the arrows along it, Escape back to the text", async () => {
		const w = await chat();
		const { browser } = w;
		await select(browser, "twice");
		await browser.wait(there(TOOLBAR));
		await press(browser, "Tab");
		await focused(browser, "[data-cite]");
		assert.equal(await browser.evaluate("getSelection().toString()"), "twice");
		await press(browser, "ArrowRight");
		await focused(browser, "[data-cite-ask]");
		await press(browser, "ArrowRight");
		await focused(browser, "[data-cite]");
		await press(browser, "Escape");
		await focused(browser, PROMPT);
		await select(browser, "twice");
		await browser.wait(there(TOOLBAR));
		await press(browser, "Tab");
		await press(browser, "Enter");
		await focused(browser, FIELD);
		noErrors(w);
	});

	it("cites nothing where the selection went before the press, and what a press itself took away", async () => {
		const w = await chat();
		const { browser } = w;
		// The page is told late of the selection: the toolbar still stands as it is pressed.
		await browser.evaluate(`window.addEventListener("selectionchange", (event) => globalThis.late && event.stopImmediatePropagation(), true)`);
		const stale = async () => {
			await browser.evaluate("late = false");
			await select(browser, "twice");
			await browser.wait(there(TOOLBAR));
			await browser.evaluate("late = true");
		};
		const collapse = async () => {
			await press(browser, "ArrowLeft", "ctrl", "shift");
			await browser.wait("getSelection().isCollapsed");
			assert.ok(await shown(browser), "still there");
		};
		for (const button of ["[data-cite]", "[data-cite-ask]"]) {
			for (const way of ["pointer", "key"]) {
				await stale();
				await collapse();
				if (way === "key") {
					await browser.evaluate(`document.querySelector("${button}").focus()`);
					await press(browser, "Enter");
				} else await browser.click(button);
				await browser.wait(`!${there(TOOLBAR)}`);
				assert.ok(await browser.evaluate("document.activeElement !== document.body"), `the focus: ${way} on ${button}`);
				assert.equal(await browser.evaluate(there(COMMENT)), false, `${way} on ${button}`);
				assert.equal((await w.subagents()).length, 0, `${way} on ${button}`);
			}
		}
		await stale();
		await press(browser, "ArrowLeft", "shift");
		await browser.evaluate(`document.addEventListener("mousedown", () => getSelection().removeAllRanges(), { capture: true, once: true })`);
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await press(browser, "Enter");
		await browser.wait(there(CHIP));
		assert.equal(await draft(browser), "[twic] ");
		noErrors(w);
	});

	it("leaves the focus in sight as it goes, or its button does", async () => {
		const w = await chat({ script: [`First words. ${"many words ".repeat(800)}`, LATER], turns: 2 });
		const { browser } = w;
		const words = "The limit is";
		const inText = async (when: string) => {
			await browser.wait(`!${there(TOOLBAR)}`);
			assert.ok(await browser.evaluate(`document.activeElement.matches("${PROMPT}")`), when);
			assert.equal(await browser.evaluate(there(COMMENT)), false, when);
		};
		const entered = async () => {
			await select(browser, words);
			await browser.wait(there(TOOLBAR));
			await press(browser, "Tab");
			await focused(browser, "[data-cite]");
		};
		const over = `(() => { const { anchorNode, anchorOffset } = getSelection(); const first = document.querySelector("[data-row-key]"); getSelection().setBaseAndExtent(anchorNode, anchorOffset, first, 0); })()`;
		await entered();
		await browser.evaluate(over);
		await press(browser, "Enter");
		await inText("refused over several messages");
		await entered();
		await browser.evaluate(over);
		await inText("the toolbar went by itself");
		await entered();
		await browser.evaluate("getSelection().removeAllRanges()");
		await inText("the selection went");

		await entered();
		await browser.evaluate(`getSelection().selectAllChildren(document.querySelector("${ANSWERS} [data-transcript-markdown]"))`);
		await press(browser, "Enter");
		await browser.wait(there("[data-cite-refused]"));
		assert.ok(await browser.evaluate(`document.activeElement.matches("${TOOLBAR}")`), "too long: where it is said");
		await press(browser, "Tab");
		await inText("past the toolbar");
		noErrors(w);
	});

	it("lets Tab out past its last button, to the text", async () => {
		const w = await chat();
		const { browser } = w;
		await select(browser, "twice");
		await browser.wait(there(TOOLBAR));
		await press(browser, "Tab");
		await focused(browser, "[data-cite]");
		await press(browser, "Tab");
		await focused(browser, "[data-cite-ask]");
		await press(browser, "Tab");
		assert.ok(await browser.evaluate(`document.activeElement.matches("${PROMPT}")`), "the focus is in the text");
		await browser.wait(`!${there(TOOLBAR)}`);
		noErrors(w);
	});

	it("takes Tab from the page once: after Shift+Tab out of it, Tab goes on where the focus is", async () => {
		const w = await chat();
		const { browser } = w;
		await select(browser, "twice");
		await browser.wait(there(TOOLBAR));
		await press(browser, "Tab");
		await focused(browser, "[data-cite]");
		await press(browser, "Tab", "shift");
		await press(browser, "Tab", "shift");
		const at = `document.activeElement.closest("${TOOLBAR}") === null && document.activeElement !== document.body`;
		await browser.wait(at);
		await press(browser, "Tab");
		assert.ok(await browser.evaluate(at), "the page's own next control");
		noErrors(w);
	});

	it("acts on the words selected at the press, also just after the keyboard changed them", async () => {
		const w = await chat();
		const { browser } = w;
		// The page's clock for "stood still" stands: the toolbar is still that of the selection before.
		const extended = async () => {
			await select(browser, "reads the file");
			await browser.wait(there(TOOLBAR));
			await browser.evaluate(`(() => { const late = setTimeout; globalThis.setTimeout = (run, ms, ...more) => late(run, ms === 300 ? 1e6 : ms, ...more); globalThis.again = () => { globalThis.setTimeout = late; }; })()`);
			await press(browser, "ArrowRight", "ctrl", "shift");
			await browser.wait(`getSelection().toString() === "reads the file twice"`);
		};
		await extended();
		await press(browser, "Tab");
		await press(browser, "Enter");
		await focused(browser, FIELD);
		assert.equal(await browser.evaluate(`[...CSS.highlights.get("firstpick-cite")][0].toString()`), "reads the file twice");
		await press(browser, "Enter");
		await browser.wait(there(CHIP));
		assert.equal(await draft(browser), "[reads the file twice] ");
		await browser.evaluate("again()");
		await extended();
		await press(browser, "Tab");
		await press(browser, "ArrowRight");
		await press(browser, "Enter");
		await browser.wait(there(`[data-subagents-pane] ${CHIP}`));
		assert.equal(await draft(browser, "[data-subagents-pane]"), "[reads the file twice] ");
		noErrors(w);
	});

	it("stays away from the reader's own message, the composer and a selection over two answers", async () => {
		const w = await chat({ turns: 2 });
		const { browser } = w;
		await select(browser, "nightly import", "[data-row-key]");
		await stays(browser, "in one's own message");
		const [from, to] = [await spot(browser, "Raise the limit"), await spot(browser, "one place")];
		await dragOver(browser, { x: from.x1, y: from.y1 }, { x: to.x2, y: to.y2 });
		assert.match(await browser.evaluate<string>("getSelection().toString()"), /Raise the limit[^]*one place/);
		await stays(browser, "over two answers");
		await browser.click(PROMPT);
		await write(browser, "words of my own");
		await select(browser, "words of my", PROMPT);
		await stays(browser, "in the composer");
		noErrors(w);
	});

	it("says so when the selection is too long, or the message already has the mentions Pi reads", async () => {
		const w = await chat({ script: [`${"many words ".repeat(800)}\n\nshort`] });
		const { browser } = w;
		await browser.evaluate(`getSelection().selectAllChildren(document.querySelector("${ANSWERS} [data-transcript-markdown]"))`);
		await browser.wait(there("[data-cite-refused]"));
		assert.equal(await text(browser, TOOLBAR), "Too long to cite: select at most 8,000 characters.");
		assert.equal(await browser.evaluate(there("[data-cite]")), false);
		for (let n = 0; n < 19; n++) await cite(browser, "short");
		// A file on its way is a mention once it landed.
		const upload = await uploading(browser);
		await select(browser, "short");
		await browser.wait(there("[data-cite-refused]"));
		assert.match(await text(browser, TOOLBAR), /^Pi reads 20 mentions per message[^]*Ask in side chat$/);
		assert.ok(await browser.evaluate(there("[data-upload=uploading]")), "still on its way");
		await upload.finish();
		noErrors(w);
	});
});

describe("the comment", { skip: BROWSER_SKIP }, () => {
	it("is saved with Enter, starts a line with Shift+Enter, and shows on the chip in place of the text", async () => {
		const w = await chat();
		const { browser } = w;
		await select(browser, "reads the file twice");
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").placeholder`), "Add an optional comment...");
		assert.equal(await browser.evaluate(`[...CSS.highlights.get("firstpick-cite")][0].toString()`), "reads the file twice");
		await write(browser, "Why");
		await press(browser, "Enter", "shift");
		await write(browser, "twice?");
		assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").value`), "Why\ntwice?");
		await browser.click("[data-cite-save]");
		await focused(browser, PROMPT);
		assert.equal(await browser.evaluate(`CSS.highlights.has("firstpick-cite")`), false);
		assert.equal(await draft(browser), "[Why twice?] ");
		assert.equal((await newest(w)).count, 1, "nothing was sent");
		await press(browser, "z", "ctrl");
		assert.equal(await draft(browser), "", "one undo takes it out");
		noErrors(w);
	});

	const LONG = "long ".repeat(801);
	const PARAGRAPH = `${ANSWERS} [data-transcript-markdown] p`;

	/** Opens the comment on a new citation of "twice" and writes `words`. */
	async function commenting(browser: Browser, words: string): Promise<void> {
		await select(browser, "twice");
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await write(browser, words);
	}

	it("cancelled, by its button or Escape, adds nothing and gives the focus back to the text", async () => {
		const w = await chat();
		const { browser } = w;
		for (const way of [() => browser.click("[data-cite-cancel]"), () => press(browser, "Escape")]) {
			await commenting(browser, "never mind");
			await way();
			await browser.wait(`!${there(COMMENT)}`);
			await focused(browser, PROMPT);
			assert.equal(await draft(browser), "");
		}
		noErrors(w);
	});

	it("left by a press or the focus elsewhere is dropped, also a long one, and the focus stays there", async () => {
		const w = await chat();
		const { browser } = w;
		const onPage = `!document.activeElement.matches("${PROMPT}, ${FIELD}")`;
		const ways = [
			[() => browser.click(PARAGRAPH), onPage],
			[() => browser.click(PROMPT), `document.activeElement.matches("${PROMPT}")`],
			[() => browser.evaluate(`document.querySelector("[data-command-menu-button]").focus()`), `document.activeElement.matches("[data-command-menu-button]")`],
		] as const;
		for (const words of ["never mind", LONG]) {
			for (const [way, there_] of ways) {
				await commenting(browser, words);
				await way();
				await browser.wait(`!${there(COMMENT)}`);
				await pause(200);
				assert.ok(await browser.evaluate(there_), "the focus stays where the person went");
				assert.equal(await draft(browser), "");
			}
		}
		await browser.click(PROMPT);
		await press(browser, "z", "ctrl");
		await press(browser, "z", "ctrl", "shift");
		assert.equal(await draft(browser), "", "nor was anything written and taken back");
		noErrors(w);
	});

	it("is dropped as the page goes back or on to another place", async () => {
		const w = await chat();
		const { browser } = w;
		const ways = [
			() => browser.back(),
			() => browser.evaluate(`document.querySelector("[data-coding-pi-mark]").click()`),
		];
		for (const way of ways) {
			// A step to go back from.
			await browser.click("[data-coding-pi-settings]");
			await browser.wait(`!location.pathname.includes("${w.session}") || location.href.includes("settings")`);
			await show(w);
			await browser.wait(there(PROMPT));
			await commenting(browser, "never mind");
			await way();
			await browser.wait(`!${there(COMMENT)}`);
			await show(w);
			await browser.wait(there(PROMPT));
			assert.equal(await draft(browser), "");
		}
		noErrors(w);
	});

	it("stays over a scroll, the transcript's own too, and while the window or the tab is another's", async () => {
		const w = await chat({ viewport: { ...DESKTOP, height: 420 }, turns: 2 });
		const { browser } = w;
		await select(browser, "The limit is in one place");
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await write(browser, "still writing");
		const kept = async (when: string) => {
			assert.equal(await browser.evaluate(`document.querySelector("${FIELD}")?.value`), "still writing", when);
			assert.ok(await browser.evaluate(`document.activeElement === document.querySelector("${FIELD}")`), `${when}: the focus`);
		};
		const { x, y } = await browser.box(ANSWERS);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x: x + 300, y: Math.max(y, 100), deltaX: 0, deltaY: -60 });
		await pause(500);
		await kept("after a wheel");
		await browser.evaluate(`(() => { let e = document.querySelector("${ANSWERS}"); while (e.scrollHeight <= e.clientHeight || getComputedStyle(e).overflowY === "visible") e = e.parentElement; e.scrollTop = e.scrollHeight; })()`);
		await pause(500);
		await kept("after the transcript's own scroll");

		// Another tab in front, the test's stand-in for a focused window off: the browser itself takes the focus away.
		await browser.evaluate(`(() => { globalThis.went = []; for (const type of ["blur", "focus"]) window.addEventListener(type, (e) => { if (e.target === window) went.push(type + " " + e.isTrusted); }); document.addEventListener("visibilitychange", () => went.push(document.visibilityState)); })()`);
		await browser.call("Emulation.setFocusEmulationEnabled", { enabled: false });
		await browser.call("Target.createTarget", { url: "about:blank", browserContextId: browser.context });
		await browser.wait(`!document.hasFocus() && document.visibilityState === "hidden"`);
		await pause(500);
		await kept("while another tab shows");
		await browser.call("Page.bringToFront");
		await browser.call("Emulation.setFocusEmulationEnabled", { enabled: true });
		await browser.wait(`document.hasFocus() && document.visibilityState === "visible"`);
		assert.deepEqual(await browser.evaluate("went"), ["blur true", "hidden", "visible", "focus true"]);
		await kept("back again");
		await write(browser, "!");
		await press(browser, "Enter");
		await browser.wait(there(CHIP));
		assert.equal(await draft(browser), "[still writing!] ");
		noErrors(w);
	});

	it("isn't written nor sent past the mentions Pi reads, counted anew as it is saved; one already there still is", async () => {
		const w = await chat();
		const { browser } = w;
		for (let n = 0; n < 19; n++) await cite(browser, "twice");
		await commenting(browser, "one too many");
		// The twentieth comes while the comment is open.
		const upload = await uploading(browser);
		const chips = `document.querySelectorAll("${PROMPT} [data-chip-id]").length`;
		assert.equal(await browser.evaluate(chips), 20);
		for (const held of [[], ["ctrl"]] as const) {
			await press(browser, "Enter", ...held);
			await browser.wait(there(`${COMMENT} [role=alert]`));
			assert.match(await text(browser, `${COMMENT} [role=alert]`), /^Pi reads 20 mentions per message/);
			assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").value`), "one too many");
			assert.equal(await browser.evaluate(chips), 20);
		}
		await upload.finish();
		assert.equal((await newest(w)).count, 1);
		await press(browser, "Escape");
		await browser.wait(`!${there(COMMENT)}`);
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, "mine");
		await press(browser, "Enter", "ctrl");
		await eventually(async () => (await newest(w)).count === 2);
		const { cited } = await newest(w);
		assert.equal(cited.length, 20);
		assert.deepEqual(cited[0], { text: "twice", comment: "mine" });
		noErrors(w);
	});

	it("too long can't be saved nor sent, and says so", async () => {
		const w = await chat();
		const { browser } = w;
		await commenting(browser, LONG);
		await browser.wait(there(`${COMMENT} [role=alert]`));
		assert.equal(await text(browser, `${COMMENT} [role=alert]`), "A comment can have at most 4,000 characters.");
		await press(browser, "Enter");
		await press(browser, "Enter", "ctrl");
		await pause(300);
		assert.ok(await browser.evaluate(there(FIELD)));
		assert.deepEqual(
			await browser.evaluate(`["save", "send"].map((name) => document.querySelector("[data-cite-" + name + "]").disabled)`),
			[true, true],
		);
		assert.equal(await draft(browser), "");
		assert.equal((await newest(w)).count, 1);
		noErrors(w);
	});

	it("takes 4,000 emoji, as many characters as it says", async () => {
		const w = await chat();
		const { browser } = w;
		await commenting(browser, "🧪".repeat(4_001));
		await browser.wait(there(`${COMMENT} [role=alert]`));
		await press(browser, "Backspace");
		await browser.wait(`document.querySelector("${FIELD}").value === "🧪".repeat(4_000)`);
		assert.equal(await browser.evaluate(there(`${COMMENT} [role=alert]`)), false);
		await press(browser, "Enter", "ctrl");
		await eventually(async () => (await newest(w)).count === 2);
		assert.deepEqual(await newest(w).then(({ cited, outcomes }) => [cited, outcomes]), [
			[{ text: "twice", comment: "🧪".repeat(4_000) }],
			["expanded"],
		]);
		noErrors(w);
	});

	it("goes out with the whole draft on Ctrl+Enter, once, also with the keys held", async () => {
		const w = await chat();
		const { browser } = w;
		await browser.click(PROMPT);
		await write(browser, "Before.");
		await select(browser, "twice");
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await write(browser, "Why <twice>?");
		const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 2 };
		for (let n = 0; n < 4; n++) await browser.call("Input.dispatchKeyEvent", { type: "keyDown", text: "\r", autoRepeat: n > 0, ...key });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
		await eventually(async () => (await newest(w)).count > 1);
		await browser.wait(`document.querySelectorAll("${ANSWERS} time").length === 2`);
		await pause(500);
		assert.deepEqual(await newest(w), {
			count: 2,
			said: "Before. @“twice” ",
			cited: [{ text: "twice", comment: "Why <twice>?" }],
			outcomes: ["expanded"],
		});
		assert.equal(await draft(browser), "");
		await focused(browser, PROMPT);
		noErrors(w);
	});
});

describe("the chip in the draft", { skip: BROWSER_SKIP }, () => {
	/** `Hello [@pi] and [twice] then [Second]!`, the caret after `and `. */
	async function drafted(w: World): Promise<void> {
		const { browser } = w;
		await browser.click(PROMPT);
		await write(browser, "Hello ");
		await write(browser, "@pi");
		await browser.wait(there(`${PROMPT}[data-popup-open]`));
		await write(browser, " ");
		await browser.wait(there(`${PROMPT} [data-chip-id]`));
		await write(browser, "and ");
		await cite(browser, "twice");
		await write(browser, "then ");
		await cite(browser, "twice", "Second");
		await press(browser, "Backspace");
		await write(browser, "!");
		assert.match(await draft(browser), /^Hello \[@?pi\] and \[twice\] then \[Second\]!$/);
	}

	it("is edited in place by its pencil, one undo step, the rest of the draft and the caret as they were", async () => {
		const w = await chat();
		const { browser } = w;
		await drafted(w);
		const before = await draft(browser);
		const ids = () => browser.evaluate<string[]>(`[...document.querySelectorAll("${PROMPT} [data-chip-id]")].map((chip) => chip.dataset.chipId)`);
		const chips = await ids();
		// The caret into "and ", away from either citation.
		await browser.evaluate(`(() => { const node = [...document.querySelector("${PROMPT}").childNodes].find((n) => n instanceof Text && n.data.includes("and")); getSelection().collapse(node, node.data.indexOf("and") + 3); })()`);
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").value`), "");
		await write(browser, "First");
		await press(browser, "Enter");
		await focused(browser, PROMPT);
		assert.equal(await draft(browser), before.replace("[twice]", "[First]"));
		assert.deepEqual(await ids(), chips, "the same chips");
		await write(browser, "|");
		assert.equal(await draft(browser), before.replace("[twice]", "[First]").replace("and ", "and| "), "the caret");
		await press(browser, "z", "ctrl");
		await press(browser, "z", "ctrl");
		assert.equal(await draft(browser), before, "one step for the comment");
		await press(browser, "z", "ctrl", "shift");
		assert.equal(await draft(browser), before.replace("[twice]", "[First]"));

		// The other one of the same words, by its keyboard, prefilled.
		await browser.evaluate(`document.querySelectorAll("${CHIP} [data-cite-edit]")[1].focus()`);
		await press(browser, "Enter");
		await focused(browser, FIELD);
		assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").value`), "Second");
		await write(browser, " thoughts");
		await press(browser, "Enter", "ctrl");
		await eventually(async () => (await newest(w)).count === 2);
		const sent = await newest(w);
		assert.equal(sent.said, "Hello @pi and @“twice” then @“twice”!");
		assert.deepEqual(sent.cited.slice(1), [
			{ text: "twice", comment: "First" },
			{ text: "twice", comment: "Second thoughts" },
		]);
		assert.equal(await draft(browser), "");
		noErrors(w);
	});

	it("is edited while a file beside it uploads, and the file lands where it was", async () => {
		const w = await chat();
		const { browser } = w;
		await cite(browser, "twice", "Why?");
		const upload = await uploading(browser);
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, " Tell me");
		assert.ok(await browser.evaluate(there("[data-upload=uploading]")), "still on its way");
		await press(browser, "Enter");
		await browser.wait(`!${there(COMMENT)}`);
		assert.match(await draft(browser), /^\[Why\? Tell me\] \[[^\]]*rows\.bin[^\]]*\]/);
		await upload.finish();
		assert.match(await draft(browser), /^\[Why\? Tell me\] \[[^\]]*rows[^\]]*\]/);
		assert.equal(await browser.evaluate(`document.querySelectorAll("${PROMPT} [data-chip-id]").length`), 2);
		noErrors(w);
	});

	it("keeps its comment when the edit is cancelled or left, and loses it when the comment is emptied", async () => {
		const w = await chat();
		const { browser } = w;
		await cite(browser, "twice", "Why?");
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, " Tell me");
		await press(browser, "Escape");
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), "[Why?] ");
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").value`), "Why?");
		await write(browser, " Tell me");
		await browser.click(`${ANSWERS} [data-transcript-markdown] p`);
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), "[Why?] ", "nor by a press elsewhere");
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await browser.evaluate(`document.querySelector("${FIELD}").select()`);
		await press(browser, "Backspace");
		await press(browser, "Enter");
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), "[twice] ");
		noErrors(w);
	});

	it("gives way to another chip's comment, and to its own pencil again, its words dropped", async () => {
		const w = await chat();
		const { browser } = w;
		await cite(browser, "twice", "One");
		await cite(browser, "header", "Two");
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, " more");
		const value = `document.querySelector("${FIELD}")?.value`;
		assert.equal(await browser.evaluate(value), "One more");
		// The popover may stand over the next chip: pressed by script.
		const pencil = (at: number) => browser.evaluate(`document.querySelectorAll("${CHIP} [data-cite-edit]")[${at}].click()`);
		await pencil(1);
		await browser.wait(`${value} === "Two"`);
		await focused(browser, FIELD);
		assert.equal(await draft(browser), "[One] [Two] ");
		await write(browser, " too");
		await pencil(1);
		await browser.wait(`${value} === "Two"`);
		await focused(browser, FIELD);
		await write(browser, "!");
		await press(browser, "Enter");
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), "[One] [Two!] ");
		noErrors(w);
	});

	it("that changed or went meanwhile is let be: nothing written, nothing sent, the words still there to copy", async () => {
		const w = await chat();
		const { browser } = w;
		await cite(browser, "twice", "One");
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, "!");
		await press(browser, "Enter");
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), "[One!] ");
		// The draft changed under the open comment, the focus staying in it, as another view of the same draft would.
		const undo = () =>
			browser.evaluate(`document.querySelector("${PROMPT}").dispatchEvent(new InputEvent("beforeinput", { inputType: "historyUndo", bubbles: true, cancelable: true }))`);
		const refusals = async (left: string) => {
			for (const held of [[], ["ctrl"]] as const) {
				await press(browser, "Enter", ...held);
				await browser.wait(there(`${COMMENT} [role=alert]`));
				assert.match(await text(browser, `${COMMENT} [role=alert]`), /^Nothing was saved: this citation left the message or changed/);
				assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").value`), "One! more");
				assert.equal(await draft(browser), left);
			}
		};
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, " more");
		await undo();
		await browser.wait(`document.querySelector("${CHIP}").innerText.trim() === "One"`);
		await refusals("[One] ");
		await undo();
		await browser.wait(`!${there(CHIP)}`);
		await refusals("");
		const box = await browser.box(COMMENT);
		assert.ok(box.y > 300, "it stays where the chip was");
		await pause(500);
		assert.equal((await newest(w)).count, 1);
		await press(browser, "Escape");
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), "");
		noErrors(w);
	});

	it("is there again after a reload, its comment still to edit", async () => {
		const w = await chat();
		const { browser } = w;
		await drafted(w);
		const before = await draft(browser);
		await browser.reload();
		await browser.wait(`document.querySelectorAll("${CHIP}").length === 2`);
		assert.equal(await draft(browser), before);
		await browser.wait(there(`${ANSWERS} time`));
		await pause(500);
		await browser.click(`${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await write(browser, "Later");
		await press(browser, "Enter");
		await browser.wait(`!${there(COMMENT)}`);
		assert.equal(await draft(browser), before.replace("[twice]", "[Later]"));
		noErrors(w);
	});
});

describe("the sent citation", { skip: BROWSER_SKIP }, () => {
	it("is a chip whose press shows the whole text and the comment, also when the session is read later", async () => {
		const w = await chat();
		const { browser } = w;
		const words = FIRST.split("\n")[0]!;
		await cite(browser, words, "Is\nthis so?");
		await press(browser, "Enter");
		const sent = "[data-cite-chip=transcript]";
		await browser.wait(there(sent));
		assert.equal((await text(browser, sent)).trim(), "Is this so?");
		await browser.wait(`document.querySelectorAll("${ANSWERS} time").length === 2`);
		await show(w);
		await browser.click(`button:has(> ${sent})`);
		await browser.wait(there("[data-cite-look]"));
		assert.equal(await text(browser, "[data-cite-look] blockquote"), words);
		assert.equal(await text(browser, "[data-cite-look] p"), "Is\nthis so?");
		await press(browser, "Escape");
		await browser.wait(`!${there("[data-cite-look]")}`);
		await focused(browser, `button:has(> ${sent})`);
		noErrors(w);
	});
});

describe("the side chat", { skip: BROWSER_SKIP }, () => {
	const PANE = "[data-subagents-pane]";

	it("opens beside the chat with the citation in its composer; nothing is sent, the chat and its draft untouched", async () => {
		const w = await chat();
		const { browser } = w;
		await browser.click(PROMPT);
		await write(browser, "half a thought");
		const before = await w.transcript();
		await select(browser, "reads the file twice");
		await browser.wait(there("[data-cite-ask]"));
		// Two quick presses open one.
		await browser.evaluate(`(() => { const ask = document.querySelector("[data-cite-ask]"); ask.click(); ask.click(); })()`);
		await browser.wait(there(`${PANE} ${CHIP}`));
		await focused(browser, `${PANE} ${PROMPT}`);
		assert.equal(await draft(browser, PANE), "[reads the file twice] ");
		assert.equal(await draft(browser), "half a thought");
		await pause(1500);
		const [side, ...others] = await w.subagents();
		assert.equal(others.length, 0);
		assert.deepEqual([side!.name, side!.run.kind, side!.forked], ["Side chat", "idle", true]);
		assert.deepEqual(await w.transcript(), before);
		assert.deepEqual(await w.transcript(side!.conversation), before);

		await write(browser, "Is that slow?");
		await press(browser, "Enter");
		await eventually(async () => (await w.transcript(side!.conversation)).at(-1)?.text === LATER);
		assert.deepEqual((await newest(w, side!.conversation)).cited, [{ text: "reads the file twice" }]);
		await pause(1000);
		assert.deepEqual(await w.transcript(), before, "no answer is reported to the main agent");
		assert.equal(await draft(browser), "half a thought");
		noErrors(w);
	});

	it("has answers to cite of its own, into its own composer", async () => {
		const w = await chat();
		const { browser } = w;
		await select(browser, "twice");
		await browser.click("[data-cite-ask]");
		await browser.wait(there(`${PANE} ${CHIP}`));
		await browser.wait(there(`${PANE} ${ANSWERS} time`));
		await pause(800);
		await browser.evaluate(`document.addEventListener("copy", () => { globalThis.asked = (globalThis.asked ?? 0) + 1; }, true)`);
		await select(browser, "Raise the limit", `${PANE} ${ANSWERS}`);
		await browser.wait(there(TOOLBAR));
		assert.equal(await browser.evaluate("asked"), 1, "the other view's composer reads no text");
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		await press(browser, "Enter");
		await focused(browser, `${PANE} ${PROMPT}`);
		assert.equal(await draft(browser, PANE), "[twice] [Raise the limit] ");
		assert.equal(await draft(browser), "");
		noErrors(w);
	});

	it("whose draft is full already takes the citation as soon as there is room, never past what Pi reads", async () => {
		const w = await chat();
		const { browser } = w;
		for (let n = 0; n < 20; n++) await cite(browser, "twice");
		// The same draft stored for each conversation the side chat may be.
		await browser.evaluate(`(() => {
			const [key, value] = Object.entries(localStorage).find(([key]) => key.includes("${w.session}/1"));
			for (let n = 2; n < 100; n++) localStorage.setItem(key.replace("${w.session}/1", "${w.session}/" + n), value);
		})()`);
		await select(browser, "Raise the limit");
		await browser.wait(there("[data-cite-ask]"));
		await browser.click("[data-cite-ask]");
		const chips = `document.querySelectorAll("${PANE} ${CHIP}").length`;
		await browser.wait(`${chips} >= 20`);
		await pause(500);
		assert.equal(await browser.evaluate(chips), 20);
		assert.ok(!(await draft(browser, PANE)).includes("Raise"));
		await browser.click(`${PANE} ${PROMPT}`);
		await press(browser, "End", "ctrl");
		await press(browser, "Backspace");
		await press(browser, "Backspace");
		await browser.wait(`document.querySelector("${PANE} ${PROMPT}").innerText.includes("Raise the limit")`);
		assert.equal(await browser.evaluate(chips), 20);
		noErrors(w);
	});

	it("that can't be opened says why at the selection, which can still be cited", async () => {
		const w = await chat();
		const { browser } = w;
		await w.withdrawModel();
		// Pi says so above the composer, which moves the transcript.
		await browser.wait(there("[data-composer-state]"));
		await pause(500);
		await select(browser, "twice");
		await browser.click("[data-cite-ask]");
		await browser.wait(there("[data-cite-error]"));
		assert.equal(await text(browser, "[data-cite-error]"), "This model isn't offered to this session.");
		assert.equal((await w.subagents()).length, 0);
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		assert.deepEqual(browser.errors, []);
	});

	it("isn't offered to a Participant, who cites; a Viewer, without a composer, gets no toolbar", async () => {
		const w = await chat({ role: "participant" });
		await select(w.browser, "twice");
		await w.browser.wait(there(TOOLBAR));
		await pause(1000);
		assert.equal(await text(w.browser, TOOLBAR), "Cite");
		noErrors(w);
		await w.page.close(ctx);
		const v = await chat({ role: "viewer" });
		assert.equal(await v.browser.evaluate(there(PROMPT)), false);
		await select(v.browser, "twice");
		assert.equal(await v.browser.evaluate("getSelection().toString()"), "twice");
		await stays(v.browser, "for a Viewer");
		noErrors(v);
	});
});

describe("in German", { skip: BROWSER_SKIP }, () => {
	it("says all of it in German, and names the side chat so", async () => {
		const w = await chat({ language: "de" });
		const { browser } = w;
		await select(browser, "twice");
		await browser.wait(there("[data-cite-ask]"));
		assert.deepEqual((await text(browser, TOOLBAR)).split(/\s*\n\s*/), ["Zitieren", "Im Nebenchat fragen"]);
		await browser.click("[data-cite]");
		await focused(browser, FIELD);
		assert.equal(await browser.evaluate(`document.querySelector("${FIELD}").placeholder`), "Kommentar hinzufügen (optional) ...");
		assert.deepEqual(
			await browser.evaluate(`[...document.querySelectorAll("${COMMENT} button")].map((button) => button.firstChild.textContent)`),
			["Abbrechen", "Speichern", "Senden"],
		);
		await write(browser, "Warum?");
		await press(browser, "Enter");
		await browser.wait(there(CHIP));
		assert.equal(
			await browser.evaluate(`document.querySelector("${CHIP} [data-cite-edit]").getAttribute("aria-label")`),
			"Kommentar bearbeiten: Warum?",
		);
		await select(browser, "twice");
		await browser.click("[data-cite-ask]");
		await browser.wait(there(`[data-subagents-pane] ${CHIP}`));
		assert.equal((await w.subagents())[0]!.name, "Nebenchat");
		noErrors(w);
	});
});

describe("on a phone", { skip: BROWSER_SKIP }, () => {
	const touch = async (browser: Browser, type: "touchStart" | "touchEnd", points: readonly { x: number; y: number }[]) =>
		browser.call("Input.dispatchTouchEvent", { type, touchPoints: points });
	const tap = async (browser: Browser, selector: string) => {
		await browser.settled(selector);
		const { x, y, width, height } = await browser.box(selector);
		await touch(browser, "touchStart", [{ x: x + width / 2, y: y + height / 2 }]);
		await touch(browser, "touchEnd", []);
	};

	it("shows the toolbar below a word held, cites, edits at the chip and opens the side chat", async () => {
		const w = await chat({ viewport: PHONE });
		const { browser } = w;
		const at = await spot(browser, "importer");
		const word = { x: (at.x1 + at.x2) / 2, y: at.y1 };
		// Headless Chromium selects nothing at a long press: the word is selected for it while the finger is down.
		const hold = async () => {
			await touch(browser, "touchStart", [word]);
			await browser.evaluate(`(() => { const { offsetNode, offset } = document.caretPositionFromPoint(${word.x}, ${word.y}); getSelection().collapse(offsetNode, offset); getSelection().modify("move", "backward", "word"); getSelection().modify("extend", "forward", "word"); })()`);
			assert.equal(await shown(browser), false, "while the finger is down");
			await touch(browser, "touchEnd", []);
			await browser.wait(there(TOOLBAR));
		};
		await hold();
		assert.equal(await browser.evaluate("getSelection().toString()"), "importer");
		const box = await browser.box(TOOLBAR);
		assert.ok(box.y >= at.y2 + 30, "below the word and its handles");
		assert.ok(box.x >= 8 && box.x + box.width <= PHONE.width - 8 && box.height >= 40, JSON.stringify(box));
		await tap(browser, "[data-cite]");
		await focused(browser, FIELD);
		const popup = await browser.box(COMMENT);
		assert.ok(popup.x >= 0 && popup.x + popup.width <= PHONE.width);
		await write(browser, "Which one?");
		await tap(browser, "[data-cite-save]");
		await browser.wait(there(CHIP));
		assert.equal(await draft(browser), "[Which one?] ");
		await browser.wait(`!${there(COMMENT)}`);
		await tap(browser, `${CHIP} [data-cite-edit]`);
		await focused(browser, FIELD);
		await tap(browser, "[data-cite-cancel]");
		await browser.wait(`!${there(COMMENT)}`);

		await hold();
		await tap(browser, "[data-cite-ask]");
		await browser.wait(there(`[data-subagents-pane] ${CHIP}`));
		assert.equal(await draft(browser, "[data-subagents-pane]"), "[importer] ");
		assert.ok(await browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		noErrors(w);
	});
});
