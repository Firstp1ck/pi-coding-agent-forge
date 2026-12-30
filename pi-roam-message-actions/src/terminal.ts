// Runs a command in a new terminal of a session, on the session's worker. The same file in Message Actions and Overview,
// which are packages of their own; Overview's tests compare the two.
//
// A command runs in the shell it is written for, never in another that happens to read it: `read -r line` is a question
// in bash, and in fish it starts a program named `line`. So the terminal's own shell, whichever the person has, starts
// that shell, and nothing is typed until it is the one in front.
//
// Pi has no public way to open a terminal with a command. This calls the object Pi's own terminal tools call
// (`TerminalTools` in its terminals plugin's `own.ts`), so the terminal counts as one the agents opened: they can read
// it, and Pi's limit for theirs applies. Pi binds a contract only if it is the same to the last field, so all of it is
// here, though few of its methods are used. It is the same in Pi Roam 1.10.0 and 1.12.0.

import {
	arr,
	bool,
	type Context,
	type Host,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	plugin,
	Server,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";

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

const TerminalTools = plugin("pi.terminals").remote("terminal-tools", {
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

/** Pi's limit of running terminals the agents opened in one session. */
const LIMIT = 8;

/** The longest name a terminal gets here. */
const NAME_MAX = 40;

/** How long Pi's terminals may take to answer, in milliseconds: a contract that this Pi changed never does. */
const ANSWERS_MS = 8_000;

/** The shells a command can run in, and how each starts: bash without the person's own setup, which could replace it. */
const STARTS = { bash: "bash --norc +H", zsh: "zsh", fish: "fish" } as const;
type ShellName = keyof typeof STARTS;

/** The kind of shell a command is written for: bash or sh (`posix`), zsh or fish. */
export type Syntax = "posix" | "zsh" | "fish";

/** The shells that read each kind, the best first. */
const FITS: Readonly<Record<Syntax, readonly ShellName[]>> = {
	posix: ["bash", "zsh"],
	zsh: ["zsh"],
	fish: ["fish"],
};

/** Says which of the shells `$SHELLS` works here first. A bash before 5.1 takes no paste as one, so it doesn't count. */
const THERE = `for name in $SHELLS; do
	"$name" -c : >/dev/null 2>&1 || continue
	[ "$name" != bash ] || bash -c '[ "\${BASH_VERSINFO[0]}\${BASH_VERSINFO[1]}" -ge 51 ]' || continue
	echo "$name"
	break
done`;

/** What is waited for after a shell starts: its prompt, some milliseconds without output. */
const SETTLED = { until: "quiet", quietMs: 200, timeoutMs: 2_000 } as const;
/** How often a slow one is looked at again. */
const TRIES = 4;

/**
 * Several lines go in as one paste, which a shell takes whole: typed line by line, a command that asks something (sudo's
 * password) would read the next line as the answer.
 */
const pasted = (text: string): string => (text.includes("\n") ? `\u001b[200~${text}\u001b[201~` : text);

/** Whether `text` holds characters that don't show, or reorder what does: they could type what nobody saw. */
export const hidesSomething = (text: string): boolean =>
	/[^\P{Cc}\n\t]|[\p{Bidi_Control}\u200b-\u200d\u2060\ufeff]/u.test(text);

/**
 * What a run came to: its terminal, or why nothing ran: hidden characters in the command, no shell for it on the
 * machine, or terminals of a Pi that has others than this file knows. Any other refusal is Pi's own, and thrown.
 */
export type Ran =
	| { readonly kind: "ran"; readonly terminal: TerminalId }
	| { readonly kind: "refused"; readonly why: "hidden" | "noShell" | "noTerminals" };

/** What runs, and where. */
export type Running = {
	readonly session: SessionId;
	/** The worker's own host. */
	readonly host: Pick<Host<PiRoamPrincipal>, "root">;
	readonly open: OpenHarness;
	readonly location: Location;
	readonly name: string;
	readonly text: string;
	readonly syntax: Syntax;
	/** The terminals the caller opened here, oldest first: this one is added. */
	readonly ours: TerminalId[];
};

const refused = (why: Extract<Ran, { kind: "refused" }>["why"]): Ran => ({ kind: "refused", why });

/** Runs a command in a new terminal (see the file's head). */
export async function runInTerminal(running: Running, context: Context): Promise<Ran> {
	const { session, host, open, location, name, text, syntax, ours } = running;
	if (hidesSomething(name + text)) return refused("hidden");
	const shell = await shellFor(open, location, syntax, context);
	if (shell === undefined) return refused("noShell");
	return host.root(async (as): Promise<Ran> => {
		// The wait itself ends with the call's context, right after.
		const tools = await inTime(as.get(TerminalTools, { session }));
		if (tools === undefined) return refused("noTerminals");
		const close = (terminal: TerminalId) =>
			tools.close!({ key: crypto.randomUUID(), target: { kind: "terminal", terminal } }, as);
		const { windows } = await tools.list!({}, as);
		const theirs = windows.filter((each) => each.opener === "agent" && each.running);
		if (theirs.length >= LIMIT) {
			// The oldest one of ours that only waits at its prompt makes room.
			const idle = ours.find((terminal) => theirs.some((each) => each.terminal === terminal && isIdle(each)));
			if (idle !== undefined) await close(idle);
		}
		const opening = { location, name: name.trim().slice(0, NAME_MAX), command: STARTS[shell], wait: SETTLED };
		let now = await tools.open!({ key: crypto.randomUUID(), ...opening }, as);
		const { terminal } = now;
		const target = { kind: "terminal", terminal } as const;
		for (let tries = 0; now.foreground !== shell && now.running && tries < TRIES; tries += 1)
			now = await tools.read!({ target, wait: SETTLED }, as);
		if (now.foreground !== shell) {
			await close(terminal);
			return refused("noShell");
		}
		ours.push(terminal);
		await tools.send!({ key: crypto.randomUUID(), target, keys: [pasted(text), "Enter"] }, as);
		return { kind: "ran", terminal };
	}, context);
}

/** What `wait` gives, or nothing once `ANSWERS_MS` passed. */
async function inTime<T>(wait: Promise<T>): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => {
		timer = setTimeout(() => resolve(undefined), ANSWERS_MS);
	});
	try {
		return await Promise.race([wait, late]);
	} finally {
		clearTimeout(timer);
	}
}

/** The shell on `location`'s machine that reads `syntax`; none where none works or that can't be told. */
async function shellFor(
	open: OpenHarness,
	location: Location,
	syntax: Syntax,
	context: Context,
): Promise<ShellName | undefined> {
	let said = "";
	const onOutput = (part: string) => {
		said += part;
	};
	const env = await open.env(location, context);
	await env?.exec(["sh", "-c", THERE], { timeout: 5, env: { SHELLS: FITS[syntax].join(" ") }, onOutput }, context);
	return FITS[syntax].find((name) => name === said.trim());
}

/** Whether a terminal waits at a prompt: its own shell's, or that of the shell a run started in it. */
const isIdle = (each: { readonly foreground?: string; readonly foregroundUnknown?: true }): boolean =>
	each.foregroundUnknown === undefined && (each.foreground === undefined || Object.hasOwn(STARTS, each.foreground));
