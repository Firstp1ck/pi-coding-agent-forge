// The object Pi's own terminal tools open and type into terminals through (`TerminalTools` in its terminals plugin's
// `own.ts`). It is not part of Pi's public API: no public one opens a terminal with a command. Pi binds a contract only
// if it is the same to the last field, so this is the whole of it, though only four methods are used. Where a later Pi
// changes it, Run says that it can't run (`shell.ts`) and everything else goes on.
//
// The same in Pi Roam 1.10.0 and 1.12.0.

import { arr, bool, int, lit, method, obj, oneOf, opt, plugin, Server, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";

const TerminalName = str({ min: 1, max: 60, pattern: "^[^\\n\\r]+$" });
const TIMEOUT = int({ min: 0, max: 120_000 });

const TerminalWait = union([
	obj({ until: lit("quiet"), quietMs: opt(int({ min: 50, max: 60_000 })), timeoutMs: TIMEOUT }),
	obj({ until: lit("exit"), timeoutMs: TIMEOUT }),
	obj({ until: lit("match"), pattern: str({ min: 1, max: 1000 }), ignoreCase: bool(), timeoutMs: TIMEOUT }),
]);

const WINDOW = {
	window: int({ min: 1 }),
	terminal: TerminalId,
	running: bool(),
	foreground: opt(str()),
	foregroundUnknown: opt(lit(true)),
	exitCode: opt(int()),
};

const ToolRead = obj({
	...WINDOW,
	output: str(),
	screen: bool(),
	skipped: int({ min: 0 }),
	waited: opt(oneOf("quiet", "exit", "match", "timeout", "closed")),
});

const Offset = int({ min: 0 });
const CallKey = str({ min: 1, max: 200 });

const WindowTarget = union([
	obj({ kind: lit("window"), window: union([int({ min: 1 }), TerminalName]) }),
	obj({ kind: lit("terminal"), terminal: TerminalId }),
]);

export const TerminalTools = plugin("pi.terminals").remote("terminal-tools", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(
			obj({}),
			obj({ windows: arr(obj({ ...WINDOW, name: str(), location: Location, opener: oneOf("person", "agent") })) }),
		),
		open: method(
			obj({
				key: CallKey,
				location: LocationInput,
				name: opt(TerminalName),
				command: opt(str({ max: 64 * 1024 })),
				wait: opt(TerminalWait),
			}),
			ToolRead,
		),
		send: method(
			obj({
				key: CallKey,
				target: WindowTarget,
				keys: arr(str({ max: 64 * 1024 })),
				from: opt(Offset),
				wait: opt(TerminalWait),
			}),
			ToolRead,
		),
		read: method(obj({ target: WindowTarget, from: opt(Offset), wait: opt(TerminalWait) }), ToolRead),
		cursor: method(obj({ target: WindowTarget }), obj({ terminal: TerminalId, offset: Offset })),
		capture: method(
			obj({ target: WindowTarget, scrollback: int({ min: 0, max: 100_000 }) }),
			obj({ ...WINDOW, output: str() }),
		),
		close: method(
			obj({ key: CallKey, target: WindowTarget }),
			obj({ window: int({ min: 1 }), terminal: TerminalId }),
		),
	},
});
