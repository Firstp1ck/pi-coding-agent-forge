// The colors: every bundled theme readable, every variable one Pi Roam has, and the file formats there and back.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { contrast, hexOf } from "../src/color.ts";
import { chosenOf, lookSheet, PLAIN } from "../src/look.ts";
import { PALETTES } from "../src/palettes.ts";
import { CODE_ROLES, COLOR_ROLES, type Colors, type Mode, modeOf, readPiTheme, writePiTheme } from "../src/pi-theme.ts";
import { familiesOf, STOCK } from "../src/theme.ts";
import { SHAPE, TEXT, tokensOf } from "../src/tokens.ts";

/** `TOKENS`: another Pi Roam's, to compare with before an upgrade. */
const css = readFileSync(
	process.env.TOKENS ?? new URL("../node_modules/@earendil-works/design-tokens/dist/pi/tokens.css", import.meta.url),
	"utf8",
);
const defined = new Map(
	[...css.matchAll(/^\s*--semantic-color-([a-z0-9-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name!, value!]),
);

/** Left in Pi Roam's own colors on purpose: charts, logos, pictures' surroundings and what dims the page. */
const LEFT = /^(background-fill-data-viz-|logo-|background-media|background-scrim|background-backdrop|text-on-media)/;

const all = [
	...PALETTES,
	...(["light", "dark"] as const).map((mode) => ({ id: `stock-${mode}`, mode, colors: STOCK[mode] })),
];

it("sets only variables Pi Roam has, and leaves none out without saying so", () => {
	const set = Object.keys(tokensOf(STOCK.dark, "dark"));
	assert.deepEqual(
		set.filter((name) => !defined.has(name)),
		[],
	);
	const missed = [...defined].filter(
		([name, value]) =>
			!set.includes(name) &&
			!LEFT.test(name) &&
			// These follow another variable, or are nothing.
			!/var\(--(semantic-color-|primitive-color-transparent)/.test(value),
	);
	assert.deepEqual(missed, []);
});

/** Checks every text of a theme on what it stands on. */
function readableEverywhere(colors: Colors, mode: Mode) {
	const tokens = tokensOf(colors, mode);
	const at = (name: string) => {
		const value = tokens[name];
		assert.ok(value !== undefined, name);
		return value;
	};
	const reads = (text: string, ground: string, least: number) => {
		const ratio = contrast(at(text), at(ground));
		assert.ok(ratio >= least - 0.01, `${text} on ${ground}: ${ratio.toFixed(2)}`);
	};
	for (const text of ["primary", "secondary", "link", "information", "positive", "warning", "negative"])
		for (const ground of ["background-canvas", "background-surface", "background-fill-secondary"])
			reads(`text-${text}`, ground, TEXT);
	// The line numbers in a diff.
	for (const meaning of ["positive", "negative", "warning"])
		reads("text-secondary", `background-fill-secondary-${meaning}`, TEXT);
	for (const kind of ["primary", "primary-neutral", "primary-information", "primary-negative", "selected"])
		for (const state of ["", "-hover", "-active"])
			reads("text-on-primary-fill", `background-fill-${kind}${state}`, TEXT);
	for (const kind of ["", "-information", "-positive", "-warning", "-negative"])
		for (const state of ["", "-hover", "-active"])
			reads(`text-on-secondary-fill${kind}`, `background-fill-secondary${kind}${state}`, TEXT);
	for (const role of CODE_ROLES)
		for (const ground of [
			"secondary",
			"secondary-positive",
			"secondary-positive-active",
			"secondary-negative",
			"secondary-negative-active",
		])
			reads(`text-code-${role}`, `background-fill-${ground}`, SHAPE);
	reads("text-code", "background-fill-secondary", TEXT);
	reads("border-primary", "background-canvas", SHAPE);
	assert.notEqual(at("background-fill-secondary"), at("background-canvas"));
}

for (const { id, mode, colors } of all) it(`${id} is readable`, () => readableEverywhere(colors, mode as Mode));

it("makes any theme readable, whatever colors it is made of", () => {
	const dracula = PALETTES.find(({ id }) => id === "dracula")!;
	readableEverywhere({ ...dracula.colors, side: "#ffffff" }, "dark");
	readableEverywhere({ ...dracula.colors, side: "#ffffff", fill: "#ffffff" }, "dark");
	// The same made-up themes each time.
	let seed = 7;
	const color = () => {
		seed = (seed * 48271) % 2147483647;
		return `#${(seed % 0x1000000).toString(16).padStart(6, "0")}`;
	};
	for (let made = 0; made < 3000; made++) {
		const colors = Object.fromEntries(COLOR_ROLES.map((role) => [role, color()])) as Colors;
		readableEverywhere(colors, modeOf(colors.canvas));
	}
});

it("changes nothing for a plain look, and only text and lines of Pi Roam's own colors for more contrast", () => {
	assert.equal(lookSheet(PLAIN, []), "");
	const sheet = lookSheet({ ...PLAIN, contrast: 150 }, []);
	assert.match(sheet, /--semantic-color-text-secondary:/);
	assert.doesNotMatch(sheet, /background-canvas/);
});

it("gives more and less contrast to what is asked", () => {
	const ratio = (strength: number) => {
		const tokens = tokensOf(STOCK.dark, "dark", strength);
		return contrast(tokens["text-secondary"]!, tokens["background-canvas"]!);
	};
	assert.ok(ratio(50) < ratio(100) && ratio(100) < ratio(150) && ratio(150) < ratio(200));
});

it("lowers no contrast of any text or line as the setting is raised past 100 %", () => {
	const dracula = PALETTES.find(({ id }) => id === "dracula")!;
	const themes = [
		...all,
		...["#112233", "#e5ddcf"].map((color) => ({
			id: `text in the background's ${color}`,
			mode: modeOf(color),
			colors: { ...dracula.colors, canvas: color, text: color },
		})),
		// Lines on the other side of the background than the text.
		{
			id: "gray",
			mode: "dark",
			colors: { ...dracula.colors, canvas: "#777777", text: "#ffffff", border: "#000000" },
		},
	];
	for (const { id, mode, colors } of themes) {
		const at = (strength: number) => {
			const tokens = tokensOf(colors, mode as Mode, strength);
			const names = Object.keys(tokens).filter((name) => /^(text-(?!on-|code)|border-(?!edge))/.test(name));
			return names.map((name) => [name, contrast(tokens[name]!, colors.canvas)] as const);
		};
		for (let strength = 105; strength <= 200; strength += 5) {
			const before = at(strength - 5);
			for (const [nth, [name, ratio]] of at(strength).entries())
				assert.ok(ratio >= before[nth]![1], `${id}, ${name} at ${strength} %: ${before[nth]![1]} to ${ratio}`);
		}
	}
});

it("shows Pi Roam's own colors for a theme that is gone or of the other mode", () => {
	assert.equal(chosenOf({ ...PLAIN, dark: "gone" }, [], "dark"), undefined);
	assert.equal(chosenOf({ ...PLAIN, dark: "nord" }, [], "dark")?.name, "Nord");
	assert.equal(chosenOf({ ...PLAIN, light: "nord" }, [], "light"), undefined);
});

it("lets no font's name end its string or the sheet", () => {
	const sheet = lookSheet({ ...PLAIN, interfaceFont: 'A";}*{color:red}/*\\\n', codeFont: "JetBrains Mono" }, []);
	assert.equal(sheet.match(/[{}]/g)?.length, 2);
	assert.match(sheet, /--semantic-font-family-code:"JetBrains Mono",/);
});

it("has every theme of the bundle on one card, under its name", () => {
	const families = familiesOf(PALETTES);
	assert.equal(families.flatMap(({ themes }) => themes).length, PALETTES.length);
	assert.equal(PALETTES.length, 16);
	for (const { themes } of families.slice(0, 4))
		assert.deepEqual(
			themes.map(({ mode }) => mode),
			["light", "dark"],
		);
});

it("writes a theme as a file Pi takes, and reads the same theme back", () => {
	const bundled = new URL("../../pi-package-themes-bundle/themes/", import.meta.url);
	const pi = JSON.parse(readFileSync(new URL(readdirSync(bundled)[0]!, bundled), "utf8")) as { colors: object };
	for (const theme of all) {
		const file = JSON.parse(writePiTheme({ name: theme.id, mode: theme.mode as Mode, colors: theme.colors })) as {
			colors: object;
		};
		assert.deepEqual(Object.keys(file.colors).sort(), Object.keys(pi.colors).sort());
		assert.deepEqual(readPiTheme(file), { name: theme.id, mode: theme.mode, colors: theme.colors });
	}
});

it("reads variables, numbers and files with gaps, and refuses what is no theme", () => {
	const theme = readPiTheme({
		name: "tiny",
		vars: { a: "b", b: "#ABC", loop: "loop" },
		colors: { accent: "a", userMessageBg: 16, muted: "loop", error: 196 },
	});
	assert.equal(theme?.mode, "dark");
	assert.equal(theme?.colors.accent, "#aabbcc");
	assert.equal(theme?.colors.canvas, "#000000");
	assert.equal(theme?.colors.error, "#ff0000");
	assert.equal(hexOf(theme!.colors.muted), theme!.colors.muted);
	for (const none of [null, [], "x", {}, { name: "x", colors: {} }, { colors: { accent: "#fff" } }])
		assert.equal(readPiTheme(none), undefined);
});

it("brings a theme's name back from its file as it was", () => {
	const { mode, colors } = PALETTES[0]!;
	const names = [
		"雪夜",
		"ガラス",
		"снег-лёд",
		"Rosé Pine · 2",
		"XP blue",
		"🌙",
		"night-shift",
		"Blue/Green",
		"Blue:Green",
	];
	const saved = (name: string) => JSON.parse(writePiTheme({ name, mode: mode as Mode, colors })) as { name: string };
	for (const name of names) assert.equal(readPiTheme(saved(name))?.name, name);
	// Pi finds a theme by its file's name, and takes no "/" in it.
	assert.equal(saved("../Day/Night: 2?").name, "-Day-Night- 2-");
	assert.equal(saved(" .. ").name, "theme");
	// Renamed in the file, and a file that Pi's own themes have.
	assert.equal(readPiTheme({ ...saved("night-shift"), name: "late-shift" })?.name, "Late Shift");
});
