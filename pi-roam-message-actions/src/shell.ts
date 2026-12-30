// Run on the session's worker: an answer's command in a new terminal where the conversation works (`terminal.ts`).

import { allow, constant, deny, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { messages } from "./messages.ts";
import { Shell } from "./own.ts";
import { opened, registriesOf } from "./session.ts";
import { runInTerminal } from "./terminal.ts";

/** Serves `Shell` on the session's worker. */
export function serveShell(host: FacetHost<PiRoamPrincipal>): void {
	const ours: TerminalId[] = [];
	host.serve(
		Shell,
		({ session }, _principal, _admitted, self) => {
			const registries = registriesOf(self);
			const runtime = self.registry(WorkerRuntime);
			return {
				place: async ({ conversation }, ctx) => (await (await opened(registries, ctx)).open.location(conversation, ctx)) ?? null,
				run: async ({ conversation, text, syntax }, ctx) => {
					const { open } = await opened(registries, ctx);
					const location = await open.location(conversation, ctx);
					if (location === undefined) throw invalid("args", "message-actions: no folder", { message: messages.message("nowhere") });
					const name = text.split("\n").find((line) => /^\s*[^\s#]/.test(line)) ?? text;
					const ran = await runInTerminal({ session, host: runtime.value.host, open, location, name, text, syntax, ours }, ctx);
					if (ran.kind === "ran") return { terminal: ran.terminal };
					const shell = syntax === "posix" ? "bash" : syntax;
					const why = ran.why === "noShell" ? messages.message("noShell", shell) : messages.message(ran.why === "hidden" ? "unseen" : "noTerminals");
					throw invalid("args", `message-actions: ${ran.why}`, { message: why });
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("message-actions: the server alone runs a command")),
		},
	);
}
