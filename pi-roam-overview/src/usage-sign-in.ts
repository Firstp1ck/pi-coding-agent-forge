// The sign-in Claude Code keeps on a machine, and its renewal once expired, which `claude` does itself: the plugin
// never sends the refresh token nor writes the file.

import {
	appendedPath,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	type FolderPath,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { shellIn } from "./shell.ts";

type Settled = { readonly kind: "valid"; readonly token: string } | { readonly kind: "none"; readonly why: string };
type SignIn = Settled | { readonly kind: "expired" };

const none = (why: string): Settled => ({ kind: "none", why });

const UNREADABLE = "Claude Code's sign-in file can't be read";
const BY_HAND = "The sign-in expired: run claude on the machine to renew it";
const NOT_FOUND = "The sign-in expired, and claude was not found on the machine to renew it";
const NOT_RENEWED = "The sign-in expired, and claude couldn't renew it: run claude on the machine";
const UNDER_WAY = "The sign-in expired, and claude may still be renewing it: the card looks again by itself";

async function readSignIn(host: MachineHost, context: Context): Promise<SignIn> {
	const path = appendedPath(host.home as FolderPath, ".claude/.credentials.json");
	const read = path === undefined ? undefined : await host.env.readTextFile(path, context);
	context.abortSignal?.throwIfAborted();
	if (!read?.ok) return none(read?.error.code === "not_found" ? "No Claude Code sign-in on this machine" : UNREADABLE);
	let oauth: { accessToken?: unknown; expiresAt?: unknown } | undefined;
	try {
		oauth = JSON.parse(read.value).claudeAiOauth;
	} catch {
		return none(UNREADABLE);
	}
	// `claude` empties a sign-in its issuer no longer takes.
	if (oauth === undefined || oauth?.accessToken === "")
		return none("Claude Code is not signed in with a subscription: run claude on the machine to sign in");
	const { accessToken: token, expiresAt } = oauth ?? {};
	if (typeof token !== "string" || typeof expiresAt !== "number" || !Number.isFinite(expiresAt))
		return none(UNREADABLE);
	return expiresAt > Date.now() ? { kind: "valid", token } : { kind: "expired" };
}

/**
 * `claude auth status` renews an expired sign-in before it answers. It sends nothing to a model and starts no hooks or
 * MCP servers. Its answer names the account, so it is dropped on the machine. The variables would have it use another
 * sign-in than the file's, and a server started by a service manager has a short `PATH`.
 *
 * A `claude` killed between its issuer's answer and its write loses the sign-in, and an environment kills what a command
 * started when it times out or its connection closes: Node's its process group, a pi-env daemon its whole session. So
 * `claude` runs in a session of its own (by perl on macOS, which has no `setsid`) or not at all, and only the wait for
 * it, about 20 s, can end early. It gives up on a silent issuer by itself in about 8.
 */
const RENEW = `
unset CLAUDE_CONFIG_DIR CLAUDE_SECURESTORAGE_CONFIG_DIR CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CODE_SIMPLE \\
	CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_USE_FOUNDRY CLAUDE_CODE_USE_ANTHROPIC_AWS \\
	ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN
PATH="$PATH:$HOME/.local/bin:$HOME/.claude/local:/usr/local/bin:/opt/homebrew/bin"
command -v claude >/dev/null 2>&1 || exit 3
set -- claude auth status --json
if command -v setsid >/dev/null 2>&1; then set -- setsid "$@"
elif command -v perl >/dev/null 2>&1; then set -- perl -MPOSIX -e 'POSIX::setsid() > 0 and exec @ARGV' "$@"
else exit 4; fi
"$@" </dev/null >/dev/null 2>&1 &
tries=0
while kill -0 $! 2>/dev/null; do
	[ $tries -lt 100 ] || exit 5
	tries=$((tries + 1))
	sleep 0.2
done`;

/** What an expired sign-in means by `RENEW`'s exit code; any other: the wait ended before `claude` did. */
const WHY: Record<number, string> = { 0: NOT_RENEWED, 3: NOT_FOUND, 4: BY_HAND };

/** In seconds, as an environment's `exec` takes it: above the script's own wait. */
const EXEC_SECONDS = 30;
const READ_MS = 10_000;

/** `why` it isn't renewed, if so, and whether `claude` was started for it. */
type Outcome = { readonly why: string | undefined; readonly started: boolean };

/** Has `claude` renew an expired sign-in; starts nothing once `wanted` is false. */
async function renew(host: MachineHost, wanted: () => boolean): Promise<Outcome> {
	// No reader's context: one that leaves must not end the wait of the others.
	const read = () => readSignIn(host, withAbortSignal(AbortSignal.timeout(READ_MS), BACKGROUND_CONTEXT));
	let started = false;
	try {
		// Renewed since the caller read it, by another reader or the person's own `claude`.
		const before = await read();
		if (before.kind !== "expired") return { why: before.kind === "none" ? before.why : undefined, started };
		if (host.platform === "windows" || !wanted()) return { why: BY_HAND, started };
		started = true;
		const folder = appendedPath(host.home as FolderPath, ".claude") ?? host.home;
		const shell = shellIn(host.env, folder, BACKGROUND_CONTEXT);
		const { code } = await shell.sh(RENEW, [], { timeout: EXEC_SECONDS, env: { HOME: host.home } });
		// `claude` exits 0 for a failed renewal too: the file alone tells.
		const after = await read();
		if (after.kind === "valid") return { why: undefined, started };
		return { why: after.kind === "none" && code === 0 ? after.why : (WHY[code] ?? UNDER_WAY), started };
	} catch {
		return { why: started ? UNDER_WAY : UNREADABLE, started };
	}
}

/** The wait after `failures` failed attempts in a row: 1 minute, doubled each time up to 30. */
const waitAfter = (failures: number) => Math.min(30, 2 ** (failures - 1)) * 60_000;

/**
 * Claude's sign-in by machine, renewed when it expired. Readers at the same time share one attempt; after a failed one
 * its answer stands until the next may start, or until the file holds a valid sign-in.
 */
export function claudeSignIns() {
	const running = new Map<string, { readonly readers: Context[]; readonly why: Promise<string | undefined> }>();
	const failed = new Map<string, { readonly times: number; readonly until: number; readonly why: string }>();
	const renewed = async (machine: string, host: MachineHost, context: Context): Promise<string | undefined> => {
		const last = failed.get(machine);
		if (last !== undefined && Date.now() < last.until) return last.why;
		let attempt = running.get(machine);
		if (attempt === undefined) {
			const readers: Context[] = [];
			const wanted = () => readers.some((each) => !each.abortSignal?.aborted);
			const why = renew(host, wanted).then((outcome) => {
				running.delete(machine);
				const times = (last?.times ?? 0) + 1;
				if (outcome.why === undefined) failed.delete(machine);
				else if (outcome.started)
					failed.set(machine, { times, until: Date.now() + waitAfter(times), why: outcome.why });
				return outcome.why;
			});
			attempt = { readers, why };
			running.set(machine, attempt);
		}
		attempt.readers.push(context);
		return awaitWithContext(attempt.why, context);
	};
	return async (machine: string, host: MachineHost, context: Context): Promise<Settled> => {
		const found = await readSignIn(host, context);
		if (found.kind === "valid") failed.delete(machine);
		if (found.kind !== "expired") return found;
		const why = await renewed(machine, host, context);
		const now = why === undefined ? await readSignIn(host, context) : none(why);
		return now.kind === "expired" ? none(NOT_RENEWED) : now;
	};
}
