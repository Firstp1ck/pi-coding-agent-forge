// When a session's details show on hover and focus: one at a time, after a rest, at once from one to the next, and kept
// while the pointer travels to them. Plain rules over ids and a clock, so they are tested without a page.

/** A rest on a card before its details show. */
export const OPEN_MS = 600;
/** How long after the details closed the next card shows its own at once. */
export const WARM_MS = 400;
/** How long the details stay once the pointer left both, and how long a pointer may stop on its way to them. */
export const GRACE_MS = 100;

export type Clock = {
	now(): number;
	/** Runs `call` after `ms`; what it returns cancels it. */
	after(ms: number, call: () => void): () => void;
};

export type Shown = { readonly id: string; readonly by: "pointer" | "focus" };

export class HoverIntent {
	#shown: Shown | undefined;
	/** The card a rest is counted for. */
	#resting: string | undefined;
	#stop: (() => void) | undefined;
	#closing = false;
	#closedAt = Number.NEGATIVE_INFINITY;
	/** The card last under the pointer, and the one whose details were put away while it is there. */
	#under: string | undefined;
	#muted: string | undefined;
	readonly #clock: Clock;
	readonly #may: (id: string) => boolean;
	readonly #listeners = new Set<() => void>();

	/** `may`: whether a card may show its details now (no menu open, no name being edited). */
	constructor(clock: Clock, may: (id: string) => boolean) {
		this.#clock = clock;
		this.#may = may;
	}

	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => void this.#listeners.delete(changed);
	};

	readonly shown = (): Shown | undefined => this.#shown;

	/** Whether anything shows or is about to. */
	get busy(): boolean {
		return this.#shown !== undefined || this.#resting !== undefined;
	}

	/** The pointer is on card `id`. */
	over(id: string): void {
		this.#at(id);
		if (this.#muted === id) return;
		if (this.#shown?.id === id) return this.#wait();
		if (this.#resting === id) return;
		this.#wait();
		if (this.#shown !== undefined || this.#clock.now() - this.#closedAt < WARM_MS) return this.#show({ id, by: "pointer" });
		this.#resting = id;
		this.#stop = this.#clock.after(OPEN_MS, () => {
			this.#wait();
			this.#show({ id, by: "pointer" });
		});
	}

	/** The pointer is on neither a card nor the details. */
	off(): void {
		this.#at(undefined);
		if (this.#shown?.by !== "pointer") {
			if (this.#resting !== undefined) this.#wait();
			return;
		}
		if (this.#closing) return;
		this.#wait();
		this.#closing = true;
		this.#stop = this.#clock.after(GRACE_MS, () => this.#close());
	}

	/** The pointer is on its way to the details, over card `id` or none. Stopping there ends the way. */
	travel(id: string | undefined): void {
		this.#at(id);
		this.#wait();
		this.#stop = this.#clock.after(GRACE_MS, () => {
			this.#wait();
			if (id !== undefined && this.#muted !== id) this.#show({ id, by: "pointer" });
			else this.#close();
		});
	}

	/** The pointer is on the details. */
	inside(): void {
		this.#at(undefined);
		this.#wait();
	}

	/** The keyboard is on card `id`. */
	focus(id: string): void {
		this.#wait();
		this.#show({ id, by: "focus" });
	}

	/** The keyboard left. */
	blur(): void {
		if (this.#shown?.by !== "focus") return;
		this.#wait();
		this.#close();
	}

	/** Puts the details away for an act: the card under the pointer stays quiet until the pointer left it. */
	dismiss(): void {
		this.moved();
		this.#muted = this.#under;
	}

	/** The list moved under them: they go, and the pointer's next move starts a rest anew. */
	moved(): void {
		this.#wait();
		this.#close();
		this.#closedAt = Number.NEGATIVE_INFINITY;
	}

	/** Card `id` is gone. */
	forget(id: string): void {
		if (this.#resting === id) this.#wait();
		if (this.#shown?.id === id) {
			this.#wait();
			this.#close();
		}
	}

	#at(id: string | undefined): void {
		this.#under = id;
		if (this.#muted !== id) this.#muted = undefined;
	}

	/** Ends whatever was counted. */
	#wait(): void {
		this.#stop?.();
		this.#stop = undefined;
		this.#resting = undefined;
		this.#closing = false;
	}

	#show(next: Shown): void {
		if (!this.#may(next.id)) return this.#close();
		if (this.#shown?.id === next.id && this.#shown.by === next.by) return;
		this.#shown = next;
		for (const changed of this.#listeners) changed();
	}

	#close(): void {
		this.#closing = false;
		if (this.#shown === undefined) return;
		this.#shown = undefined;
		this.#closedAt = this.#clock.now();
		for (const changed of this.#listeners) changed();
	}
}

export type Point = { readonly x: number; readonly y: number };
type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

/** Room around the way for an unsteady hand. */
const SLACK = 8;

/**
 * Whether `at` lies on the way from `from`, where the pointer left the card, to the details `to`: inside the triangle
 * between that point and the details' nearer edge.
 */
export function onTheWay(from: Point, at: Point, to: Box): boolean {
	const right = to.left >= from.x;
	const edge = right ? to.left : to.right;
	const start = from.x + (right ? -SLACK : SLACK);
	const length = edge - start;
	if (length === 0) return false;
	const share = (at.x - start) / length;
	if (share < 0 || share > 1) return false;
	const top = from.y - SLACK + (to.top - SLACK - (from.y - SLACK)) * share;
	const bottom = from.y + SLACK + (to.bottom + SLACK - (from.y + SLACK)) * share;
	return at.y >= top && at.y <= bottom;
}
