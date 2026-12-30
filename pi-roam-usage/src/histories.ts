// What the server holds of the machines' histories: the last answer of each, and the one read under way, which everyone
// who asks shares. A read belongs to the plugin, not to who started it: it goes on without a page, and ends with it.

import { BACKGROUND_CONTEXT, reportError, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { NoNode, readHistory } from "./machine.ts";
import type { ScanAnswer } from "./scan.ts";

export type Held = {
	answer?: ScanAnswer;
	/** When the last read ended. */
	at: number;
	job?: Promise<void> | undefined;
	failed?: "node" | "failed" | undefined;
	/** Bytes of the read under way. */
	done: number;
	total: number;
};

export class Histories {
	private readonly held = new Map<string, Held>();
	private life = new AbortController();

	/** From now on reads may run, until `end`. */
	begin(): void {
		this.life = new AbortController();
	}

	end(): void {
		this.life.abort();
	}

	/** What is held of `machine`, a read started if its answer is older than `age` ms and none is under way. */
	read(machine: string, { host, own }: { host: MachineHost; own: boolean }, age: number): Held {
		const held = this.held.get(machine) ?? { at: 0, done: 0, total: 0 };
		this.held.set(machine, held);
		if (held.job !== undefined || Date.now() - held.at <= age) return held;
		held.failed = undefined;
		held.done = 0;
		held.total = 0;
		const progress = (done: number, total: number) => {
			held.done = done;
			held.total = total;
		};
		const { signal } = this.life;
		const context = withAbortSignal(signal, BACKGROUND_CONTEXT);
		held.job = readHistory(host, own ? process.execPath : "node", progress, context)
			.then((answer) => {
				held.answer = answer;
			})
			.catch((error: unknown) => {
				held.failed = error instanceof NoNode ? "node" : "failed";
				if (held.failed === "failed" && !signal.aborted)
					reportError("usage: a machine's histories", error, BACKGROUND_CONTEXT);
			})
			.finally(() => {
				held.at = signal.aborted ? 0 : Date.now();
				held.job = undefined;
			});
		return held;
	}
}
