// When a worker reports its inputs: woken by commits, connections and retries, one report at a time, until its context
// ends. A wake during a report is kept for the next one. However often it is woken, one listener waits for the end.

import type { Context } from "@earendil-works/pi-roam/v1";

/** Wakes one waiter. A wake without one is kept, several as one. */
export class Wake {
	#set = false;
	#waiter: (() => void) | undefined;

	wake(): void {
		this.#set = true;
		const waiter = this.#waiter;
		this.#waiter = undefined;
		waiter?.();
	}

	/** Resolves at the next wake, at once for one kept. For one caller at a time. */
	async next(): Promise<void> {
		if (!this.#set) {
			const { promise, resolve } = Promise.withResolvers<void>();
			this.#waiter = resolve;
			await promise;
		}
		this.#set = false;
	}
}

export type Reporting = {
	/** `nothing` to report from; `apart` from the server, whose return wakes it; or `ready`. */
	readonly state: () => "nothing" | "apart" | "ready";
	/** Reports everything there is. Safe to repeat. */
	readonly report: (context: Context) => Promise<void>;
	/** Whether something may be unreported: the worker stays up for it. */
	readonly busy: (busy: boolean) => void;
	/** A first failure in a row; it is tried again. */
	readonly failed: (error: unknown) => void;
	/** The waits before another try, the last one repeating. */
	readonly retryMs: readonly number[];
};

/** Reports at every wake until `context` ends. */
export async function keepReporting(wake: Wake, reporting: Reporting, context: Context): Promise<void> {
	const signal = context.abortSignal;
	const end = () => wake.wake();
	signal?.addEventListener("abort", end, { once: true });
	let retry: ReturnType<typeof setTimeout> | undefined;
	let failures = 0;
	try {
		while (signal?.aborted !== true) {
			await wake.next();
			clearTimeout(retry);
			if (isOver(signal)) return;
			const state = reporting.state();
			reporting.busy(state !== "nothing");
			if (state !== "ready") continue;
			try {
				await reporting.report(context);
				failures = 0;
				reporting.busy(false);
			} catch (error) {
				if (isOver(signal)) return;
				if (failures === 0) reporting.failed(error);
				retry = setTimeout(() => wake.wake(), reporting.retryMs[Math.min(failures, reporting.retryMs.length - 1)]);
				failures++;
			}
		}
	} finally {
		clearTimeout(retry);
		signal?.removeEventListener("abort", end);
	}
}

/** Asked anew after each wait: a signal changes while one is under way. */
function isOver(signal: AbortSignal | undefined): boolean {
	return signal?.aborted === true;
}
