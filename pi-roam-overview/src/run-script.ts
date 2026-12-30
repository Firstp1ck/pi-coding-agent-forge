// `ScriptTerminal` on the session's worker: a project script in a new terminal (`terminal.ts`).

import { allow, constant, deny, type FacetHost, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ScriptTerminal } from "./script-terminal.ts";
import { runInTerminal } from "./terminal.ts";

/** Serves `ScriptTerminal` on the session's worker. */
export function serveScriptTerminal(host: FacetHost<PiRoamPrincipal>): void {
	const ours: TerminalId[] = [];
	host.serve(
		ScriptTerminal,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const runtime = self.registry(WorkerRuntime);
			return {
				run: async ({ location, name, command }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					await open.ready(ctx);
					const { host } = runtime.value;
					return runInTerminal({ session, host, open, location, name, text: command, syntax: "posix", ours }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("Overview server only")),
		},
	);
}
