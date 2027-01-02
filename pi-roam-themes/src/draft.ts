// The colors of a theme being made, for each mode apart: what is set or typed in one never changes the other. Pure.

import { hexOf, mix } from "./color.ts";
import { type ColorRole, type Colors, type Mode, modeOf } from "./pi-theme.ts";
import { STOCK } from "./theme.ts";

type Side = {
	readonly colors: Colors;
	/** Color codes as they were typed: one being typed, and those that are none. */
	readonly typed: { readonly [role in ColorRole]?: string | undefined };
	/** The color whose code kept the theme from being saved. */
	readonly refused?: ColorRole | undefined;
};

export type Draft = {
	readonly mode: Mode;
	/** The shown mode's, and the other's once it was shown. */
	readonly sides: { readonly [mode in Mode]?: Side };
	/** The color being changed, until its field is left, and the draft as it was before. */
	readonly changing?: { readonly role: ColorRole; readonly before: Draft };
};

export const draftOf = (mode: Mode, colors: Colors): Draft => ({ mode, sides: { [mode]: { colors, typed: {} } } });

export const shownSide = ({ mode, sides }: Draft): Side => sides[mode]!;

const withSide = (draft: Draft, mode: Mode, side: Side): Draft => ({ mode, sides: { ...draft.sides, [mode]: side } });

export const isWrong = (typed: string | undefined) => typed !== undefined && hexOf(typed) === undefined;

/** The other mode needs other colors: those it had, or Pi Roam's with the accents kept. */
export function inMode(now: Draft, mode: Mode): Draft {
	const draft = settled(now);
	const { accent, accent2, label, link } = shownSide(draft).colors;
	const colors = { ...STOCK[mode], accent, accent2, label, link };
	return withSide(draft, mode, draft.sides[mode] ?? { colors, typed: {} });
}

/** `text` as a color's code, with no effect on the color. */
function withText(draft: Draft, role: ColorRole, text: string | undefined): Draft {
	const side = shownSide(draft);
	return withSide(draft, draft.mode, { ...side, typed: { ...side.typed, [role]: text } });
}

/** The change of a color ends: a code that is none stays, without the colors passed on the way. */
export function settled(draft: Draft): Draft {
	if (draft.changing === undefined) return draft;
	const { role, before } = draft.changing;
	const text = shownSide(draft).typed[role];
	return isWrong(text) ? withText(before, role, text) : withText(draft, role, undefined);
}

export function withRefused(now: Draft, role: ColorRole): Draft {
	const draft = settled(now);
	return withSide(draft, draft.mode, { ...shownSide(draft), refused: role });
}

const beforeOf = (draft: Draft, role: ColorRole): Draft =>
	draft.changing?.role === role ? draft.changing.before : settled(draft);

/** `text` typed as a color's code: it counts once it is one. */
export function withTyped(draft: Draft, role: ColorRole, text: string): Draft {
	const color = hexOf(text);
	if (color !== undefined) return withChosen(draft, role, color, text);
	const before = beforeOf(draft, role);
	return { ...withText(draft.changing?.role === role ? draft : before, role, text), changing: { role, before } };
}

const without = (side: Side, role: ColorRole): Side => ({
	...side,
	typed: { ...side.typed, [role]: undefined },
	refused: side.refused === role ? undefined : side.refused,
});

/**
 * `color` chosen, or typed as `text`. It is put into the draft as the person began with this color, so the codes passed
 * on the way to six digits leave nothing behind.
 */
export function withChosen(draft: Draft, role: ColorRole, color: string, text?: string): Draft {
	const before = beforeOf(draft, role);
	const side = shownSide(before);
	// A dark background makes it a theme for dark mode, whatever it was.
	const mode = role === "canvas" ? modeOf(color) : before.mode;
	const there = mode === before.mode ? undefined : before.sides[mode];
	const left = withSide(before, before.mode, without(side, role));
	const next = without(there ?? (mode === before.mode ? side : { colors: side.colors, typed: {} }), role);
	const chosen = withSide(left, mode, {
		...next,
		// A mode with colors of its own takes the background alone.
		colors: there === undefined ? withColor(next.colors, role, color, mode) : { ...there.colors, [role]: color },
		typed: { ...next.typed, [role]: text },
	});
	return { ...chosen, changing: { role, before } };
}

/** A changed main color takes those made from it along; each can still be changed after. */
function withColor(colors: Colors, role: ColorRole, color: string, mode: Mode): Colors {
	const next = { ...colors, [role]: color };
	if (role === "accent") return { ...next, link: color };
	if (role !== "canvas" && role !== "text") return next;
	return {
		...next,
		side: mix(next.canvas, "#000000", mode === "light" ? 0.04 : 0.25),
		fill: mix(next.canvas, next.text, 0.1),
		border: mix(next.canvas, next.text, 0.35),
		muted: mix(next.text, next.canvas, 0.3),
	};
}
