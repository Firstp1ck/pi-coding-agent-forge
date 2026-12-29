// The worker's report loop alone: what wakes it, what it keeps while it reports, tries again or is cut off, and that
// neither many wakes nor its end leave anything behind.

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { keepReporting, type Reporting, Wake } from "../src/reporting.ts";

const turn = () => new Promise<void>((done) => setImmediate(done));

function loop(over: Partial<Reporting> = {}) {
	const abort = new AbortController();
	const wake = new Wake();
	const seen = { reports: 0, busy: [] as boolean[], failures: 0 };
	const reporting: Reporting = {
		state: () => "ready",
		report: async () => void seen.reports++,
		busy: (busy) => void seen.busy.push(busy),
		failed: () => void seen.failures++,
		retryMs: [10, 50],
		...over,
	};
	const ended = keepReporting(wake, reporting, { ...BACKGROUND_CONTEXT, abortSignal: abort.signal });
	return { abort, wake, seen, ended, listeners: () => getEventListeners(abort.signal, "abort").length };
}

describe("the report loop", () => {
	it("listens for its end once, however often it is woken, and not at all after it", async () => {
		const { abort, wake, seen, ended, listeners } = loop();
		for (let n = 1; n <= 500; n++) {
			wake.wake();
			await turn();
			assert.equal(seen.reports, n);
			assert.equal(listeners(), 1);
		}
		abort.abort();
		await ended;
		assert.equal(listeners(), 0);
		wake.wake();
		await turn();
		assert.equal(seen.reports, 500);
	});

	it("ends at once while it waits, while it reports, and when its context ended before", async () => {
		const waiting = loop();
		await turn();
		waiting.abort.abort();
		await waiting.ended;
		assert.deepEqual([waiting.seen.reports, waiting.listeners()], [0, 0]);

		const { promise, reject } = Promise.withResolvers<void>();
		const reporting = loop({ report: () => promise });
		reporting.wake.wake();
		await turn();
		reporting.abort.abort();
		reject(new Error("cut off"));
		await reporting.ended;
		assert.deepEqual([reporting.seen.failures, reporting.listeners()], [0, 0], "a report cut off is no failure");

		const over = new AbortController();
		over.abort();
		let reports = 0;
		const never: Reporting = { state: () => "ready", report: async () => void reports++, busy: () => {}, failed: () => {}, retryMs: [1] };
		const wake = new Wake();
		wake.wake();
		await keepReporting(wake, never, { ...BACKGROUND_CONTEXT, abortSignal: over.signal });
		assert.deepEqual([reports, getEventListeners(over.signal, "abort").length], [0, 0]);
	});

	it("keeps a commit that comes during a report, and several as one", async () => {
		let release = () => {};
		let reports = 0;
		const { wake, abort, ended } = loop({
			report: () => {
				reports++;
				return new Promise<void>((done) => (release = done));
			},
		});
		wake.wake();
		await turn();
		for (let n = 0; n < 5; n++) wake.wake();
		release();
		await turn();
		assert.equal(reports, 2);
		release();
		await turn();
		assert.equal(reports, 2);
		abort.abort();
		await ended;
	});

	it("tries again after a failure, longer each time, staying busy until it is through", async () => {
		mock.timers.enable({ apis: ["setTimeout"] });
		try {
			let reports = 0;
			const { wake, seen, abort, ended, listeners } = loop({
				report: async () => {
					if (++reports < 4) throw new Error("no answer");
				},
			});
			wake.wake();
			await turn();
			for (const [wait, expected] of [[9, 1], [1, 2], [49, 2], [1, 3], [49, 3], [1, 4]] as const) {
				mock.timers.tick(wait);
				await turn();
				assert.equal(reports, expected);
				assert.equal(seen.busy.at(-1), reports < 4);
			}
			assert.deepEqual([seen.failures, listeners()], [1, 1], "said once");
			// Another wake doesn't wait for the retry, and leaves none behind.
			reports = 2;
			wake.wake();
			await turn();
			wake.wake();
			await turn();
			assert.equal(reports, 4);
			mock.timers.tick(1_000);
			await turn();
			assert.equal(reports, 4);
			reports = 0;
			wake.wake();
			await turn();
			abort.abort();
			await ended;
			mock.timers.tick(1_000);
			await turn();
			assert.equal(reports, 1, "no retry after its end");
		} finally {
			mock.timers.reset();
		}
	});

	it("waits for the server's return with what is unreported, and lets the worker go where there is nothing to read", async () => {
		let state: ReturnType<Reporting["state"]> = "apart";
		const { wake, seen, abort, ended } = loop({ state: () => state });
		wake.wake();
		await turn();
		assert.deepEqual([seen.reports, seen.busy.at(-1)], [0, true]);
		state = "ready";
		wake.wake();
		await turn();
		assert.deepEqual([seen.reports, seen.busy.at(-1)], [1, false]);
		state = "nothing";
		wake.wake();
		await turn();
		assert.deepEqual([seen.reports, seen.busy.at(-1)], [1, false]);
		abort.abort();
		await ended;
	});
});
