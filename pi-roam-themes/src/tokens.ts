// A theme's colors as the CSS variables Pi Roam's pages are drawn with (its design tokens), and the style sheet that
// sets them. Pure. The variables aren't an interface promised to plugins: `tokens.test.ts` compares them with those of
// the installed Pi Roam. One that is renamed leaves its part of the page in Pi Roam's own color.

import { alpha, contrast, mix, opposite, readable, stronger } from "./color.ts";
import { CODE_ROLES, type Colors, type Mode } from "./pi-theme.ts";

export type Tokens = Readonly<Record<string, string>>;

/** WCAG's AA for text, and for what isn't text. */
export const TEXT = 4.5;
export const SHAPE = 3;

/** Which color says what: Pi Roam's four meanings. */
const MEANINGS = { information: "accent", positive: "success", warning: "warning", negative: "error" } as const;

/** What the contrast setting changes, for Pi Roam's own colors too. */
const CONTRASTED = /^(text|border)-/;

/**
 * The variables without their `--semantic-color-`. `strength` is the contrast setting in percent: below 100 text and
 * lines fade toward the canvas, above it they go toward black or white.
 */
export function tokensOf(colors: Colors, mode: Mode, strength = 100): Tokens {
	const { canvas } = colors;
	const least = (ratio: number) => 1 + (ratio - 1) * Math.min(1, strength / 100);
	const end = opposite(canvas);
	// One text color is read on the canvas, the sidebar and the fills. A theme with a white sidebar beside a black canvas
	// has none that can be: such a ground moves toward the canvas until black or white can.
	const near = (ground: string) => {
		for (let share = 0; share < 1; share += 0.05) {
			const moved = mix(ground, canvas, share);
			if (contrast(end, moved) >= TEXT) return moved;
		}
		return canvas;
	};
	const side = near(colors.side);
	const apart = (ground: string) => contrast(ground, canvas) >= 1.12;
	// Some themes have one color for both: a message or a button would vanish on the canvas.
	const fill =
		[near(colors.fill), near(mix(canvas, colors.text, 0.1))].find(apart) ?? mix(canvas, opposite(end), 0.12);
	const grounds = [canvas, side, fill];
	/** `ground` with some of `color`, or of what is further from the text where that would swallow it. */
	const shade = (ground: string, color: string, share: number) => {
		const shaded = mix(ground, color, share);
		return contrast(end, shaded) >= TEXT ? shaded : mix(ground, opposite(end), share);
	};
	const fills = [fill, shade(fill, colors.text, 0.06), shade(fill, colors.text, 0.12)] as const;
	const tints = Object.fromEntries(
		Object.entries(MEANINGS).map(([meaning, role]) => [
			meaning,
			[0.14, 0.2, 0.26].map((share) => shade(canvas, colors[role], share)),
		]),
	) as Record<keyof typeof MEANINGS, [string, string, string]>;
	// The numbers of changed and commented lines are quiet text on a tint.
	const quietGrounds = [...grounds, tints.positive[0], tints.negative[0], tints.warning[0]];
	// Code stands on the plain fill, and on a change's: both strengths.
	const codeGrounds = [fill, tints.positive[0], tints.positive[2], tints.negative[0], tints.negative[2]];
	const words = (color: string, on: readonly string[] = grounds, ratio = TEXT) => {
		const best = readable(color, on, ratio);
		if (strength >= 100) return stronger(best, on, (strength - 100) / 100);
		return readable(mix(canvas, best, strength / 100), on, least(ratio));
	};
	const lined = (color: string) =>
		strength < 100 ? mix(canvas, color, strength / 100) : stronger(color, [canvas], (strength - 100) / 400);

	// One color is the text on every strong fill, so each fill moves until that text can be read on it.
	const dark = mode === "dark" ? side : colors.text;
	const on = contrast(colors.accent, dark) >= contrast(colors.accent, "#ffffff") ? dark : "#ffffff";
	const pressed = opposite(on);

	const out: Record<string, string> = {
		"background-canvas": canvas,
		"background-surface": side,
		"background-activity": alpha(colors.text, 0.04),
		"background-skeleton": mix(canvas, colors.text, 0.18),
		"background-switch": readable(mix(canvas, colors.text, 0.45), [canvas], SHAPE),
		"background-switch-knob": canvas,
		"border-edge": alpha(colors.text, 0.12),
		"border-primary": lined(readable(colors.border, [canvas], SHAPE)),
		"border-secondary": lined(mix(canvas, colors.border, 0.45)),
		"text-primary": words(colors.text),
		"text-secondary": words(colors.muted, quietGrounds),
		"text-link": words(colors.link),
		"text-on-primary-fill": on,
		"text-on-secondary-fill": words(colors.text, fills),
		"text-on-inverse-fill": canvas,
		"icon-on-selected-fill": on,
		"background-fill-inverse": colors.text,
		"background-fill-inverse-hover": mix(colors.text, canvas, 0.1),
		"background-fill-inverse-active": mix(colors.text, canvas, 0.2),
		"background-fill-secondary": fills[0],
		"background-fill-secondary-hover": fills[1],
		"background-fill-secondary-active": fills[2],
		"focus-ring": readable(colors.accent, [canvas], SHAPE),
		"focus-halo": alpha(colors.accent, 0.5),
		"focus-halo-negative": alpha(colors.error, 0.5),
		"text-code": words(colors.text, codeGrounds),
	};
	const strong = (name: string, color: string) => {
		const rest = readable(color, [on], TEXT);
		out[`background-fill-${name}`] = rest;
		out[`background-fill-${name}-hover`] = mix(rest, pressed, 0.1);
		out[`background-fill-${name}-active`] = mix(rest, pressed, 0.2);
	};
	const ghost = (name: string, color: string) => {
		out[`background-fill-ghost${name}-hover`] = alpha(color, 0.08);
		out[`background-fill-ghost${name}-active`] = alpha(color, 0.14);
	};
	strong("primary", colors.accent);
	strong("selected", colors.accent);
	strong("primary-neutral", mix(canvas, colors.text, 0.5));
	ghost("", colors.accent);
	ghost("-neutral", colors.text);
	for (const [meaning, role] of Object.entries(MEANINGS) as [keyof typeof MEANINGS, "accent"][]) {
		const color = colors[role];
		strong(`primary-${meaning}`, color);
		ghost(`-${meaning}`, color);
		const tint = tints[meaning];
		const secondary = `background-fill-secondary-${meaning}`;
		out[secondary] = tint[0];
		out[`${secondary}-hover`] = tint[1];
		out[`${secondary}-active`] = tint[2];
		out[`text-on-secondary-fill-${meaning}`] = words(mix(color, colors.text, 0.25), tint);
		out[`text-${meaning}`] = words(color);
		out[`border-${meaning}`] = lined(readable(color, [canvas], SHAPE));
		if (meaning !== "information") out[`focus-ring-${meaning}`] = readable(color, [canvas], SHAPE);
	}
	for (const role of CODE_ROLES) out[`text-code-${role}`] = words(colors[role], codeGrounds, SHAPE);
	const senders = [colors.accent, colors.error, colors.success, colors.label, colors.accent2, colors.warning];
	senders.forEach((color, at) => {
		out[`text-message-sender-${at + 1}`] = words(color);
	});
	return out;
}

/**
 * For the Thread Sidebar plugin, whose sidebar has colors and a font of its own unless these are there: the names are
 * its `sidebar.module.css`'s too. Said only by a theme, not by Pi Roam's own colors.
 */
const SIDEBAR =
	";--firstpick-theme-sidebar:var(--semantic-color-background-surface)" +
	";--firstpick-theme-sidebar-quiet:var(--semantic-color-text-secondary)" +
	// The selected card in light mode, where it looks raised. The canvas can be nearly the sidebar's color: hence the edge.
	";--firstpick-theme-sidebar-selected:var(--semantic-color-background-canvas)" +
	";--firstpick-theme-sidebar-selected-edge:var(--semantic-color-border-secondary)";
const SIDEBAR_FONT = "--firstpick-theme-font";

/** What a page's half is drawn with: a theme's colors, or Pi Roam's own (`stock`), which only contrast changes. */
export type Half = { readonly colors: Colors; readonly stock: boolean };

export type Fonts = {
	/** Font families; empty: Pi Roam's own. */
	readonly interfaceFont: string;
	readonly codeFont: string;
	/** Code's size in pixels at the page's normal text size; 0: Pi Roam's own. */
	readonly codeSize: number;
};

/** The whole style sheet; empty: nothing differs from Pi Roam's own look. */
export function sheetOf(light: Half, dark: Half, strength: number, fonts: Fonts): string {
	return [half("light", light, strength), half("dark", dark, strength), fontRule(fonts)].join("");
}

/**
 * One mode's rules, for a chosen scheme and for the device's. Written twice on `:root`, so they win over the page's own
 * rules wherever the sheet comes.
 */
function half(mode: Mode, { colors, stock }: Half, strength: number): string {
	const all = Object.entries(tokensOf(colors, mode, strength));
	const shown = stock ? (strength === 100 ? [] : all.filter(([name]) => CONTRASTED.test(name))) : all;
	if (shown.length === 0) return "";
	const body = shown.map(([name, value]) => `--semantic-color-${name}:${value}`).join(";") + (stock ? "" : SIDEBAR);
	return (
		`:root:root[data-color-scheme="${mode}"]{${body}}` +
		`@media (prefers-color-scheme:${mode}){:root:root:not([data-color-scheme]){${body}}}`
	);
}

function fontRule({ interfaceFont, codeFont, codeSize }: Fonts): string {
	const rules: string[] = [];
	const own = family(interfaceFont);
	if (own !== undefined) {
		for (const use of ["ui", "prose"])
			rules.push(`--semantic-font-family-${use}:${own},var(--primitive-font-family-sans-serif)`);
		rules.push(`${SIDEBAR_FONT}:${own}`);
	}
	const code = family(codeFont);
	if (code !== undefined) rules.push(`--semantic-font-family-code:${code},var(--primitive-font-family-mono)`);
	if (codeSize > 0) {
		// In rem, so the page's own Bigger text and Smaller text still count. Pi Roam's two sizes are 14 and 16 pixels.
		rules.push(`--semantic-typography-code-secondary-font-size:${codeSize / 16}rem`);
		rules.push(`--semantic-typography-code-primary-font-size:${codeSize / 14}rem`);
	}
	return rules.length === 0 ? "" : `:root:root{${rules.join(";")}}`;
}

/** A font family's name as a CSS string; undefined: none. What could end the string or the sheet is taken out. */
function family(name: string): string | undefined {
	const clean = name.replace(/["'\\<>{};\p{Cc}]/gu, "").trim();
	return clean === "" ? undefined : `"${clean}"`;
}
