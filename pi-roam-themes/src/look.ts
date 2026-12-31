// What a person chose, and the page's style sheet from it.

import { int, nul, obj, opt, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { PALETTES } from "./palettes.ts";
import type { Mode } from "./pi-theme.ts";
import { STOCK, type Theme } from "./theme.ts";
import { type Half, sheetOf } from "./tokens.ts";

export const CONTRAST = { min: 50, max: 200, step: 5 } as const;
export const CODE_SIZES = [11, 12, 13, 14, 15, 16, 18, 20] as const;

const FIELDS = {
	/** The themes' ids; null: Pi Roam's own colors. */
	light: union([str({ min: 1, max: 80 }), nul()]),
	dark: union([str({ min: 1, max: 80 }), nul()]),
	/** In percent. */
	contrast: int({ min: CONTRAST.min, max: CONTRAST.max }),
	/** Font families; empty: Pi Roam's own. */
	interfaceFont: str({ max: 100 }),
	codeFont: str({ max: 100 }),
	/** Pixels; 0: Pi Roam's own. */
	codeSize: int({ min: 0, max: 40 }),
};

export const LookValue = obj(FIELDS);
export type LookValue = Static<typeof LookValue>;

/** Some of it: a change says only what changes, so two at once never undo each other. */
export const LookPart = obj({
	light: opt(FIELDS.light),
	dark: opt(FIELDS.dark),
	contrast: opt(FIELDS.contrast),
	interfaceFont: opt(FIELDS.interfaceFont),
	codeFont: opt(FIELDS.codeFont),
	codeSize: opt(FIELDS.codeSize),
});
export type LookPart = Static<typeof LookPart>;

export const PLAIN: LookValue = {
	light: null,
	dark: null,
	contrast: 100,
	interfaceFont: "",
	codeFont: "",
	codeSize: 0,
};

/** The theme chosen for `mode`; undefined: Pi Roam's own, also when the chosen one is gone. */
export function chosenOf(look: LookValue, own: readonly Theme[], mode: Mode): Theme | undefined {
	const id = look[mode];
	if (id === null) return undefined;
	const has = (theme: Theme) => theme.id === id && theme.mode === mode;
	return own.find(has) ?? PALETTES.find(has);
}

/** `tried`: a theme being edited, shown in place of the chosen one. */
export function lookSheet(look: LookValue, own: readonly Theme[], tried?: Theme): string {
	const half = (mode: Mode): Half => {
		const theme = tried?.mode === mode ? tried : chosenOf(look, own, mode);
		return theme === undefined ? { colors: STOCK[mode], stock: true } : { colors: theme.colors, stock: false };
	};
	return sheetOf(half("light"), half("dark"), look.contrast, look);
}
