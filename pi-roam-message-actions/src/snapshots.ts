// When the files are saved: before the agent first reads a person's message, so also before a steering message in the
// middle of a run; and when a run's end is noted. The main conversation's alone: only its messages can be edited.

import type { Context } from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	AssistantEntry,
	defineExtension,
	type EntryId,
	type Extension,
	GenerationTask,
	hook,
	type HookApi,
	ToolResultEntry,
} from "@earendil-works/pi-roam/v1/worker";
import { noteEnd, type Place, saveFiles } from "./files.ts";
import { messageActionsPlugin } from "./plugin.ts";

/** The hooks, over the session's main conversation as `main` finds it at the call. */
export function snapshots(main: () => Place | undefined): Extension {
	const at = (conversation: HookApi["conversationId"]) => {
		const place = main();
		return place !== undefined && conversationId(place.conversation) === conversation ? place : undefined;
	};
	return defineExtension({
		name: messageActionsPlugin.id("snapshots"),
		hooks: [
			hook(GenerationTask, {
				beforeRequest: async (_request, api, context) => {
					const place = at(api.conversationId);
					const entries = place === undefined ? [] : await unread(api, context);
					if (place !== undefined && entries.length > 0) await saveFiles(place, entries, context);
					return undefined;
				},
				onRunEnd: async (_end, api, context) => {
					const place = at(api.conversationId);
					if (place !== undefined) await noteEnd(place, context);
				},
			}),
		],
	});
}

/** The people's messages the agent hasn't acted on: those after its newest answer or tool result. */
async function unread(api: HookApi, context: Context): Promise<EntryId[]> {
	const found: EntryId[] = [];
	const { items } = await api.entries({}, 50, undefined, context);
	for (const entry of items) {
		if (AssistantEntry.is(entry) || ToolResultEntry.is(entry)) break;
		if (inputAuthor(entry)?.kind === "person") found.push(entry.id);
	}
	return found;
}
