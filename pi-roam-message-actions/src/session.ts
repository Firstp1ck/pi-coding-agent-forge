// The session on its worker, as this plugin's objects read it.

import {
	type Context,
	invalid,
	type PiRoamPrincipal,
	type RegistryValue,
	type Self,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId, EntryId, EntryRecord, Tx } from "@earendil-works/pi-roam/v1/worker";
import { type KnownSettings, type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";

export type Registries = {
	readonly harness: RegistryValue<OpenHarness | undefined>;
	readonly settings: RegistryValue<SessionSettings | undefined | null>;
};

export const registriesOf = (self: Pick<Self<PiRoamPrincipal>, "registry">): Registries => ({
	harness: self.registry(SessionHarness),
	settings: self.registry(SessionSettings),
});

/** The open harness, ready, the session's settings and its main conversation. */
export async function opened({ harness, settings }: Registries, context: Context) {
	const open = (await until(harness, (value) => value !== undefined, context))!;
	await open.ready(context);
	const known = await until(settings, (value) => value !== undefined, context);
	if (known?.known !== true) throw invalid("args", "message-actions: this worker has no session's settings");
	return { open, known: known as KnownSettings, main: conversationId(known.main) };
}

/** Entry `id` as `conversation` sees it: a session's entries share one count, so an id alone says nothing. */
export async function entryIn(tx: Tx, conversation: ConversationId, id: EntryId): Promise<EntryRecord | undefined> {
	return (await tx.scanEntries({ conversationId: conversation, minEntryId: id, maxEntryId: id }, 1)).items[0];
}

/** The entry right before `id` in `conversation`. */
export async function entryBefore(tx: Tx, conversation: ConversationId, id: EntryId): Promise<EntryId | undefined> {
	const before = { conversationId: conversation, maxEntryId: (id - 1) as EntryId };
	return id === 1 ? undefined : (await tx.scanEntries(before, 1)).items[0]?.id;
}
