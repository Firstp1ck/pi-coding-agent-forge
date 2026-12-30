import { lit, method, obj, oneOf, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { overviewPlugin } from "./plugin.ts";

/** Starts a project script in a terminal. Only the Overview server calls it, after checking the person's Use. */
export const ScriptTerminal = overviewPlugin.remote("script-terminal", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		run: method(
			obj({ location: Location, name: str({ min: 1, max: 100 }), command: str({ min: 1, max: 4000 }) }),
			union([
				obj({ kind: lit("ran"), terminal: TerminalId }),
				obj({ kind: lit("refused"), why: oneOf("hidden", "noShell", "noTerminals") }),
			]),
		),
	},
});
