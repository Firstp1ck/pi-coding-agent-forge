// What every block of one card shares, and the hook that reads something on the machine again and again while shown.

import type { Context, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { Action, Held } from "@earendil-works/pi-roam/v1/web";
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useState } from "react";
import type { Overview, Snapshot } from "../contract.ts";

/** Whose card it is: a conversation's, or a start screen's, whose first message makes a session with `model`. */
export type Of =
	| { readonly kind: "session"; readonly session: SessionId; readonly conversation: ConversationKey }
	| { readonly kind: "start"; readonly model: ModelChoice | undefined };

export type Card = {
	readonly of: Of;
	/** The session, or the place the start screen makes one in. */
	readonly workspace: WorkspaceId;
	readonly location: Location;
	readonly machineName: string;
	readonly overview: Held<typeof Overview>["plain"];
	readonly snapshot: Snapshot;
	/** Whether the conversation's run is going. */
	readonly working: boolean;
	/** Has the session work in another folder of the machine; `undefined`: the person may not. */
	readonly move: ((folder: string, ctx: Context) => unknown) | undefined;
	/** Runs an action on the machine, then reads again; its refusal is said at the card's foot. */
	readonly act: (call: (ctx: Context) => Promise<unknown>) => Promise<boolean>;
	readonly pending: boolean;
	readonly notice: (text: string) => void;
	/** Says at the card's foot what went wrong in an action that did a part of its work. */
	readonly warn: (text: string) => void;
	/** Puts `text` into the message box; `false`: the person can't send here. */
	readonly compose: (text: string) => boolean;
	/** Changes when the run ends and after every action: reads keyed by it happen again. */
	readonly generation: string;
};

export const CardContext = createContext<Card | undefined>(undefined);

export function useCard(): Card {
	const card = useContext(CardContext);
	if (card === undefined) throw new Error("overview: outside the card");
	return card;
}

export type Loaded<T> = { readonly value?: T; readonly error?: string; readonly reload: () => void };

/**
 * `load`'s answer for `key` (`undefined`: nothing to read), read again when `again` changes and every `every` ms while
 * the page is in view. The last answer stays while the next is under way.
 */
export function useLoaded<T>(
	action: Action,
	key: string | undefined,
	load: (ctx: Context) => Promise<T>,
	every: number,
	again = "",
): Loaded<T> {
	const [answer, setAnswer] = useState<{ key: string; value?: T; error?: string }>();
	const [turn, setTurn] = useState(0);
	const reload = useCallback(() => setTurn((now) => now + 1), []);
	const read = useEffectEvent(async (at: string, live: () => boolean) => {
		const result = await action.overlap(load);
		if (!live()) return;
		setAnswer((before) =>
			result.kind === "done"
				? { key: at, value: result.value }
				: {
						key: at,
						error: result.error,
						...(before?.key === at && before.value !== undefined ? { value: before.value } : {}),
					},
		);
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: `again` and `turn` ask for another read.
	useEffect(() => {
		if (key === undefined) return;
		let live = true;
		let busy = false;
		const once = async () => {
			if (busy || document.visibilityState === "hidden") return;
			busy = true;
			await read(key, () => live);
			busy = false;
		};
		void once();
		const timer = setInterval(once, every);
		window.addEventListener("focus", once);
		return () => {
			live = false;
			clearInterval(timer);
			window.removeEventListener("focus", once);
		};
	}, [key, every, again, turn]);
	const current = answer !== undefined && answer.key === key ? answer : undefined;
	return {
		...(current?.value === undefined ? {} : { value: current.value }),
		...(current?.error === undefined ? {} : { error: current.error }),
		reload,
	};
}
