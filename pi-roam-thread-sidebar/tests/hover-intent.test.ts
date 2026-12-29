// The timing of the hover details and the way to them (`hover-intent.ts`), on a clock the test turns.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GRACE_MS, HoverIntent, OPEN_MS, onTheWay, WARM_MS } from "../src/hover-intent.ts";

function made(may: (id: string) => boolean = () => true) {
	let time = 1000;
	const due = new Set<{ readonly at: number; readonly call: () => void }>();
	const hover = new HoverIntent(
		{
			now: () => time,
			after: (ms, call) => {
				const timer = { at: time + ms, call };
				due.add(timer);
				return () => void due.delete(timer);
			},
		},
		may,
	);
	const pass = (ms: number) => {
		time += ms;
		for (const timer of [...due])
			if (timer.at <= time) {
				due.delete(timer);
				timer.call();
			}
	};
	return { hover, pass, id: () => hover.shown()?.id };
}

describe("the hover timing", () => {
	it("shows after a rest, not before, and not for a pointer passing by", () => {
		const { hover, pass, id } = made();
		hover.over("a");
		pass(OPEN_MS - 1);
		assert.equal(id(), undefined);
		pass(1);
		assert.equal(id(), "a");

		const passing = made();
		for (const card of ["a", "b", "c", "d"]) {
			passing.hover.over(card);
			passing.pass(OPEN_MS - 100);
		}
		passing.hover.off();
		passing.pass(OPEN_MS * 3);
		assert.equal(passing.id(), undefined);
	});

	it("goes at once from one card to the next, also shortly after it closed, and rests anew later", () => {
		const { hover, pass, id } = made();
		hover.over("a");
		pass(OPEN_MS);
		hover.over("b");
		assert.equal(id(), "b");
		hover.off();
		pass(GRACE_MS);
		assert.equal(id(), undefined);
		pass(WARM_MS - 1);
		hover.over("c");
		assert.equal(id(), "c");
		hover.off();
		pass(GRACE_MS);
		pass(WARM_MS);
		hover.over("d");
		assert.equal(id(), undefined);
	});

	it("keeps the details for a pointer on its way, in them and back, and lets a stop on a neighbour take over", () => {
		const { hover, pass, id } = made();
		hover.over("a");
		pass(OPEN_MS);
		for (let step = 0; step < 5; step++) {
			hover.travel("b");
			pass(GRACE_MS - 1);
			assert.equal(id(), "a");
		}
		hover.inside();
		pass(10_000);
		assert.equal(id(), "a");
		hover.over("a");
		hover.travel("b");
		pass(GRACE_MS);
		assert.equal(id(), "b");
		hover.travel(undefined);
		pass(GRACE_MS);
		assert.equal(id(), undefined);
	});

	it("stays quiet on the card an act was done on until the pointer left it, and starts cold", () => {
		const { hover, pass, id } = made();
		hover.over("a");
		pass(OPEN_MS);
		hover.dismiss();
		assert.equal(id(), undefined);
		hover.over("a");
		pass(OPEN_MS * 2);
		assert.equal(id(), undefined);
		hover.over("b");
		assert.equal(id(), undefined, "no warm handoff from an act");
		hover.over("a");
		pass(OPEN_MS);
		assert.equal(id(), "a");
	});

	it("goes as the list moves under it and rests anew, on the same card too", () => {
		const { hover, pass, id } = made();
		hover.over("a");
		pass(OPEN_MS);
		hover.moved();
		assert.equal(id(), undefined);
		pass(OPEN_MS * 2);
		assert.equal(id(), undefined, "not by itself");
		hover.over("a");
		pass(OPEN_MS - 1);
		assert.equal(id(), undefined);
		pass(1);
		assert.equal(id(), "a");
	});

	it("shows at once for the keyboard, only leaves with it, and never where it may not", () => {
		const { hover, pass, id } = made((card) => card !== "busy");
		hover.focus("a");
		assert.equal(id(), "a");
		hover.off();
		pass(10_000);
		assert.equal(id(), "a", "a pointer elsewhere doesn't take the keyboard's away");
		hover.blur();
		assert.equal(id(), undefined);
		hover.focus("a");
		hover.focus("busy");
		assert.equal(id(), undefined);
		hover.over("busy");
		pass(OPEN_MS);
		assert.equal(id(), undefined);
	});

	it("ends with its card", () => {
		const { hover, pass, id } = made();
		hover.over("a");
		hover.forget("a");
		pass(OPEN_MS);
		assert.equal(id(), undefined);
		hover.focus("a");
		hover.forget("b");
		assert.equal(id(), "a");
		hover.forget("a");
		assert.equal(id(), undefined);
	});
});

describe("the way to the details", () => {
	const box = { left: 251, right: 500, top: 100, bottom: 260 };
	it("is the triangle from where the pointer left the card to their nearer edge", () => {
		const from = { x: 120, y: 140 };
		assert.ok(onTheWay(from, { x: 185, y: 195 }, box), "diagonally down, over the next card");
		assert.ok(onTheWay(from, { x: 249, y: 258 }, box));
		assert.ok(!onTheWay(from, { x: 125, y: 200 }, box), "straight down");
		assert.ok(!onTheWay(from, { x: 60, y: 142 }, box), "away from them");
		assert.ok(!onTheWay(from, { x: 200, y: 290 }, box), "past their end");
	});

	it("mirrors for details at the start side", () => {
		const left = { left: 100, right: 300, top: 100, bottom: 260 };
		assert.ok(onTheWay({ x: 420, y: 140 }, { x: 360, y: 190 }, left));
		assert.ok(!onTheWay({ x: 420, y: 140 }, { x: 440, y: 190 }, left));
	});
});
