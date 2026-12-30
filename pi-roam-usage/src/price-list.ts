// The price list the server holds: the kept one at once, a newer one once a day.

import { BACKGROUND_CONTEXT, type Context, type Reference } from "@earendil-works/pi-roam/v1";
import { cutDown, PRICE_LIST, type Prices, pricesOf } from "./prices.ts";
import type { Store } from "./store.ts";

const DAY_MS = 24 * 3_600_000;
const RETRY_MS = 5 * 60_000;
const WAIT_MS = 20_000;

/** `at`: when it was read; 0: never. */
export type Listed = { readonly prices: Prices; readonly at: number };

export class PriceList {
	private listed: Listed | undefined;
	private asking: Promise<void> | undefined;
	private asked = 0;

	/** The prices known now; waits for them only while there are none. */
	async known(store: Reference<typeof Store>, context: Context): Promise<Listed> {
		if (this.listed === undefined) {
			const kept = await store.prices({}, context);
			this.listed ??= kept === null ? { prices: new Map(), at: 0 } : { prices: pricesOf(kept.text), at: kept.at };
		}
		const now = Date.now();
		if (now - this.listed.at >= DAY_MS && now - this.asked >= RETRY_MS) {
			this.asked = now;
			this.asking = this.ask(store).finally(() => {
				this.asking = undefined;
			});
		}
		if (this.listed.at === 0) await this.asking;
		return this.listed;
	}

	private async ask(store: Reference<typeof Store>): Promise<void> {
		try {
			const answer = await fetch(PRICE_LIST, { signal: AbortSignal.timeout(WAIT_MS) });
			if (!answer.ok) return;
			const text = cutDown(await answer.text());
			this.listed = { prices: pricesOf(text), at: Date.now() };
			await store.keepPrices({ at: this.listed.at, text }, BACKGROUND_CONTEXT);
		} catch {
			// Without a network the old prices do.
		}
	}
}
