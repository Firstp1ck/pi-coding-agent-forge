// The snooze menu's times and typed ones, in the clock of the machine the tests run on.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { choicesOf, DEFAULTS, endAt, endOf, idOfOption, leftOf, minutesOf, type Option, precisionOf } from "../src/snooze-times.ts";

// A Wednesday.
const now = new Date(2026, 11, 30, 15, 30);
const shown = (at: Date) => choicesOf(DEFAULTS, at).map(({ option }) => idOfOption(option));

describe("the snooze menu's times", () => {
	it("are the soonest first", () => {
		assert.deepEqual(
			choicesOf(DEFAULTS, now).map(({ until }) => new Date(until)),
			[
				new Date(2026, 11, 30, 16, 30),
				new Date(2026, 11, 30, 18, 0),
				new Date(2026, 11, 30, 18, 30),
				new Date(2026, 11, 31, 9, 0),
				new Date(2027, 0, 4, 9, 0),
			],
		);
	});

	it("leave out this evening once it is over, and say one minute once", () => {
		assert.ok(!shown(new Date(2026, 11, 30, 18, 0)).includes("today-18:00"));
		// On a Sunday tomorrow is the coming Monday; at 17:00 an hour from now is this evening.
		assert.deepEqual(shown(new Date(2027, 0, 3, 17, 0)), ["after-60", "after-180", "tomorrow-09:00"]);
	});

	it("mean the coming Monday on a Monday", () => {
		assert.deepEqual(new Date(endOf(DEFAULTS[4]!, new Date(2027, 0, 4, 8, 0))!), new Date(2027, 0, 11, 9, 0));
	});
});

describe("a typed time", () => {
	it("is a real one that is ahead", () => {
		assert.deepEqual(new Date(endAt("2026-12-30", "15:31", now)!), new Date(2026, 11, 30, 15, 31));
		for (const [date, time] of [["2026-12-30", "15:30"], ["2026-12-29", "20:00"], ["2027-02-30", "10:00"], ["", "10:00"], ["2027-01-01", ""], ["2027-01-01", "25:00"]])
			assert.equal(endAt(date!, time!, now), undefined, `${date} ${time}`);
	});

	it("is a positive duration, with either decimal mark", () => {
		assert.equal(minutesOf("1.5", "hours"), 90);
		assert.equal(minutesOf("1,5", "hours"), 90);
		assert.equal(minutesOf("2", "days"), 2880);
		for (const amount of ["0", "-1", "", " ", "two", "1e99", "Infinity"]) assert.equal(minutesOf(amount, "hours"), undefined, amount);
	});
});

describe("a day the clock changes", () => {
	const zone = process.env.TZ;
	before(() => {
		process.env.TZ = "Europe/Berlin";
	});
	after(() => {
		if (zone === undefined) delete process.env.TZ;
		else process.env.TZ = zone;
	});
	const half: Option = { kind: "at", day: "today", time: "02:30" };

	it("takes the second of a time shown twice once the first is over, from the menu and typed", () => {
		// 2026-10-25: 03:00 summer time is 02:00 again.
		const [first, second] = ["2026-10-25T00:30:00Z", "2026-10-25T01:30:00Z"].map(Date.parse);
		for (const [at, end] of [["2026-10-25T00:10:00Z", first], ["2026-10-25T00:45:00Z", second], ["2026-10-25T01:45:00Z", undefined]] as const) {
			assert.equal(endOf(half, new Date(at)), end, at);
			assert.equal(endAt("2026-10-25", "02:30", new Date(at)), end, at);
		}
	});

	it("knows a clock that goes back by two hours, or by half of one", () => {
		process.env.TZ = "Antarctica/Troll";
		assert.equal(endAt("2026-10-25", "01:30", new Date("2026-10-25T00:45:00Z")), Date.parse("2026-10-25T01:30:00Z"));
		process.env.TZ = "Australia/Lord_Howe";
		assert.equal(endAt("2027-04-04", "01:45", new Date("2027-04-03T14:50:00Z")), Date.parse("2027-04-03T15:15:00Z"));
		process.env.TZ = "Europe/Berlin";
	});

	it("moves a time of the menu on where the clock skips it, and refuses a typed one", () => {
		const early = new Date("2027-03-28T00:10:00Z");
		assert.equal(endOf(half, early), Date.parse("2027-03-28T01:30:00Z"));
		assert.equal(endAt("2027-03-28", "02:30", early), undefined);
	});
});

it("says the time left rounded up, in its largest unit", () => {
	const left = (minutes: number) => leftOf(minutes * 60_000, 0);
	assert.deepEqual(left(0.2), { count: 1, unit: "minute" });
	assert.deepEqual(left(59.5), { count: 1, unit: "hour" });
	assert.deepEqual(left(150), { count: 3, unit: "hour" });
	assert.deepEqual(left(24 * 60 + 1), { count: 2, unit: "day" });
	assert.equal(precisionOf(new Date(2026, 11, 31, 9).getTime(), now), "clock");
	assert.equal(precisionOf(new Date(2027, 0, 4, 9).getTime(), now), "dayClock");
	assert.equal(precisionOf(new Date(2027, 0, 14, 9).getTime(), now), "dateClock");
});
