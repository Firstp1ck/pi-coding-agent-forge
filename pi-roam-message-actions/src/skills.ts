// Where a skill's instructions are, on the session's worker: asked of Pi's own expander for skill mentions, so the file
// is the one the agent would get for that name (its folder, the skills switches, the first of two with one name).

import { checkValue, type FacetHost, type JsonValue, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type ExpandAt, MentionExpanders } from "@earendil-works/pi-roam/v1/worker/mentions";
import { SKILL, Skills } from "./own.ts";
import { opened, registriesOf } from "./session.ts";

/** What the expander may read. Its text is left aside: only the path it read is wanted. */
const BUDGET = { bytes: 50 * 1024, lines: 2_000, images: 0 } as const;

/** Serves `Skills` on the session's worker. */
export function serveSkills(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Skills,
		(_params, _principal, _admitted, self) => {
			const registries = registriesOf(self);
			const runtime = self.registry(WorkerRuntime);
			const expanders = self.registry(MentionExpanders);
			return {
				file: async ({ conversation, name }, ctx) => {
					const { open } = await opened(registries, ctx);
					const expander = [...expanders.value].find(([type]) => type === SKILL)?.[1].value;
					const location = await open.location(conversation, ctx);
					const subject: JsonValue = { name };
					if (expander === undefined || open.objects === undefined || location === undefined) return null;
					if (checkValue(expander.type.subject, subject) !== undefined) return null;
					const at: ExpandAt = {
						objects: open.objects,
						conversation,
						// The location read above, not a newer one: the path is one on its machine.
						tools: async (context) => {
							const env = await open.env(location, context);
							return env === undefined ? undefined : { location, env };
						},
						envAt: (elsewhere, context) => open.env(elsewhere, context),
					};
					const read = await runtime.value.host.root((own) => expander.worker.expand(subject, at, BUDGET, own), ctx);
					const path = read.kind === "expanded" ? read.attributes.find(([key]) => key === "path")?.[1] : undefined;
					return path === undefined ? null : { machine: location.machine, path };
				},
			};
		},
		{ admit: admitBySessionAccess(Skills) },
	);
}
