// Run on the session's worker: a new terminal where the conversation works, the command typed into it.
//
// A block runs in the shell it is written for, never in another that happens to read it: `read -r line` is a question in
// bash, and in fish it starts a program named `line`. So the terminal's own shell, whichever the person has, starts that
// shell, and nothing is typed until it is the one in front.
//
// Pi has no documented way to open a terminal with a command. This calls the object its own terminal tools call, so the
// terminal counts as one the agents opened: they can read it, and Pi's limit for theirs applies.

import {
	allow,
	constant,
	type Context,
	type Ctx,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Command, hidesSomething } from "./commands.ts";
import { messages } from "./messages.ts";
import { Shell } from "./own.ts";
import { opened, registriesOf } from "./session.ts";
import { TerminalTools } from "./terminal-tools.ts";

/** Pi's limit of running terminals the agents opened in one session. */
const LIMIT = 8;

/** The longest name a terminal gets: the start of its command. */
const NAME_MAX = 40;

/** Serves `Shell` on the session's worker. */
export function serveShell(host: FacetHost<PiRoamPrincipal>): void {
	/** The terminals opened here, oldest first. */
	const ours: TerminalId[] = [];
	host.serve(
		Shell,
		({ session }, _principal, _admitted, self) => {
			const registries = registriesOf(self);
			const runtime = self.registry(WorkerRuntime);
			return {
				place: async ({ conversation }, ctx) => (await (await opened(registries, ctx)).open.location(conversation, ctx)) ?? null,
				run: async ({ conversation, text, syntax }, ctx) => {
					if (hidesSomething(text)) throw invalid("args", "message-actions: hidden characters", { message: messages.message("unseen") });
					const { open } = await opened(registries, ctx);
					const location = await open.location(conversation, ctx);
					if (location === undefined) throw invalid("args", "message-actions: no folder", { message: messages.message("nowhere") });
					const shell = await shellFor(open, location, syntax, ctx);
					if (shell === undefined) throw noShell(syntax);
					return runtime.value.host.root(async (as) => {
						const tools = await toolsOf(session, as);
						const { windows } = await tools.list!({}, as);
						const theirs = windows.filter(({ opener, running }) => opener === "agent" && running);
						if (theirs.length >= LIMIT) {
							// The oldest one of ours that only waits at its prompt makes room.
							const idle = ours.find((terminal) => theirs.some((each) => each.terminal === terminal && isIdle(each)));
							if (idle !== undefined) await tools.close!({ key: crypto.randomUUID(), target: { kind: "terminal", terminal: idle } }, as);
						}
						const name = text.split("\n").find((line) => /^\s*[^\s#]/.test(line))!.trim().slice(0, NAME_MAX);
						let now = await tools.open!({ key: crypto.randomUUID(), location, name, command: STARTS[shell], wait: SETTLED }, as);
						const { terminal } = now;
						const target = { kind: "terminal", terminal } as const;
						for (let tries = 0; now.foreground !== shell && now.running && tries < TRIES; tries += 1)
							now = await tools.read!({ target, wait: SETTLED }, as);
						if (now.foreground !== shell) {
							await tools.close!({ key: crypto.randomUUID(), target }, as);
							throw noShell(syntax);
						}
						ours.push(terminal);
						await tools.send!({ key: crypto.randomUUID(), target, keys: [pasted(text), "Enter"] }, as);
						return { terminal };
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("message-actions: the server alone runs a command")),
		},
	);
}

/** How long Pi's terminals may take to answer, in milliseconds: a contract this Pi changed never does. */
const ANSWERS = 8_000;

/** Pi's terminals of `session`; refused in the person's words where this Pi has others than this plugin knows. */
async function toolsOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<never>((_resolve, reject) => {
		const refusal = invalid("args", "message-actions: Pi's terminals don't answer", { message: messages.message("noTerminals") });
		timer = setTimeout(() => reject(refusal), ANSWERS);
	});
	try {
		// The wait itself ends with the call's context, right after.
		return await Promise.race([ctx.get(TerminalTools, { session }), late]);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Several lines go in as one paste, which a shell takes whole: typed line by line, a command that asks something (sudo's
 * password) would read the next line as the answer.
 */
const pasted = (text: string): string => (text.includes("\n") ? `\u001b[200~${text}\u001b[201~` : text);

/** The shells a block can run in, and how each starts: bash without the person's own setup, which could replace it. */
const STARTS = { bash: "bash --norc +H", zsh: "zsh", fish: "fish" } as const;
type ShellName = keyof typeof STARTS;

/** The shells that read a block, the best first. */
const FITS: Readonly<Record<Command["syntax"], readonly ShellName[]>> = { posix: ["bash", "zsh"], zsh: ["zsh"], fish: ["fish"] };

/** Says which of the shells `$SHELLS` is there first. A bash before 5.1 takes no paste as one, so it doesn't count. */
const THERE = `for name in $SHELLS; do
	command -v "$name" >/dev/null 2>&1 || continue
	[ "$name" != bash ] || bash -c '[ "\${BASH_VERSINFO[0]}\${BASH_VERSINFO[1]}" -ge 51 ]' || continue
	echo "$name"
	break
done`;

/** The shell on the conversation's machine that reads `syntax`; none where none is there or that can't be told. */
async function shellFor(open: OpenHarness, location: Location, syntax: Command["syntax"], context: Context): Promise<ShellName | undefined> {
	let said = "";
	const options = { timeout: 5, env: { SHELLS: FITS[syntax].join(" ") }, onOutput: (part: string) => void (said += part) };
	const env = await open.env(location, context);
	await env?.exec(["sh", "-c", THERE], options, context);
	return FITS[syntax].find((name) => name === said.trim());
}

const noShell = (syntax: Command["syntax"]) =>
	invalid("args", `message-actions: no shell for ${syntax}`, { message: messages.message("noShell", syntax === "posix" ? "bash" : syntax) });

/** Whether a terminal waits at a prompt: its own shell's, or that of the shell Run started in it. */
const isIdle = ({ foreground, foregroundUnknown }: { readonly foreground?: string; readonly foregroundUnknown?: true }): boolean =>
	foregroundUnknown === undefined && (foreground === undefined || Object.hasOwn(STARTS, foreground));

/** What is waited for after a shell starts: its prompt, some milliseconds without output. */
const SETTLED = { until: "quiet", quietMs: 200, timeoutMs: 2_000 } as const;
/** How often a slow one is looked at again. */
const TRIES = 4;
