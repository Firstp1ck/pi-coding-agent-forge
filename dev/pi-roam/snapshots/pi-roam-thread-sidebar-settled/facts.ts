// What a card and its details say about where a session works and what answers in it: read once per card, as the person
// looking, from the session's own agent thing. Every fact goes with the hold or the grant it came from.

import { idOf, type EpochMs, type KindName, type SessionId } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { useTargetNames, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useBranch, useMachineAccess } from "./branches.ts";
import { MAY_SETTLE } from "./settlement.ts";

/** Each left out while it loads, where there is none and where the reader may not know it. */
export type Facts = {
	readonly machine: { readonly name: string; readonly local: boolean } | undefined;
	/** The folder chosen for the session's main conversation, as its machine writes it. */
	readonly folder: string | undefined;
	readonly branch: string | undefined;
	/** The chosen model's id: its title is in the provider's catalog, which a look at a card must not fetch. */
	readonly model: string | undefined;
	readonly provider: { readonly kind: KindName; readonly name: string } | undefined;
	/** Whether the reader may settle and reopen the session. Its server and worker decide it again at each call. */
	readonly maySettle: boolean;
};

const AGENT_READ = ["model", "settings", "main"] as const;

export function useFacts(session: SessionId, touchedAt: EpochMs): Facts {
	const where = useConversationLocation(session, undefined);
	const at = where.kind === "ready" && where.chosen !== null ? where.chosen : undefined;
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	// Only the session's own agent: a row from above belongs to another place.
	const agent = useThing(AgentKind, session, nearest?.from === null ? idOf(AgentKind, nearest) : undefined, AGENT_READ);
	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const main = data?.main;
	const choice = data?.settings.rows.find((row) => row.conversation === main)?.model ?? data?.model ?? undefined;
	const { things } = useTargetNames({ things: [at?.machine, choice?.provider].filter((id) => id !== undefined) });
	const machine = at === undefined ? undefined : things.get(at.machine);
	const local = machine?.kind === ThisDevice.name;
	const access = useMachineAccess(session, at?.machine);
	// Only on this device: a glance at the list never connects to another machine.
	const branch = useBranch(session, local ? at : undefined, access, touchedAt);
	const provider = choice === undefined ? undefined : things.get(choice.provider);
	return {
		machine: machine === undefined ? undefined : { name: machine.name, local },
		// With the machine: whoever may do nothing on it learns no path on it here.
		folder: machine === undefined || access === undefined ? undefined : at?.folder,
		branch,
		model: choice?.model,
		provider: provider === undefined ? undefined : { kind: provider.kind, name: provider.name },
		maySettle: agent.kind === "ready" && agent.held.can[MAY_SETTLE] !== undefined,
	};
}
