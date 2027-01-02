import { allow, constant, defineFacet, deny, until } from "@earendil-works/pi-roam/v1";
import type { EntryDraft } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Seed } from "./own.ts";

export default defineFacet((host) => {
	host.serve(
		Seed,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				append: async ({ entries }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					const root = await open.durable.root(ctx);
					return open.durable.commit(async (tx) => {
						const ids: unknown[] = [];
						for (const entry of entries) ids.push((await tx.appendEntry(root.id, entry as EntryDraft)).id);
						return { ids };
					}, ctx);
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? allow({}) : deny("seed: the server alone")) },
	);
});
