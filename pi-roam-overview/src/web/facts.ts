// What the launcher and the Browser surface read on the conversation's machine, without the card around them. A surface
// out of sight reads nothing.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type DevServer, Overview, type PullRequestRead } from "../contract.ts";
import { type Loaded, useLoaded } from "./context.ts";

const NO_READ = [] as const;

export type Facts = {
	/** Whether the folder is in a repository; `undefined` until read. */
	readonly git: boolean | undefined;
	readonly pullRequest: PullRequestRead | undefined;
	/** The programs listening below the folder, while it is on the device this page's `localhost` names. */
	readonly servers: readonly DevServer[];
	/** The conversation works in no folder: there is nothing to read. */
	readonly nowhere: boolean;
	/** Why nothing could be read. */
	readonly error: string | undefined;
};

export function useFacts(session: SessionId, conversation: ConversationKey, wants: { pullRequest: boolean }): Facts {
	const shown = usePaneShown();
	const where = useConversationLocation(session, conversation);
	const hold = useHeld(Overview, { workspace: session }, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const at = where.kind === "ready" ? where.chosen : null;
	const key = held === undefined || at === null ? undefined : `${at.machine}\n${at.folder}`;
	const read = shown ? key : undefined;
	const snapshot = useLoaded(action, read, (ctx) => held!.plain.snapshot({ at: at! }, ctx), 60_000);
	const { value } = snapshot;
	const git = value === undefined ? undefined : value.git !== null;
	const local = value?.thisDevice === true && value.platform === "posix";
	const servers = useLoaded(action, local ? read : undefined, (ctx) => held!.plain.servers({ at: at! }, ctx), 5_000);
	const pullRequest: Loaded<PullRequestRead> = useLoaded(
		action,
		wants.pullRequest && git === true ? read : undefined,
		(ctx) => held!.plain.pullRequest({ at: at! }, ctx),
		60_000,
	);
	const refusal = [hold, where].find((each) => each.kind === "failed" || each.kind === "unavailable");
	const refused =
		refusal?.kind === "failed" ? refusal.error : refusal?.kind === "unavailable" ? refusal.why : undefined;
	return {
		nowhere: where.kind === "ready" && where.chosen === null,
		git,
		pullRequest: git === false ? { kind: "none" } : pullRequest.value,
		servers: servers.value ?? [],
		error: refused ?? (value === undefined ? snapshot.error : pullRequest.error),
	};
}
