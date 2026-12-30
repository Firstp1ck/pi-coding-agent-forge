// The server facet: the store, and `PeopleChat` for the people the session's agent lets in. An agent or a session's
// worker is refused whatever its rights are.

import { setTimeout } from "node:timers/promises";
import {
	type Admission,
	allow,
	type Context,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	PersonsRemoved,
	ServerRuntime,
	SessionAccess,
	serveRequestTypes,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type KeyId, PeopleChat } from "./contract.ts";
import { messages } from "./messages.ts";
import { peopleChatPlugin } from "./plugin.ts";
import { asPerson, Readers, serveReaders } from "./readers.ts";
import { AskForChat } from "./request.ts";
import { identityOf, open } from "./sealing.ts";
import { sharedText } from "./shared-text.ts";
import { HOLDERS_MAX, Store, serveStore } from "./store.ts";

const PAGE = 50;
/** A chat gets a new key when someone loses access: far fewer than this. */
const EPOCHS_MAX = 1000;
/** How long someone's access must be gone before a chat only they could read may be deleted. */
const GONE_MS = 2000;

type Decision = Admission<{ granted: ("read" | "send" | "configure")[] }>;
const REFUSED = deny("people-chat: only people who can read this session");
const READER: Decision = allow({ granted: ["read"] });
const WRITER: Decision = allow({ granted: ["read", "send"] });
const EDITOR: Decision = allow({ granted: ["read", "send", "configure"] });

export default defineFacet((host, facet) => {
	serveRequestTypes(facet, [AskForChat]);
	serveStore(host);
	serveReaders(host);
	contribute(host, peopleChatPlugin.id("persons-removed"), (self) => {
		const store = self.get(Store, {});
		self.contribute(
			PersonsRemoved,
			async (persons, ctx) => void (await store.forget({ persons: [...persons] }, ctx)),
		);
	});
	host.serve(
		PeopleChat,
		({ session }, principal, _admitted, self) => {
			const store = self.get(Store, {});
			const runtime = self.registry(ServerRuntime);
			const me = personOf(principal);
			const list = self.list("messages", [[store.messages.ofSession, { session }]], { first: PAGE });
			const mine = self.liveQuery(store.mine.ofPerson, { person: me.person }, { first: 1 });
			const epochs = self.liveQuery(store.epochs.ofSession, { session }, { first: EPOCHS_MAX });
			const given = self.liveQuery(store.grants.ofPerson, { session, person: me.person }, { first: EPOCHS_MAX });
			// By itself: the newest is there however many there are.
			const at = self.derive([epochs], ([{ rows }]) => ({
				session,
				epoch: rows[0]?.epoch ?? "",
				person: me.person,
			}));
			const latest = self.liveQuery(store.grants.one, at, { first: 1 });
			const { now } = self.get(Readers, { session });
			const who = { person: me.person, name: me.name };
			/** Whether each of `persons` may read the session at this moment. */
			const readersOf = (persons: readonly PersonId[], ctx: Context) =>
				runtime.value.host.root(async (root) => {
					const may = new Set<PersonId>();
					for (const person of new Set(persons)) {
						const { answer } = await root.get(SessionAccess, { session, callerKey: asPerson(person) });
						if (answer.value?.ticks.includes("read")) may.add(person);
					}
					return may;
				}, ctx);
			/** Everyone who was ever given the key `epoch`. */
			const holdersOf = async (epoch: KeyId, ctx: Context) =>
				(await store.grants.ofEpoch.page({ session, epoch }, HOLDERS_MAX, ctx)).items.map(({ person }) => person);
			return {
				list: () => list.value,
				me: () => self.derive([mine], ([{ rows }]) => rows[0] ?? null),
				epochs: () => self.derive([epochs], ([{ rows }]) => rows),
				grants: () =>
					self.derive([latest, given, mine], ([{ rows: newest }, { rows }, { rows: own }]) =>
						[...newest, ...rows.filter(({ epoch }) => epoch !== newest[0]?.epoch)]
							.filter(({ identity }) => identity === own[0]?.id)
							.map(({ epoch, identity, box }) => ({ epoch, identity, box })),
					),
				readers: () => self.derive([now], ([{ readers }]) => readers),
				stale: () => self.derive([now], ([{ stale }]) => stale),
				more: (ctx) => list.more(ctx),
				setUp: async ({ identity, replaces }, ctx) => {
					if ((await identityOf(identity.publicKey).catch(() => undefined)) !== identity.id)
						throw invalid("args", "people-chat: a public key and its id don't belong together");
					return store.setUp({ who, identity, replaces }, ctx);
				},
				give: async ({ epoch, grants }, ctx) => {
					const may = await readersOf(
						grants.map(({ person }) => person),
						ctx,
					);
					const kept = grants.filter(({ person }) => may.has(person));
					return store.give({ session, by: me.person, epoch, grants: kept }, ctx);
				},
				discard: ({ epoch, from }, ctx) => store.discard({ session, person: me.person, epoch, from }, ctx),
				start: ({ epoch, grant }, ctx) => {
					if (grant.person !== me.person) throw invalid("args", "people-chat: the first key is the caller's");
					return store.start({ session, who, epoch, grant }, ctx);
				},
				renew: async ({ from, epoch, grants }, ctx) => {
					if (epoch.previous === null || !grants.some(({ person }) => person === me.person))
						throw invalid("args", "people-chat: a new key holds the one before, and is the caller's too");
					const holders = await holdersOf(from, ctx);
					const may = await readersOf([...holders, ...grants.map(({ person }) => person)], ctx);
					const gone = holders.filter((person) => !may.has(person));
					if (gone.length === 0) return null;
					const kept = grants.filter(({ person }) => may.has(person));
					return store.renew({ session, by: me.person, from, epoch, grants: kept, gone }, ctx);
				},
				startOver: async ({ epoch, older }, ctx) => {
					const { items } = await store.grants.ofSession.page({ session }, HOLDERS_MAX, ctx);
					const holders = [...new Set(items.map(({ person }) => person))];
					const may = await readersOf(holders, ctx);
					// Nothing brings a deleted chat back, and access can be gone for a moment only: it has to stay away.
					if (may.size < holders.length) {
						await setTimeout(GONE_MS, undefined, ctx.abortSignal ? { signal: ctx.abortSignal } : {});
						for (const person of await readersOf(holders, ctx)) may.add(person);
					}
					const gone = holders.filter((person) => !may.has(person));
					return store.startOver({ session, epoch, older, gone }, ctx);
				},
				say: ({ epoch, box }, ctx) => store.add({ session, who, epoch, box }, ctx),
				share: async ({ messages: chosen, note, requestId }, ctx) => {
					const keys = new Map(chosen.map(({ message, key }) => [message, key]));
					const ids = [...keys.keys()];
					const picked = await Promise.all(
						(await store.pick({ session, messages: ids }, ctx)).map(async ({ message, name, box }) => ({
							name,
							text: await open(keys.get(message)!, box).catch(() => {
								throw invalid("args", `people-chat: message ${message} doesn't open`, {
									message: messages.message("unreadable"),
								});
							}),
						})),
					);
					await runtime.value.host.root(
						async (root) =>
							(await root.get(SessionControl, { session })).send(
								{
									text: sharedText(picked, note),
									author: { kind: "person", person: me.person, name: me.name },
									requestId: `people-chat:${requestId}`,
									whenBusy: "followUp",
								},
								root,
							),
						ctx,
					);
					return store.markShared({ session, messages: ids, by: me.name }, ctx);
				},
			};
		},
		{
			admit: ({ session }, principal, self) => {
				if (principal.kind !== "person") return constant(REFUSED);
				const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
				return self.derive([answer], ([given]) =>
					given === null || given === undefined
						? REFUSED
						: given.ticks.includes("configure") && given.ticks.includes("send")
							? EDITOR
							: given.ticks.includes("send")
								? WRITER
								: given.ticks.includes("read")
									? READER
									: REFUSED,
				);
			},
		},
	);
});

/** The caller as a person: admission let nobody else in. */
function personOf(principal: PiRoamPrincipal) {
	if (principal.kind !== "person") throw forbidden("people-chat: people only");
	return principal;
}
