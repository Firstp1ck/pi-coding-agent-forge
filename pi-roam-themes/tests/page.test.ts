// The settings and the page's look in a real browser.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as ctx,
	type PiRoamPrincipal,
	type Reference,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, person } from "@earendil-works/pi-roam/v1/testing";
import { REMEMBERED } from "../src/head.ts";
import { Mine, MOST_THEMES } from "../src/own.ts";
import { PALETTES } from "../src/palettes.ts";
import { writePiTheme } from "../src/pi-theme.ts";
import { SETTINGS, world } from "./world.ts";

let w: Awaited<ReturnType<typeof world>>;
const evaluate = <T>(expression: string) => w.page.browser.evaluate<T>(expression);
const wait = (expression: string) => w.page.browser.wait(`!!(${expression})`);
const labeled = (label: string) => `document.querySelector('[aria-label="${label}"]')`;
const press = async (button: string) => {
	await wait(`${button} && !${button}.disabled`);
	await evaluate(`void ${button}.click()`);
};
const named = (text: string) =>
	`[...document.querySelectorAll("button")].find((each) => each.innerText.trim() === ${JSON.stringify(text)})`;
/** Writes into a field as a person does, so React sees it. */
const type = (field: string, value: string) =>
	evaluate(`(() => {
		const field = ${field};
		const at = field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
		Object.getOwnPropertyDescriptor(at.prototype, "value").set.call(field, ${JSON.stringify(value)});
		field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
	})()`);
/** Leaves a field, which stores what was typed. */
const leave = (field: string) => evaluate(`void ${field}.dispatchEvent(new FocusEvent("focusout", { bubbles: true }))`);
const variable = (name: string) => `getComputedStyle(document.documentElement).getPropertyValue("--semantic-${name}")`;
const canvasIs = (color: string) => wait(`${variable("color-background-canvas")} === "${color}"`);
const kept = (part: string) => wait(`localStorage.getItem("${REMEMBERED}")?.includes(${JSON.stringify(part)})`);
const canvas = (id: string) => PALETTES.find((theme) => theme.id === id)!.colors.canvas;
const card = (name: string) => `document.querySelector('[data-theme-card="${name}"]')`;

/** What another page or browser of `as` does. */
async function elsewhere<T>(
	call: (mine: Reference<typeof Mine>, own: Ctx<PiRoamPrincipal>) => Promise<T>,
	as: PiRoamPrincipal = w.page.as,
): Promise<T> {
	const client = await w.page.server.client(as, ctx);
	try {
		return await client.root(async (own) => call(await own.get(Mine, {}), own), ctx);
	} finally {
		await client.close(ctx);
	}
}
/** The person's own themes as the server has them. */
const stored = () =>
	elsewhere(async (mine) => {
		while (mine.own.value === undefined) await new Promise((done) => setTimeout(done, 20));
		return mine.own.value;
	});
const made = (name: string, from = "dracula") => {
	const { mode, colors } = PALETTES.find(({ id }) => id === from)!;
	return { id: uuidv7(), name, mode, colors };
};

before(async () => {
	w = await world({ viewport: DESKTOP, colorScheme: "dark" });
	await w.page.open(SETTINGS);
	await wait(`document.querySelector("[data-appearance]")`);
});
after(() => w.close());

const add = (name: string, text: string) =>
	evaluate(`(() => {
		const files = new DataTransfer();
		files.items.add(new File([${JSON.stringify(text)}], ${JSON.stringify(name)}, { type: "application/json" }));
		const input = document.querySelector("[data-theme-files]");
		input.files = files.files;
		input.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);

it("starts in Pi Roam's own look, with nothing set", async () => {
	assert.equal(await evaluate(`localStorage.getItem("${REMEMBERED}")`), null);
	await wait(`${labeled("Use Pi Roam in dark mode")}.getAttribute("aria-pressed") === "true"`);
});

it("takes one theme for dark and another for light, and the color scheme says which shows", async () => {
	await press(labeled("Use Tokyo Night in dark mode"));
	await canvasIs(canvas("tokyo-night"));
	await press(labeled("Use Catppuccin in light mode"));
	await kept(canvas("catppuccin-latte"));
	await canvasIs(canvas("tokyo-night"));
	await press(`document.querySelector('[data-scheme="light"]')`);
	await canvasIs(canvas("catppuccin-latte"));
	await wait(`document.querySelector('meta[name="theme-color"]').content === "${canvas("catppuccin-latte")}"`);
	await press(`document.querySelector('[data-scheme="dark"]')`);
	await canvasIs(canvas("tokyo-night"));
});

it("takes both sides of a pair by its name", async () => {
	await press(labeled("Use Gruvbox"));
	await canvasIs(canvas("gruvbox-dark"));
	await kept(canvas("gruvbox-light"));
	await wait(`${labeled("Use Gruvbox")}.getAttribute("aria-pressed") === "true"`);
});

it("draws the theme from the first frame of a reload", async () => {
	const { identifier } = (await w.page.browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `(function first() {
			if (document.body === null) return requestAnimationFrame(first);
			window.firstCanvas = ${variable("color-background-canvas")};
		})()`,
	})) as { identifier: string };
	await w.page.open(SETTINGS);
	await wait(`document.querySelector("[data-appearance]")`);
	assert.equal(await evaluate("window.firstCanvas"), canvas("gruvbox-dark"));
	await canvasIs(canvas("gruvbox-dark"));
	assert.equal(await evaluate("document.adoptedStyleSheets.length"), 1);
	await w.page.browser.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
});

it("offers nothing to change before it knows what the person has", async () => {
	// Pressed the moment it is there, the other mode's theme and the person's own must survive.
	await w.page.open(SETTINGS);
	await press(labeled("Use Dracula in dark mode"));
	await canvasIs(canvas("dracula"));
	await wait(`${labeled("Use Dracula in dark mode")}.getAttribute("aria-pressed") === "true"`);
	await kept(canvas("gruvbox-light"));
	await kept(canvas("dracula"));
	assert.equal(await evaluate(`document.querySelector("[data-error-line]")`), null);
});

it("has open terminals look at the page's colors again", async () => {
	await evaluate(`(() => {
		window.looks = 0;
		new MutationObserver(() => window.looks++).observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["data-color-scheme"],
		});
	})()`);
	await press(labeled("Use Nord in dark mode"));
	await canvasIs(canvas("nord"));
	await wait("window.looks > 0");
	assert.equal(await evaluate("document.documentElement.dataset.colorScheme"), "dark");
});

it("changes contrast and fonts, and gives Pi Roam's own back", async () => {
	const before = await evaluate<string>(variable("color-text-secondary"));
	await type(labeled("Contrast"), "150");
	await wait(`${variable("color-text-secondary")} !== "${before}"`);
	await press(labeled("Reset Contrast"));
	await wait(`${variable("color-text-secondary")} === "${before}"`);
	const own = await evaluate<string>(variable("font-family-ui"));
	await type(labeled("Interface font"), "JetBrains Mono");
	await leave(labeled("Interface font"));
	await type(labeled("Size of monospace text"), "18");
	await wait(`${variable("font-family-ui")}.startsWith('"JetBrains Mono"')`);
	await wait(`getComputedStyle(document.querySelector("[data-appearance] pre")).fontSize === "18px"`);
	await kept("JetBrains Mono");
	await press(labeled("Reset Interface font"));
	await press(labeled("Reset Monospace font"));
	await wait(`${variable("font-family-ui")} === ${JSON.stringify(own)}`);
});

it("stores a slider as it is let go, so a reload right after keeps it", async () => {
	await type(labeled("Contrast"), "140");
	await leave(labeled("Contrast"));
	await w.page.open(SETTINGS);
	await wait(`${labeled("Contrast")}?.value === "140"`);
	await press(labeled("Reset Contrast"));
	await wait(`${labeled("Reset Contrast")} === null`);
});

it("leaves alone what another page changed while a slider moved", async () => {
	await type(labeled("Contrast"), "120");
	await elsewhere((mine, own) => mine.change!({ dark: "dracula", light: "solarized-light" }, own));
	await canvasIs(canvas("dracula"));
	await leave(labeled("Contrast"));
	await w.page.open(SETTINGS);
	await wait(`${labeled("Contrast")}?.value === "120"`);
	await canvasIs(canvas("dracula"));
	await wait(`${labeled("Use Solarized in light mode")}.getAttribute("aria-pressed") === "true"`);
	await elsewhere((mine, own) => mine.change!({ dark: "nord", contrast: 100 }, own));
	await canvasIs(canvas("nord"));
});

it("keeps a theme saved while a file is still being read", async () => {
	await evaluate(`(() => {
		const text = File.prototype.text;
		File.prototype.text = function () {
			return new Promise((done) => { window.release = done; }).then(() => {
				File.prototype.text = text;
				return text.call(this);
			});
		};
	})()`);
	await add("slow.json", writePiTheme(made("Slow file")));
	await wait("window.release");
	await elsewhere((mine, own) => mine.keep!({ themes: [made("Meanwhile")], look: {} }, own));
	await wait(card("Meanwhile"));
	await evaluate("window.release()");
	await wait(card("Slow file"));
	await w.page.open(SETTINGS);
	await wait(`${card("Slow file")} && ${card("Meanwhile")}`);
	// Four buttons, and the whole name.
	const { width } = await w.page.browser.box('[data-theme-card="Meanwhile"] [aria-label="Use Meanwhile"]');
	assert.ok(width > 80, `${width}`);
	for (const name of ["Slow file", "Meanwhile"]) {
		await press(labeled(`Remove ${name}`));
		await press(named("Remove"));
		await wait(`${card(name)} === null`);
	}
	await press(labeled("Use Nord in dark mode"));
	await canvasIs(canvas("nord"));
});

it("keeps both of two files added at once", async () => {
	await evaluate(`(() => {
		const text = File.prototype.text;
		window.reads = [];
		File.prototype.text = function () {
			return new Promise((done) => window.reads.push(done)).then(() => text.call(this));
		};
		window.readsBack = () => { File.prototype.text = text; };
	})()`);
	await add("first.json", writePiTheme(made("First file")));
	await wait("window.reads.length === 1");
	await add("second.json", writePiTheme(made("Second file")));
	await wait("window.reads.length === 2");
	await evaluate("window.reads[1]()");
	await evaluate("window.reads[0]()");
	await wait(`${card("First file")} && ${card("Second file")}`);
	await evaluate("window.readsBack()");
	await elsewhere(async (mine, own) => {
		for (const { id } of await stored()) await mine.remove!({ id }, own);
		await mine.change!({ dark: "nord" }, own);
	});
	await wait(`${card("First file")} === null && ${card("Second file")} === null`);
	await canvasIs(canvas("nord"));
});

it("moves a theme to the other mode without touching what was chosen there since", async () => {
	const theme = made("Mover");
	const light = { ...theme, mode: "light" as const, colors: made("x", "gruvbox-light").colors };
	await elsewhere(async (mine, own) => {
		await mine.keep!({ themes: [theme], look: { dark: theme.id } }, own);
		await mine.keep!({ themes: [light], look: {} }, own);
	});
	// It was the dark theme: nothing takes its place.
	await wait(`${labeled("Use Pi Roam in dark mode")}.getAttribute("aria-pressed") === "true"`);
	await elsewhere(async (mine, own) => {
		await mine.keep!({ themes: [theme], look: { dark: theme.id } }, own);
		await mine.change!({ dark: "nord" }, own);
		await mine.keep!({ themes: [light], look: { light: theme.id } }, own);
	});
	await wait(`${labeled("Use Mover in light mode")}?.getAttribute("aria-pressed") === "true"`);
	await canvasIs(canvas("nord"));
	await elsewhere((mine, own) => mine.remove!({ id: theme.id }, own));
	await wait(`${card("Mover")} === null`);
});

it("closes no other editor as an earlier save ends", async () => {
	await press(labeled("Duplicate Dracula"));
	await type(`document.querySelector("[data-theme-editor] input[required]")`, "Slow save");
	await evaluate(`(() => {
		const { send } = WebSocket.prototype;
		const held = [];
		WebSocket.prototype.send = function (data) { held.push([this, data]); };
		window.sendAgain = () => {
			WebSocket.prototype.send = send;
			for (const [socket, data] of held) send.call(socket, data);
		};
	})()`);
	await press(named("Save theme"));
	await press(named("Cancel"));
	await press(labeled("Duplicate Nord"));
	await type(`document.querySelector("[data-theme-editor] input[required]")`, "Being made");
	await evaluate("window.sendAgain()");
	while (!(await stored()).some(({ name }) => name === "Slow save")) await new Promise((done) => setTimeout(done, 50));
	await new Promise((done) => setTimeout(done, 300));
	assert.equal(await evaluate(`document.querySelector("[data-theme-editor] input[required]")?.value`), "Being made");
	await press(named("Cancel"));
	await press(labeled("Remove Slow save"));
	await press(named("Remove"));
	await wait(`${card("Slow save")} === null`);
	await press(labeled("Use Nord in dark mode"));
	await canvasIs(canvas("nord"));
});

it("outlines its fields so they can be seen", async () => {
	const ratio = await evaluate<number>(`(() => {
		const field = getComputedStyle(${labeled("Interface font")});
		const light = (color) => {
			const paint = document.createElement("canvas").getContext("2d");
			paint.fillStyle = color;
			paint.fillRect(0, 0, 1, 1);
			const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((part) =>
				part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4);
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const [low, high] = [light(field.borderTopColor), light(field.backgroundColor)].sort((a, b) => a - b);
		return (high + 0.05) / (low + 0.05);
	})()`);
	assert.ok(ratio >= 2.99, String(ratio));
});

it("keeps to its person, to its limit and to themes of the right mode", async () => {
	const other = await person(w.page.server, { name: "Vic" }, ctx);
	const theme = made("Vic only");
	await elsewhere(async (mine, own) => {
		await mine.keep!({ themes: [theme], look: { dark: theme.id } }, own);
		await assert.rejects(async () => mine.keep!({ themes: [{ ...made("Wrong"), mode: "light" }], look: {} }, own));
		await assert.rejects(async () =>
			mine.keep!({ themes: Array.from({ length: MOST_THEMES }, () => made("Many")), look: {} }, own),
		);
	}, other);
	await w.page.open(SETTINGS);
	await wait(card("Nord"));
	assert.equal(await evaluate(`${card("Vic only")} === null`), true);
	await canvasIs(canvas("nord"));
});

it("previews a theme for the other mode in its own colors, and takes short color codes", async () => {
	await press(named("Create theme"));
	await wait(`document.querySelector("[data-theme-editor]")`);
	// A light background makes it a theme for light mode; the page stays in its dark one.
	await type(labeled("Background, color code"), "#fed");
	await leave(labeled("Background, color code"));
	await wait(`document.querySelector("[data-theme-editor]").innerText.includes("isn't in this mode now")`);
	await canvasIs(canvas("nord"));
	await type(labeled("Comment, color code"), "#a00000");
	assert.equal(await evaluate(`${labeled("Background, color code")}.value`), "#ffeedd");
	await wait(
		`getComputedStyle(document.querySelector("[data-theme-editor] [data-role=comment]")).color === "rgb(160, 0, 0)"`,
	);
	await press(named("Cancel"));
});

it("shows a theme while it is made, and forgets it if it isn't saved", async () => {
	await press(named("Create theme"));
	await wait(`document.querySelector("[data-theme-editor]")`);
	await type(labeled("Background, color code"), "#102030");
	await canvasIs("#102030");
	await press(named("Cancel"));
	await canvasIs(canvas("nord"));
	assert.equal(await evaluate(`localStorage.getItem("${REMEMBERED}").includes("#102030")`), false);
});

const code = (role: string) => labeled(`${role}, color code`);
const pick = (mode: string) =>
	`[...document.querySelectorAll("[data-theme-editor] [aria-pressed]")].find((each) => each.innerText.trim() === "${mode}")`;

it("keeps the colors of a draft through a look at the other mode", async () => {
	const write = async (role: string, color: string) => {
		await type(code(role), color);
		await leave(code(role));
	};
	await press(labeled("Duplicate Dracula"));
	await wait(code("Keyword"));
	await write("Background", "#223355");
	await write("Keyword", "#fedcba");
	await press(pick("Light"));
	await wait(`${code("Background")}.value === "#fcfcfc"`);
	await write("Keyword", "#123456");
	await press(pick("Dark"));
	await wait(`${code("Background")}.value !== "#fcfcfc"`);
	const both = `[${code("Background")}.value, ${code("Keyword")}.value].join()`;
	assert.equal(await evaluate(both), "#223355,#fedcba");
	await press(pick("Light"));
	await wait(`${code("Background")}.value !== "#223355"`);
	assert.equal(await evaluate(both), "#fcfcfc,#123456");
	await press(named("Cancel"));
});

it("saves no theme with a color code that is none, and says which", async () => {
	const before = await stored();
	await press(labeled("Duplicate Dracula"));
	await wait(code("Keyword"));
	await type(code("Keyword"), "#123");
	await type(code("Keyword"), "#12345");
	await leave(code("Keyword"));
	await press(named("Save theme"));
	await wait(`document.querySelector("[data-error-line]") || !document.querySelector("[data-theme-editor]")`);
	assert.match(
		await evaluate(`document.querySelector("[data-error-line]")?.innerText ?? "saved"`),
		/^Keyword has no valid color code/,
	);
	// It was in the closed part, and waits there as it was typed.
	assert.equal(await evaluate(`document.activeElement === ${code("Keyword")} && ${code("Keyword")}.value`), "#12345");
	assert.deepEqual(await stored(), before);
	await type(code("Keyword"), "#123456");
	await wait(`document.querySelector("[data-error-line]") === null`);
	await type(`document.querySelector("[data-theme-editor] input[required]")`, "Right code");
	await press(named("Save theme"));
	await wait(card("Right code"));
	assert.equal((await stored()).find(({ name }) => name === "Right code")?.colors.keyword, "#123456");
	await press(labeled("Remove Right code"));
	await press(named("Remove"));
	await wait(`${card("Right code")} === null`);
	await press(labeled("Use Nord in dark mode"));
	await canvasIs(canvas("nord"));
});

/** Keys as the browser gets them, so the focus moves as a person's does. */
const strike = async (key: string, code: number) => {
	const text = key === "Enter" ? { type: "keyDown", text: "\r" } : { type: "rawKeyDown" };
	await w.page.browser.call("Input.dispatchKeyEvent", { ...text, key, code: key, windowsVirtualKeyCode: code });
	await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: code });
};
const write = async (role: string, text: string) => {
	await evaluate(`${code(role)}.focus(); ${code(role)}.select()`);
	// One digit after the other, over the codes that are colors before the last one is there.
	for (const digit of text) await w.page.browser.call("Input.insertText", { text: digit });
};

it("lets no code typed in one mode touch the other's, and saves what each was given", async () => {
	await press(labeled("Duplicate Dracula"));
	await type(`document.querySelector("[data-theme-editor] input[required]")`, "Two modes");
	await evaluate(`document.querySelector("[data-theme-editor] details").open = true`);
	await write("Keyword", "#12345");
	await press(pick("Light"));
	await wait(`${code("Background")}.value === "#fcfcfc"`);
	assert.notEqual(await evaluate(`${code("Keyword")}.value`), "#12345");
	await write("Keyword", "#abcdef");
	await press(pick("Dark"));
	await wait(`${code("Keyword")}.value === "#12345"`);
	await press(named("Save theme"));
	await wait(`document.querySelector("[data-error-line]")`);
	await write("Keyword", "#fedcba");
	// A light background goes to the light mode, where the keyword stays.
	await write("Background", "#f4efe3");
	await wait(`${code("Keyword")}.value === "#abcdef"`);
	await press(pick("Dark"));
	await wait(`${code("Keyword")}.value === "#fedcba"`);
	assert.equal(await evaluate(`${code("Background")}.value`), canvas("dracula"));
	await press(named("Save theme"));
	await wait(card("Two modes"));
	const { id, colors } = (await stored()).find(({ name }) => name === "Two modes")!;
	assert.deepEqual([colors.canvas, colors.keyword], [canvas("dracula"), "#fedcba"]);
	await elsewhere(async (mine, own) => {
		await mine.remove!({ id }, own);
		await mine.change!({ dark: "nord" }, own);
	});
	await wait(`${card("Two modes")} === null`);
	await canvasIs(canvas("nord"));
});

it("says which code is none as Enter is pressed in another color's field", async () => {
	await press(labeled("Duplicate Dracula"));
	await wait(code("Keyword"));
	const details = `document.querySelector("[data-theme-editor] details")`;
	await evaluate(`${details}.open = true`);
	await write("Keyword", "#oops");
	await evaluate(`${code("Accent")}.focus()`);
	await evaluate(`${details}.open = false`);
	await write("Accent", "#e03954");
	await strike("Enter", 13);
	await wait(`document.activeElement === ${code("Keyword")} && ${details}.open`);
	assert.match(
		await evaluate(`document.querySelector("[data-error-line]")?.innerText ?? "no message"`),
		/^Keyword has no valid color code/,
	);
	assert.equal(await evaluate(`${code("Accent")}.value`), "#e03954");
	await press(named("Cancel"));
});

it("leaves the focus on the button that opened the editor after a save on a phone", async () => {
	const phone = await world({ viewport: PHONE, colorScheme: "dark" });
	const desktop = w;
	w = phone;
	try {
		await w.page.open(SETTINGS);
		await press(named("Create theme"));
		await type(`document.querySelector("[data-theme-editor] input[required]")`, "Pocket");
		await evaluate(`document.querySelector("[data-theme-editor] input[required]").focus()`);
		await strike("Enter", 13);
		await wait(card("Pocket"));
		// The settings take a lost focus back in the next frame.
		await evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
		assert.equal(await evaluate("document.activeElement.innerText.trim().slice(0, 20)"), "Create theme");
		await strike("Tab", 9);
		assert.equal(await evaluate("document.activeElement.innerText.trim().slice(0, 20)"), "Add theme");
	} finally {
		w = desktop;
		await phone.close();
	}
});

it("goes on with the keyboard in the editor, and after it from the button that opened it", async () => {
	const theme = made("Keyed");
	await elsewhere((mine, own) => mine.keep!({ themes: [theme], look: {} }, own));
	await wait(card("Keyed"));
	for (const opener of [labeled("Edit Keyed"), labeled("Duplicate Keyed"), labeled("Duplicate Pi Roam")])
		for (const out of ["Back", "Cancel"]) {
			await press(opener);
			await wait(`document.querySelector("[data-theme-editor]")`);
			assert.equal(await evaluate("document.activeElement.innerText.trim()"), "Back");
			await press(named(out));
			await wait(`document.querySelector("[data-appearance]")`);
			assert.equal(await evaluate(`document.activeElement === ${opener}`), true, `${opener} ${out}`);
		}
	await elsewhere((mine, own) => mine.remove!({ id: theme.id }, own));
	await wait(`${card("Keyed")} === null`);
});

it("says what the page shows as its mode changes under the editor", async () => {
	const note = (text: string) => wait(`document.querySelector("[data-theme-editor]").innerText.includes("${text}")`);
	const device = (value: string) =>
		w.page.browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value }] });
	await press(`document.querySelector('[data-scheme="system"]')`);
	await wait("document.documentElement.dataset.colorScheme === undefined");
	await press(named("Create theme"));
	await wait(`document.querySelector("[data-theme-editor]")`);
	await note("The page shows your changes");
	await device("light");
	await note("isn't in this mode now");
	await device("dark");
	await note("The page shows your changes");
	await press(named("Cancel"));
	await press(`document.querySelector('[data-scheme="dark"]')`);
	await wait(`document.documentElement.dataset.colorScheme === "dark"`);
});

it("makes a theme, changes it, and takes it away again", async () => {
	await press(labeled("Duplicate Dracula"));
	await type(`document.querySelector("[data-theme-editor] input[required]")`, "Night shift");
	await type(labeled("Background, color code"), "#101820");
	await press(named("Save theme"));
	await wait(card("Night shift"));
	await canvasIs("#101820");
	await press(labeled("Edit Night shift"));
	await type(labeled("Background, color code"), "#201018");
	await press(named("Save theme"));
	await wait(card("Night shift"));
	await canvasIs("#201018");
	assert.equal(await evaluate(`document.querySelectorAll('[data-theme-card="Night shift"]').length`), 1);
	await press(labeled("Remove Night shift"));
	await press(named("Remove"));
	await wait(`${card("Night shift")} === null`);
	await canvasIs(
		await evaluate<string>(`(() => {
		const probe = document.querySelector('[data-scheme="dark"]');
		return probe && "var(--primitive-color-graphite-880)" && getComputedStyle(document.documentElement).getPropertyValue("--primitive-color-graphite-880");
	})()`),
	);
});

it("adds a Pi theme file and refuses another file", async () => {
	const dawn = PALETTES.find(({ id }) => id === "one-dark")!;
	await add("notes.json", '{"notes":[]}');
	await wait(`document.querySelector("[data-error-line]")?.innerText.includes("notes.json isn't a Pi theme file")`);
	await add(
		"harbor.json",
		writePiTheme({ name: "harbor-lights", mode: "dark", colors: { ...dawn.colors, canvas: "#0b1622" } }),
	);
	await wait(card("harbor-lights"));
	await canvasIs("#0b1622");
	assert.equal(await evaluate(`document.querySelector("[data-error-line]")`), null);
});
