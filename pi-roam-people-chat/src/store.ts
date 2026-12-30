// The messages, one row each, and each chat's lock. The store checks no caller: `PeopleChat` does. It deletes the rows
// of a session that was deleted, at the server's start and then hourly; an archived session keeps its own.

import { setTimeout } from "node:timers/promises";
import {
	arr,
	contribute,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	inArray,
	invalid,
	json,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { Box, Lock, Message, MessageId } from "./contract.ts";
import { messages } from "./messages.ts";
import { peopleChatPlugin } from "./plugin.ts";

const SWEEP_MS = 60 * 60_000;

export const Store = peopleChatPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		messages: queries(Message, { ofSession: obj({ session: SessionId }) }),
		locks: queries(Lock, { ofSession: obj({ session: SessionId }) }),
		start: method(obj({ session: SessionId, lock: Lock })),
		startOver: method(obj({ session: SessionId, salt: str() })),
		add: method(obj({ session: SessionId, person: PersonId, name: str(), salt: str(), box: Box })),
		/** The named messages of `session`, oldest first; refused when one is missing. */
		pick: method(obj({ session: SessionId, messages: arr(MessageId) }), arr(Message)),
		markShared: method(obj({ session: SessionId, messages: arr(MessageId), by: str() })),
		/** Deletes the messages of every session that no longer exists. */
		sweep: method(),
	},
});

const Messages = peopleChatPlugin.table("messages", {
	version: 1,
	columns: {
		session: SessionId,
		message: str<MessageId>(),
		person: PersonId,
		name: str(),
		box: json(Box, { version: 1 }),
		at: EpochMs,
		sharedBy: str(),
	},
	key: ["session", "message"],
});

const Locks = peopleChatPlugin.table("locks", {
	version: 1,
	columns: { session: SessionId, salt: str(), check: json(Box, { version: 1 }) },
	key: ["session"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Store, (_params, self) => {
		const rows = self.table(Messages);
		const locks = self.table(Locks);
		const things = self.get(Things, {});
		return {
			// The key: the session fixed, then the message's id, which sorts by when it was made.
			messages: self.queries(
				rows,
				{ map: ({ session: _, ...row }) => row },
				{
					ofSession: ({ session }) =>
						query(Messages)
							.where((c) => eq(c.session, session))
							.orderBy((c) => c.message, "desc"),
				},
			),
			locks: self.queries(
				locks,
				{ map: ({ salt, check }) => ({ salt, check }) },
				{ ofSession: ({ session }) => query(Locks).where((c) => eq(c.session, session)) },
			),
			start: ({ session, lock }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(locks, { session })) !== undefined)
						throw invalid("args", "people-chat: started already", { message: messages.message("taken") });
					tx.put(locks, { session, ...lock });
					return null;
				}, ctx),
			startOver: ({ session, salt }, ctx) =>
				self.tx(async (tx) => {
					// Someone else was faster: the chat now there is another one.
					if ((await tx.get(locks, { session }))?.salt !== salt) return null;
					tx.delete(locks, { session });
					tx.deleteWhere(rows, (c) => eq(c.session, session));
					return null;
				}, ctx),
			add: ({ salt, ...said }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(locks, { session: said.session }))?.salt !== salt)
						throw invalid("args", "people-chat: another lock", { message: messages.message("changed") });
					tx.put(rows, { ...said, message: uuidv7() as MessageId, at: epochNow(), sharedBy: "" });
					return null;
				}, ctx),
			pick: ({ session, messages: ids }, ctx) =>
				self.tx(async (tx) => {
					const wanted = [...new Set(ids)].sort();
					const found: Message[] = [];
					for (const message of wanted) {
						const row = await tx.get(rows, { session, message });
						if (row === undefined)
							throw invalid("args", `people-chat: no message ${message}`, { message: messages.message("gone") });
						const { session: _, ...rest } = row;
						found.push(rest);
					}
					return found;
				}, ctx),
			markShared: ({ session, messages: ids, by }, ctx) =>
				self.tx(async (tx) => {
					for (const message of ids)
						if ((await tx.get(rows, { session, message })) !== undefined)
							tx.update(rows, { session, message }, { sharedBy: by });
					return null;
				}, ctx),
			sweep: async (ctx) => {
				const sessions = await self.tx(async (tx) => {
					const found: SessionId[] = [];
					for (let after = "" as SessionId; ; ) {
						// A chat has a lock before it has a message.
						const next = query(Locks)
							.where((c) => gt(c.session, after))
							.orderBy((c) => c.session, "asc");
						const { items } = await tx.page(locks, next, 100);
						found.push(...items.map((row) => row.session));
						if (items.length < 100) return found;
						after = found.at(-1)!;
					}
				}, ctx);
				if (sessions.length === 0) return null;
				const workspaces = sessions as readonly string[] as WorkspaceId[];
				const kept = new Set<string>((await things.archivedOf({ workspaces }, ctx)).map((line) => line.workspace));
				const gone = sessions.filter((session) => !kept.has(session));
				if (gone.length > 0)
					await self.tx(async (tx) => {
						tx.deleteWhere(rows, (c) => inArray(c.session, gone));
						tx.deleteWhere(locks, (c) => inArray(c.session, gone));
						return null;
					}, ctx);
				return null;
			},
		};
	});
	contribute(host, peopleChatPlugin.id("sweep"), (self) => {
		const store = self.get(Store, {});
		self.onLive(async (ctx) => {
			for (;;) {
				await store.sweep(ctx);
				await setTimeout(SWEEP_MS, undefined, {
					ref: false,
					...(ctx.abortSignal ? { signal: ctx.abortSignal } : {}),
				});
			}
		});
	});
}
