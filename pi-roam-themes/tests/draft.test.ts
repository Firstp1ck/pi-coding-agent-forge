// The colors of a draft: each mode's stay its own, whatever is set or typed in the other.

import assert from "node:assert/strict";
import { it } from "node:test";
import { type Draft, draftOf, inMode, isWrong, shownSide, withChosen, withTyped } from "../src/draft.ts";
import type { ColorRole } from "../src/pi-theme.ts";
import { STOCK } from "../src/theme.ts";

const color = (draft: Draft, role: ColorRole) => shownSide(draft).colors[role];

it("keeps a code that is none in its mode, through a right one in the other", () => {
	const dark = withTyped(draftOf("dark", STOCK.dark), "keyword", "#12345");
	const light = inMode(dark, "light");
	assert.equal(shownSide(light).typed.keyword, undefined);
	const back = inMode(withChosen(light, "keyword", "#abcdef", "#abcdef"), "dark");
	assert.ok(isWrong(shownSide(back).typed.keyword));
	assert.equal(color(back, "keyword"), STOCK.dark.keyword);
	assert.equal(color(inMode(back, "light"), "keyword"), "#abcdef");
});

it("gives a mode with colors of its own the background alone, as one typed in the other mode moves there", () => {
	let light = inMode(draftOf("dark", STOCK.dark), "light");
	for (const role of ["keyword", "side", "fill", "border", "muted"] as const)
		light = withChosen(light, role, "#123456");
	const dark = withChosen(inMode(light, "dark"), "keyword", "#fedcba");
	// The third digit makes a color already, and then the sixth: both are one change.
	for (const typed of ["#fed", "#fedcba"]) {
		const canvas = typed === "#fed" ? "#ffeedd" : typed;
		const moved = withChosen(dark, "canvas", canvas, typed);
		assert.equal(moved.mode, "light");
		assert.deepEqual(shownSide(moved).colors, { ...shownSide(light).colors, canvas });
		assert.deepEqual(shownSide(inMode(moved, "dark")).colors, shownSide(dark).colors);
	}
});

it("makes a mode that had no colors yet from a background typed for it", () => {
	const light = withChosen(withTyped(draftOf("dark", STOCK.dark), "accent", "#oops"), "canvas", "#f4efe3");
	assert.equal(light.mode, "light");
	assert.equal(color(light, "keyword"), STOCK.dark.keyword);
	assert.notEqual(color(light, "side"), STOCK.dark.side);
	assert.equal(shownSide(light).typed.accent, undefined);
	assert.equal(shownSide(inMode(light, "dark")).typed.accent, "#oops");
});
