// The server facet: the store, and `PeopleChat` for the people the session's agent lets in. An agent or a session's
// worker is refused whatever its rights are.

import {
	type Admission,
	allow,
	constant,
	defineFacet,
	deny,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerKey, ServerRuntime, SessionAccess, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { PeopleChat } from "./contract.ts";
import { messages } from "./messages.ts";
import { AskForChat } from "./request.ts";
import { open } from "./sealing.ts";
import { sharedText } from "./shared-text.ts";
import { Store, serveStore } from "./store.ts";

const PAGE = 50;

type Decision = Admission<{ granted: ("read" | "send" | "configure")[] }>;
const REFUSED = deny("people-chat: only people who can read this session");
const READER: Decision = allow({ granted: ["read"] });
const WRITER: Decision = allow({ granted: ["read", "send"] });
const EDITOR: Decision = allow({ granted: ["read", "send", "configure"] });

export default defineFacet((host, facet) => {
	serveRequestTypes(facet, [AskForChat]);
	serveStore(host);
	host.serve(
		PeopleChat,
		({ session }, principal, _admitted, self) => {
			const store = self.get(Store, {});
			const runtime = self.registry(ServerRuntime);
			const me = personOf(principal);
			const list = self.list("messages", [[store.messages.ofSession, { session }]], { first: PAGE });
			const locks = self.liveQuery(store.locks.ofSession, { session }, { first: 1 });
			return {
				list: () => list.value,
				lock: () => self.derive([locks], ([found]) => found.rows[0] ?? null),
				more: (ctx) => list.more(ctx),
				start: ({ lock }, ctx) => store.start({ session, lock }, ctx),
				startOver: ({ salt }, ctx) => store.startOver({ session, salt }, ctx),
				say: ({ salt, box }, ctx) => store.add({ session, person: me.person, name: me.name, salt, box }, ctx),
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
