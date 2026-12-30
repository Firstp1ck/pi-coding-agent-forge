// Offers running a command to the answers of a conversation's view, while the reader may use the machine it works on,
// and shows the terminal beside the conversation. Draws nothing.

import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { Runs } from "./own.ts";
import type { InView } from "./view-part.tsx";
import { offer } from "./views.ts";

const NO_READ = [] as const;

export function OfferRun({ session, conversation, view }: InView) {
	const side = useSessionSide();
	const where = useConversationLocation(session, conversation);
	const machines = useMachines(session);
	const machine = where.kind === "ready" ? where.chosen?.machine : undefined;
	const may =
		side !== undefined &&
		machine !== undefined &&
		machines.kind === "ready" &&
		machines.rows.some((row) => row.machine === machine && row.access === "use");
	const runs = useHeld(Runs, may ? { session } : undefined, NO_READ);
	const held = runs.kind === "ready" ? runs.held : undefined;
	const { overlap } = useAction(held);
	useEffect(() => {
		if (held === undefined || side === undefined) return;
		return offer(view, "run", async (command) => {
			const ran = await overlap((ctx) => held.plain.run({ conversation, ...command }, ctx));
			if (ran.kind === "failed") return ran.error;
			side.open(TerminalsPane, ran.value.terminal);
			return undefined;
		});
	}, [view, held, overlap, side, conversation]);
	return null;
}
