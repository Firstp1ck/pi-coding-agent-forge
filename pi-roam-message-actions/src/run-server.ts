// Run on the server: whether the person who asks may use the machine, as for a terminal they open themselves; then the
// session's worker opens it.

import {
	allow,
	constant,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { messages } from "./messages.ts";
import { Runs, Shell } from "./own.ts";

/** Serves `Runs` on the server. */
export function serveRuns(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Runs,
		({ session }, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const things = self.get(Things, {});
			return {
				run: async (command, ctx) => {
					if (ctx.principal?.kind !== "person") throw forbidden("message-actions: a person runs a command");
					const caller = callerOfPrincipal(ctx.principal);
					// The session's place is where the machine's answer is read: none for someone who isn't in it.
					return runtime.value.host.root(async (root) => {
						const shell = await root.get(Shell, { session });
						const location = await shell.place!({ conversation: command.conversation }, root);
						if (location === null) throw invalid("args", "message-actions: no folder", { message: messages.message("nowhere") });
						checkMachine(location.machine, caller, await machineAnswer(things, session, location.machine, caller, root));
						return shell.run!(command, root);
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("message-actions: a person runs a command")),
		},
	);
}
