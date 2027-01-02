// A theme's colors, and Pi's theme files read into them and written from them. Pure: the generator runs it too.

import { hexOf, luminance, mix, rgbHex } from "./color.ts";

export type Mode = "light" | "dark";

/** Syntax colors, by the roles Pi Roam's code blocks have. */
export const CODE_ROLES = [
	"comment",
	"punctuation",
	"keyword",
	"function",
	"variable",
	"string",
	"number",
	"type",
] as const;
export type CodeRole = (typeof CODE_ROLES)[number];

/** What a theme is made of, each `#rrggbb`. */
export const COLOR_ROLES = [
	/** Behind conversations and documents. */
	"canvas",
	/** Behind the sidebar and the tabs. */
	"side",
	/** Behind messages, code and quiet buttons. */
	"fill",
	"text",
	"muted",
	"border",
	"accent",
	"accent2",
	"link",
	/** A second voice beside the accent, as Pi's custom messages have. */
	"label",
	"success",
	"warning",
	"error",
	...CODE_ROLES,
] as const;
export type ColorRole = (typeof COLOR_ROLES)[number];
export type Colors = Readonly<Record<ColorRole, string>>;

/** The mode a theme is for: its background's. A file has no other place to say it. */
export const modeOf = (canvas: string): Mode => (luminance(canvas) > 0.35 ? "light" : "dark");

/** `name`: as it is shown, not as the file has it for Pi. */
export type ReadTheme = { readonly name: string; readonly mode: Mode; readonly colors: Colors };

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : {};

const BASE_16 =
	"000000 800000 008000 808000 000080 800080 008080 c0c0c0 808080 ff0000 00ff00 ffff00 0000ff ff00ff 00ffff ffffff";

/** A color of xterm's 256, which Pi's themes may name by its number. */
function xterm(index: number): string {
	if (index < 16) return `#${BASE_16.split(" ")[index]}`;
	if (index >= 232) {
		const gray = 8 + (index - 232) * 10;
		return rgbHex([gray, gray, gray]);
	}
	const at = index - 16;
	const step = (value: number) => (value === 0 ? 0 : 55 + value * 40);
	return rgbHex([step(Math.floor(at / 36)), step(Math.floor(at / 6) % 6), step(at % 6)]);
}

/** Pi's name for each color, the first that a file has; the page's three are read from `export` before. */
const FROM_PI: Readonly<Record<Exclude<ColorRole, "canvas" | "side" | "fill">, readonly string[]>> = {
	text: ["userMessageText", "text"],
	muted: ["muted"],
	border: ["borderMuted"],
	accent: ["accent"],
	accent2: ["borderAccent"],
	link: ["mdLink"],
	label: ["customMessageLabel"],
	success: ["success"],
	warning: ["warning"],
	error: ["error"],
	comment: ["syntaxComment"],
	punctuation: ["syntaxPunctuation"],
	keyword: ["syntaxKeyword"],
	function: ["syntaxFunction"],
	variable: ["syntaxVariable"],
	string: ["syntaxString"],
	number: ["syntaxNumber"],
	type: ["syntaxType"],
};

/** A Pi theme file's content, read; undefined: it isn't one, or it lacks the colors a page can't do without. */
export function readPiTheme(file: unknown): ReadTheme | undefined {
	const theme = fieldsOf(file);
	const vars = fieldsOf(theme.vars);
	const colors = fieldsOf(theme.colors);
	const page = fieldsOf(theme.export);
	const resolve = (value: unknown, steps = 0): string | undefined => {
		if (typeof value === "number")
			return Number.isInteger(value) && value >= 0 && value < 256 ? xterm(value) : undefined;
		if (typeof value !== "string" || value === "" || steps > 20) return undefined;
		if (Object.hasOwn(vars, value)) return resolve(vars[value], steps + 1);
		return value.startsWith("#") ? hexOf(value) : undefined;
	};
	const named = (names: readonly string[]) => {
		for (const name of names) {
			const color = resolve(colors[name]);
			if (color !== undefined) return color;
		}
		return undefined;
	};
	const canvas = resolve(page.cardBg) ?? named(["userMessageBg"]) ?? resolve(page.pageBg);
	const accent = named(FROM_PI.accent);
	if (typeof theme.name !== "string" || theme.name.trim() === "" || canvas === undefined || accent === undefined)
		return undefined;
	const own = vars[NAME_HERE];
	const mode = modeOf(canvas);
	const text = named(FROM_PI.text) ?? (mode === "light" ? "#1f1f1f" : "#f0f0f0");
	const muted = named(FROM_PI.muted) ?? mix(text, canvas, 0.3);
	const read = (role: keyof typeof FROM_PI, otherwise: string) => named(FROM_PI[role]) ?? otherwise;
	return {
		// A file that was renamed for Pi has a new name here too.
		name: typeof own === "string" && fileNameOf(own) === theme.name ? own : titleOf(theme.name.trim()),
		mode,
		colors: {
			canvas,
			side: resolve(page.pageBg) ?? mix(canvas, "#000000", mode === "light" ? 0.04 : 0.25),
			fill: named(["selectedBg"]) ?? mix(canvas, text, 0.1),
			text,
			muted,
			border: read("border", mix(canvas, text, 0.35)),
			accent,
			accent2: read("accent2", accent),
			link: read("link", accent),
			label: read("label", accent),
			success: read("success", "#4caf50"),
			warning: read("warning", "#e0a030"),
			error: read("error", "#e05050"),
			comment: read("comment", muted),
			punctuation: read("punctuation", muted),
			keyword: read("keyword", accent),
			function: read("function", accent),
			variable: read("variable", text),
			string: read("string", text),
			number: read("number", text),
			type: read("type", text),
		},
	};
}

/** The variable of a saved file with the theme's name as it is here. */
const NAME_HERE = "pi-roam-name";

/** The theme as a Pi theme file, with every color Pi asks for: `readPiTheme` gives the same colors back. */
export function writePiTheme(theme: ReadTheme): string {
	const c = theme.colors;
	return `${JSON.stringify(
		{
			$schema: "https://pi.dev/schemas/theme.schema.json",
			name: fileNameOf(theme.name),
			// Pi takes a file with no members but its own. A variable that no color uses can hold any text.
			vars: { [NAME_HERE]: theme.name },
			colors: {
				accent: c.accent,
				border: c.accent,
				borderAccent: c.accent2,
				borderMuted: c.border,
				success: c.success,
				error: c.error,
				warning: c.warning,
				muted: c.muted,
				dim: c.muted,
				text: "",
				thinkingText: c.muted,
				selectedBg: c.fill,
				userMessageBg: c.canvas,
				userMessageText: c.text,
				customMessageBg: c.fill,
				customMessageText: c.text,
				customMessageLabel: c.label,
				toolPendingBg: c.side,
				toolSuccessBg: c.side,
				toolErrorBg: c.side,
				toolTitle: c.accent,
				toolOutput: c.text,
				mdHeading: c.label,
				mdLink: c.link,
				mdLinkUrl: c.muted,
				mdCode: c.accent2,
				mdCodeBlock: c.text,
				mdCodeBlockBorder: c.border,
				mdQuote: c.muted,
				mdQuoteBorder: c.border,
				mdHr: c.border,
				mdListBullet: c.label,
				toolDiffAdded: c.success,
				toolDiffRemoved: c.error,
				toolDiffContext: c.muted,
				syntaxComment: c.comment,
				syntaxKeyword: c.keyword,
				syntaxFunction: c.function,
				syntaxVariable: c.variable,
				syntaxString: c.string,
				syntaxNumber: c.number,
				syntaxType: c.type,
				syntaxOperator: c.punctuation,
				syntaxPunctuation: c.punctuation,
				thinkingOff: c.border,
				thinkingMinimal: c.muted,
				thinkingLow: c.accent,
				thinkingMedium: c.accent2,
				thinkingHigh: c.label,
				thinkingXhigh: c.error,
				bashMode: c.success,
			},
			export: { pageBg: c.side, cardBg: c.canvas, infoBg: c.fill },
		},
		null,
		2,
	)}\n`;
}

/** A name as a file and Pi's theme list have it: without what a file's name can't have. Pi finds a theme by either. */
export function fileNameOf(name: string): string {
	const clean = name.replace(/[/\\:*?"<>|\p{Cc}]+/gu, "-").replace(/^[\s.]+|[\s.]+$/g, "");
	return clean === "" ? "theme" : clean;
}

/** `tokyo-night` as `Tokyo Night`; a name that is not written in this way stays. */
export function titleOf(name: string): string {
	return /^[a-z0-9_-]+$/.test(name)
		? name
				.split(/[-_]+/)
				.filter((word) => word !== "")
				.map((word) => word[0]!.toUpperCase() + word.slice(1))
				.join(" ")
		: name;
}
