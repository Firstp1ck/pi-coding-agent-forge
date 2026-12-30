// Lets people in, from the page of anyone who can read the chat: hands its key to whoever may read the session and
// doesn't have it, and gives the chat a new one when someone lost access. Nobody presses anything. Every open page of
// the chat does this, so each waits a little, and the server passes over what another did first.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { grantsFor, newEpoch } from "../sealing.ts";
import { type HeldChat, isCurrent, useChatKeys } from "./state.ts";

/** Access can be gone for a moment only, as while a session is moved. */
const STALE_MS = 3000;
const SPREAD_MS = 1000;
const AGAIN_MS = 15_000;

export function Keeper({ session, held }: { readonly session: SessionId; readonly held: HeldChat }) {
	const found = useChatKeys(session, held);
	const action = useAction(held);
	const [again, setAgain] = useState(0);
	const { epochs, readers, stale } = held.data;
	const { read, send } = held.can;
	const newest = epochs[0]?.epoch;
	const key = newest !== undefined && isCurrent(found, held) ? found?.keys.get(newest) : undefined;
	const renews = stale && send !== undefined;
	const waiting = readers.filter(({ has }) => !has);
	const todo =
		key === undefined || (!renews && waiting.length === 0)
			? undefined
			: JSON.stringify([newest, renews, waiting.map(({ identity }) => identity)]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: `todo` says when there is something else to do.
	useEffect(() => {
		if (todo === undefined || key === undefined || newest === undefined) return;
		let retry: ReturnType<typeof setTimeout> | undefined;
		const work = () =>
			action.run(async (ctx) => {
				if (renews) {
					const next = await newEpoch(session, key);
					const grants = await grantsFor(next.key, next.epoch.epoch, readers, session);
					if (grants.length > 0) await send?.renew({ from: newest, epoch: next.epoch, grants }, ctx);
				} else {
					const grants = await grantsFor(key, newest, waiting, session);
					if (grants.length > 0) await read?.give({ epoch: newest, grants }, ctx);
				}
			});
		const timer = setTimeout(
			async () => {
				await work();
				// Done, this effect is over with the state it changed. Refused or cut off, it is tried again.
				retry = setTimeout(() => setAgain((count) => count + 1), AGAIN_MS);
			},
			(renews ? STALE_MS : 0) + Math.random() * SPREAD_MS,
		);
		return () => {
			clearTimeout(timer);
			clearTimeout(retry);
		};
	}, [todo, key, again]);
	return null;
}
