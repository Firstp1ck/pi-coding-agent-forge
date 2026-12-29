// The git branch checked out in a session's folder, read through the version control plugin's public contract as the
// person looking. The host decides each read by session and machine, so every card reads for its own session and shows
// only that: nothing is shared between sessions or kept after the hold, the location or the person's access changed.

import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useEffect, useMemo, useState } from "react";
import { type BranchRead, branchIn, readBranch } from "./branch-read.ts";

const NO_READ = [] as const;

/** What the person may do on `machine` at `session`, live; `undefined`: nothing, or not known yet. */
export function useMachineAccess(session: SessionId, machine: Location["machine"] | undefined): "use" | "read" | undefined {
	const machines = useMachines(session);
	const access = machines.kind === "ready" ? machines.rows.find((row) => row.machine === machine)?.access : undefined;
	return access === "none" ? undefined : access;
}

/**
 * The branch in `at`, `session`'s location (`undefined`: none to read, not read yet, or refused). Read when it is first
 * asked for and again at each new activity of the session (`touchedAt`). `access`: the person's on that machine, live: a
 * change starts over, none reads nothing.
 */
export function useBranch(
	session: SessionId,
	at: Location | undefined,
	access: "use" | "read" | undefined,
	touchedAt: EpochMs,
): string | undefined {
	const machine = at?.machine;
	const folder = at?.folder;
	const vcs = useHeld(Vcs, access !== undefined && at !== undefined ? { session } : undefined, NO_READ);
	const held = vcs.kind === "ready" ? vcs.held : undefined;
	const review = held?.plain;
	const { overlap } = useAction(held);
	// A new object whenever anything the host's answer rests on is another one.
	const scope = useMemo(
		() =>
			access === undefined || review === undefined || machine === undefined || folder === undefined
				? undefined
				: { session, access, review, at: { machine, folder } },
		[session, access, review, machine, folder],
	);
	const [read, setRead] = useState<BranchRead<NonNullable<typeof scope>>>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `touchedAt`: new activity reads again.
	useEffect(() => {
		if (scope === undefined) return;
		return readBranch(
			async () => await overlap((ctx) => scope.review.stack({ at: scope.at }, ctx)),
			(branch) => setRead({ scope, branch }),
		);
	}, [scope, overlap, touchedAt]);
	return branchIn(read, scope);
}
