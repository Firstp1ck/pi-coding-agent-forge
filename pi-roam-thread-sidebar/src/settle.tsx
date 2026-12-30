// Settling from the page: in a card's menu, for every way to reach it, and as a button on a card under the pointer.

import { forbidden, sessionOf, withTicks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { useMemo } from "react";
import type { Offered, SessionDetails } from "./details.ts";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { threadSidebar } from "./plugin.ts";
import { MAY_SETTLE, Reopening, Settling } from "./settlement.ts";
import styles from "./threads.module.css";

/** What can be done on a session now: reopening settlement `revision`, or settling it. A refusal says why. */
export function useOffered(id: WorkspaceId, revision: number | undefined): Offered {
	const host = useHost();
	return useMemo<Offered>(() => {
		const session = sessionOf(id);
		if (revision !== undefined)
			return {
				act: "reopen",
				run: (context) => host.root(async (ctx) => (await ctx.get(Reopening, { session })).reopen({ revision }, ctx), context),
			};
		return {
			act: "settle",
			run: (context) =>
				host.root(async (ctx) => {
					const settling = withTicks(await ctx.get(Settling, { session }), MAY_SETTLE);
					if (settling === undefined) throw forbidden("thread-sidebar: may not settle here");
					return settling.settle(ctx);
				}, context),
		};
	}, [host, id, revision]);
}

/** Menu items on the rows the list shows as cards, one of the two where the reader may. */
export function settleActions(details: SessionDetails): readonly RailAction[] {
	const action = (act: Offered["act"]): RailAction => ({
		id: threadSidebar.id(act),
		title: messages.message(act),
		icon: () => <Icon name={act} />,
		order: 80,
		appliesTo: (row) => row.kind === "workspace" && details.acts(row.workspace)?.settling?.act === act,
		run: async (row, context) => {
			const offered = row.kind === "workspace" ? details.acts(row.workspace)?.settling : undefined;
			if (offered?.act === act) await offered.run(context);
		},
	});
	return [action("settle"), action("reopen")];
}

/** The pointer's shortcut. The keyboard and a finger have the menu, so it is no stop of its own. */
export function SettleButton({ offered }: { readonly offered: Offered }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<button
				aria-label={t(offered.act)}
				className={styles.settle}
				data-thread-settle={offered.act}
				disabled={action.pending}
				onClick={() => action.run(offered.run)}
				tabIndex={-1}
				title={t(offered.act)}
				type="button"
			>
				<Icon name={offered.act} />
			</button>
			{action.error === undefined ? null : (
				<div className={styles.refused} data-thread-refused="">
					<ErrorLine text={action.error} />
				</div>
			)}
		</>
	);
}
