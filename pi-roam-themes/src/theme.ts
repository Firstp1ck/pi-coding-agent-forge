// The themes to choose from: Pi Roam's own look, the bundle's, and those a person made or added. A theme is for light or
// for dark; two of one family share a card.

import { obj, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";
import { COLOR_ROLES, type ColorRole, type Colors, type Mode } from "./pi-theme.ts";

const Color = str({ pattern: "^#[0-9a-f]{6}$" });

/** A theme as it is stored. */
export const Theme = obj({
	id: str({ min: 1, max: 80 }),
	name: str({ min: 1, max: 60 }),
	mode: oneOf("light", "dark"),
	colors: obj(Object.fromEntries(COLOR_ROLES.map((role) => [role, Color])) as Record<ColorRole, typeof Color>),
});
export type Theme = Static<typeof Theme>;

/** Pi Roam's own colors, as near as this plugin's roles give them: for its card, and to start a theme from. */
export const STOCK: Readonly<Record<Mode, Colors>> = {
	light: {
		canvas: "#fcfcfc",
		side: "#f9f9f9",
		fill: "#eeeeee",
		text: "#111111",
		muted: "#5e5e5e",
		border: "#777777",
		accent: "#2a6581",
		accent2: "#27696e",
		link: "#2a6581",
		label: "#6646a9",
		success: "#2e6c4c",
		warning: "#795805",
		error: "#a42c2d",
		comment: "#5e5e5e",
		punctuation: "#5e5e5e",
		keyword: "#2a6581",
		function: "#795805",
		variable: "#27696e",
		string: "#a42c2d",
		number: "#2e6c4c",
		type: "#6646a9",
	},
	dark: {
		canvas: "#1b1b1b",
		side: "#161616",
		fill: "#2e2e2e",
		text: "#f6f6f6",
		muted: "#ababab",
		border: "#919191",
		accent: "#2a6581",
		accent2: "#6cbac1",
		link: "#78b5d4",
		label: "#afa1dd",
		success: "#75be95",
		warning: "#d6a22f",
		error: "#e89089",
		comment: "#ababab",
		punctuation: "#ababab",
		keyword: "#78b5d4",
		function: "#d6a22f",
		variable: "#6cbac1",
		string: "#e89089",
		number: "#75be95",
		type: "#afa1dd",
	},
};

/** The bundle's themes that belong together, by their ids. */
const PAIRS = [
	{ name: "Catppuccin", light: "catppuccin-latte", dark: "catppuccin-mocha" },
	{ name: "Gruvbox", light: "gruvbox-light", dark: "gruvbox-dark" },
	{ name: "Rosé Pine", light: "rose-pine-dawn", dark: "rose-pine" },
	{ name: "Solarized", light: "solarized-light", dark: "solarized-dark" },
] as const;

/** One card: a theme for light, one for dark, or both. */
export type Family = { readonly name: string; readonly themes: readonly Theme[] };

/** The bundle's themes as cards: the pairs first, then those for one mode. */
export function familiesOf(palettes: readonly Theme[]): readonly Family[] {
	const pairs = PAIRS.map(({ name, light, dark }) => ({
		name,
		themes: [light, dark].flatMap((id) => palettes.find((theme) => theme.id === id) ?? []),
	}));
	const paired = new Set(pairs.flatMap(({ themes }) => themes.map(({ id }) => id)));
	return [
		...pairs,
		...palettes.filter(({ id }) => !paired.has(id)).map((theme) => ({ name: theme.name, themes: [theme] })),
	];
}
