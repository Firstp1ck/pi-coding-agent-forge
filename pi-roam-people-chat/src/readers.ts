// Who can read a session's chat: everyone with a key pair and access to the session, live, and whether each was given
// the chat's newest key. One object per session, shared by everyone who has the chat open.

import {
	arr,
	bool,
	type Context,
	type FacetHost,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	SessionId,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type KeyId, READERS_MAX, Reader } from "./contract.ts";
import { peopleChatPlugin } from "./plugin.ts";
import { HOLDERS_MAX, Store } from "./store.ts";

/** The most key pairs looked at: a Pi's people. */
const PEOPLE_MAX = 5000;

export const Readers = peopleChatPlugin.local("readers", {
	version: 1,
	params: { session: SessionId },
	members: { now: obj({ readers: arr(Reader), stale: bool() }) },
});

/** `person` as a caller; their name is no part of it. */
export const asPerson = (person: PersonId) => callerKey({ kind: "person", person, name: "" } as PiRoamPrincipal);

export function serveReaders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Readers, ({ session }, self) => {
		const store = self.get(Store, {});
		const people = self.liveQuery(store.identities.all, {}, { first: PEOPLE_MAX });
		const newest = self.liveQuery(store.epochs.ofSession, { session }, { first: 1 });
		const at = self.derive([newest], ([{ rows }]) => ({ session, epoch: rows[0]?.epoch ?? ("" as KeyId) }));
		const given = self.liveQuery(store.grants.ofEpoch, at, { first: HOLDERS_MAX });
		const ever = self.liveQuery(store.grants.ofSession, { session }, { first: HOLDERS_MAX });
		/** Whether each person may read the session: missing while it isn't known yet. */
		const access = self.writable<Readonly<Record<PersonId, boolean>>>({});
		self.onLive(async (ctx) => {
			const followed = new Set<PersonId>();
			const follow = async (rows: readonly { readonly person: PersonId }[], call: Context) => {
				for (const { person } of rows) {
					if (followed.has(person)) continue;
					followed.add(person);
					const { answer } = await ctx.get(SessionAccess, { session, callerKey: asPerson(person) });
					const watch = await answer.watch(ctx);
					call.abortSignal?.throwIfAborted();
					const tell = (now: typeof watch.value) =>
						access.set({ ...access.value, [person]: now?.ticks.includes("read") === true });
					tell(watch.value);
					watch.start(async (event) => {
						if (event.kind === "value") tell(event.value);
					});
				}
			};
			const list = await people.watch(ctx);
			await follow(list.value.rows, ctx);
			list.start(async (event, call) => {
				if (event.kind === "value") await follow(event.value.rows, call);
			});
			await untilAborted(ctx);
		});
		return {
			now: self.derive([people, given, ever, access], ([{ rows }, { rows: grants }, { rows: all }, may]) => {
				// A key pair given up keeps its grant, which its person's new one doesn't open.
				const has = new Set<string>(grants.map(({ identity }) => identity));
				const had = new Set<string>(all.map(({ identity }) => identity));
				const known = new Set(rows.map(({ person }) => person));
				return {
					readers: rows
						.filter(({ person }) => may[person] === true)
						.slice(0, READERS_MAX)
						.map(({ person, name, id, publicKey }) => ({
							person,
							name,
							identity: id,
							publicKey,
							has: has.has(id),
							older: !has.has(id) && had.has(id),
						})),
					// A key pair goes with its person, once they are removed from the Pi.
					stale: grants.some(({ person }) => !known.has(person) || may[person] === false),
				};
			}),
		};
	});
}
