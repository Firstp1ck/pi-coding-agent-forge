// The sign-ins Claude Code and Codex keep on a machine, and their renewal once expired, which `claude` and `codex` do
// themselves: the plugin never sends a refresh token nor writes these files.

import { createHash } from "node:crypto";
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

/** `account` tells one sign-in's limits from another's; `workspace` is the one the token is used in, for ChatGPT. */
type Valid = {
	readonly kind: "valid";
	readonly token: string;
	readonly account: string;
	readonly workspace?: string;
};
/** `account`: whose sign-in is still there, `null` when there is none, left out when it can't be told. */
type None = { readonly kind: "none"; readonly why: string; readonly account?: string | null };
type Settled = Valid | None;
type SignIn = Settled | { readonly kind: "expired"; readonly account: string };

/** A program that keeps a sign-in in a file below the home, and renews it when `script` runs it. */
type Program = {
	readonly name: string;
	readonly command: string;
	/** The folder and the file below the home. */
	readonly folder: string;
	readonly file: string;
	/** What the file says; anything it throws means that it can't be read. */
	readonly parse: (text: string) => SignIn;
	readonly script: string;
};

/** The words of each outcome, with the program's name and command. */
const wordsOf = ({ name, command }: Pick<Program, "name" | "command">) => ({
	missing: `No ${name} sign-in on this machine`,
	unreadable: `${name}'s sign-in file can't be read`,
	byHand: `The sign-in expired: run ${command} on the machine to renew it`,
	notFound: `The sign-in expired, and ${command} was not found on the machine to renew it`,
	notRenewed: `The sign-in expired, and ${command} couldn't renew it: run ${command} on the machine`,
	underWay: `The sign-in expired, and ${command} may still be renewing it: the card looks again by itself`,
});

const hashed = (text: string) => createHash("sha256").update(text).digest("base64");
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** Whose limits they are at Anthropic; none when the account isn't named. */
export const claudeAccount = (account: unknown, organization: unknown): string | undefined =>
	isText(account) ? hashed(`${account}\n${String(organization)}`) : undefined;

function parseClaude(text: string): SignIn {
	const oauth = JSON.parse(text).claudeAiOauth as Record<string, unknown> | undefined;
	// `claude` empties a sign-in its issuer no longer takes.
	if (oauth === undefined || oauth?.accessToken === "")
		return {
			kind: "none",
			why: "Claude Code is not signed in with a subscription: run claude on the machine to sign in",
			account: null,
		};
	const { accessToken: token, expiresAt, accountUuid, organizationUuid } = oauth;
	if (!isText(token) || typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) throw new Error("unknown shape");
	// Older versions don't name the account: another token may be another's.
	const account = claudeAccount(accountUuid, organizationUuid) ?? hashed(token);
	return expiresAt > Date.now() ? { kind: "valid", token, account } : { kind: "expired", account };
}

/** What a token says of itself, unchecked: only its issuer's answer counts. */
function claimsOf(token: string): { readonly exp?: unknown; readonly sub?: unknown } {
	try {
		const claims: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
		return typeof claims === "object" && claims !== null ? claims : {};
	} catch {
		return {};
	}
}

function parseCodex(text: string): SignIn {
	const { tokens } = JSON.parse(text) as { tokens?: Record<string, unknown> | null };
	const token = tokens?.access_token;
	if (!isText(token)) return { kind: "none", why: "Codex is not signed in with ChatGPT", account: null };
	const workspace = tokens?.account_id;
	const { exp, sub } = claimsOf(token);
	// A workspace has several people, each with limits of their own.
	const account = isText(workspace) && isText(sub) ? hashed(`${workspace}\n${sub}`) : hashed(token);
	if (typeof exp === "number" && exp * 1000 <= Date.now()) return { kind: "expired", account };
	return { kind: "valid", token, account, ...(isText(workspace) ? { workspace } : {}) };
}

async function readSignIn(program: Program, host: MachineHost, context: Context): Promise<SignIn> {
	const words = wordsOf(program);
	const path = appendedPath(host.home as FolderPath, `${program.folder}/${program.file}`);
	const read = path === undefined ? undefined : await host.env.readTextFile(path, context);
	context.abortSignal?.throwIfAborted();
	if (!read?.ok)
		return read?.error.code === "not_found"
			? { kind: "none", why: words.missing, account: null }
			: { kind: "none", why: words.unreadable };
	try {
		return program.parse(read.value);
	} catch {
		// Never the error's words: a parse error quotes the file.
		return { kind: "none", why: words.unreadable };
	}
}

/**
 * Starts "$@" in a session of its own and waits for it, about 20 s: exit 4 when it can't have one, 5 when it still runs.
 *
 * A program killed between its issuer's answer and its write loses the sign-in, and an environment kills what a command
 * started when it times out or its connection closes: Node's its process group, a pi-env daemon its whole session. So it
 * runs in a session of its own (by perl on macOS, which has no `setsid`) or not at all, and only the wait for it can end
 * early.
 */
const DETACHED = `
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

/** A server started by a service manager has a short `PATH`. */
const FOUND =
	'PATH="$PATH:$HOME/.local/bin:$HOME/.claude/local:$HOME/.npm-global/bin:/usr/local/bin:/opt/homebrew/bin"';

/**
 * `claude auth status` renews an expired sign-in before it answers. It sends nothing to a model and starts no hooks or
 * MCP servers. Its answer names the account, so it is dropped on the machine. The variables would have it use another
 * sign-in than the file's. It gives up on a silent issuer by itself in about 8 s.
 */
const RENEW_CLAUDE = `
unset CLAUDE_CONFIG_DIR CLAUDE_SECURESTORAGE_CONFIG_DIR CLAUDE_CODE_OAUTH_TOKEN CLAUDE_CODE_SIMPLE \\
	CLAUDE_CODE_USE_BEDROCK CLAUDE_CODE_USE_VERTEX CLAUDE_CODE_USE_FOUNDRY CLAUDE_CODE_USE_ANTHROPIC_AWS \\
	ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN
${FOUND}
command -v claude >/dev/null 2>&1 || exit 3
set -- claude auth status --json
${DETACHED}`;

/**
 * No command of `codex` only renews its sign-in, but its app server does before it asks for the limits. It opens no
 * thread, so nothing goes to a model. Once its input ends it finishes a renewal it began, then exits: the input is held
 * until the file changed, at most about 15 s.
 *
 * Two of them at once would both send the same refresh token, which its issuer takes once. So one that still runs, of a
 * wait that ended early or a server that stopped, is waited for instead. The folder tells: making one fails while it is
 * there, and whoever runs `codex` removes it. One left by a crash counts for 10 minutes.
 */
const RENEW_CODEX = `
unset CODEX_HOME CODEX_ACCESS_TOKEN CODEX_API_KEY OPENAI_API_KEY
${FOUND}
command -v codex >/dev/null 2>&1 || exit 3
command -v setsid >/dev/null 2>&1 || command -v perl >/dev/null 2>&1 || exit 4
lock=.pi-roam-renewing
[ -z "$(find "$lock" -prune -mmin +10 2>/dev/null)" ] || rmdir "$lock" 2>/dev/null
if ! mkdir "$lock" 2>/dev/null; then
	# Without the lock nothing can be written there, and codex couldn't keep a new sign-in either.
	[ -d "$lock" ] || exit 4
	tries=0
	while [ -d "$lock" ]; do
		[ $tries -lt 100 ] || exit 5
		tries=$((tries + 1))
		sleep 0.2
	done
	exit 0
fi
set -- /bin/sh -c '
sum() { cksum < auth.json 2>/dev/null; }
before=$(sum)
{
	printf "%s\\n" "$1" "$2" "$3"
	tries=0
	while [ $tries -lt 75 ] && [ "$(sum)" = "$before" ]; do
		tries=$((tries + 1))
		sleep 0.2
	done
} | codex app-server
rmdir "$4"
' sh \\
	'{"id":1,"method":"initialize","params":{"clientInfo":{"name":"pi-roam-overview","title":null,"version":"1"},"capabilities":null}}' \\
	'{"method":"initialized"}' \\
	'{"id":2,"method":"account/rateLimits/read"}' \\
	"$lock"
${DETACHED}`;

const CLAUDE: Program = {
	name: "Claude Code",
	command: "claude",
	folder: ".claude",
	file: ".credentials.json",
	parse: parseClaude,
	script: RENEW_CLAUDE,
};
const CODEX: Program = {
	name: "Codex",
	command: "codex",
	folder: ".codex",
	file: "auth.json",
	parse: parseCodex,
	script: RENEW_CODEX,
};

/** In seconds, as an environment's `exec` takes it: above the script's own wait. */
const EXEC_SECONDS = 30;
const READ_MS = 10_000;

/** Why it isn't renewed, if so, and whether the program was started for it. */
type Outcome = { readonly none: None | undefined; readonly started: boolean };

/** Has `program` renew the expired sign-in of `expected`; starts nothing once `wanted` is false. */
async function renew(program: Program, host: MachineHost, expected: string, wanted: () => boolean): Promise<Outcome> {
	const words = wordsOf(program);
	// No reader's context: one that leaves must not end the wait of the others.
	const read = () => readSignIn(program, host, withAbortSignal(AbortSignal.timeout(READ_MS), BACKGROUND_CONTEXT));
	let started = false;
	let account: string | undefined;
	const none = (why: string): None => ({ kind: "none", why, ...(account === undefined ? {} : { account }) });
	try {
		// Renewed since the caller read it, by another reader or the person's own program.
		const before = await read();
		if (before.kind !== "expired") return { none: before.kind === "none" ? before : undefined, started };
		account = before.account;
		// Another account's by now, which the caller has to look at first.
		if (account !== expected) return { none: undefined, started };
		if (host.platform === "windows" || !wanted()) return { none: none(words.byHand), started };
		started = true;
		const folder = appendedPath(host.home as FolderPath, program.folder) ?? host.home;
		const shell = shellIn(host.env, folder, BACKGROUND_CONTEXT);
		const { code } = await shell.sh(program.script, [], { timeout: EXEC_SECONDS, env: { HOME: host.home } });
		// `claude` exits 0 for a failed renewal too: the file alone tells, also whose sign-in it holds by now.
		const after = await read();
		if (after.kind === "valid") return { none: undefined, started };
		if (after.kind === "none" && (code === 0 || after.account === null)) return { none: after, started };
		if (after.kind === "expired") account = after.account;
		// By the script's exit code; any other: the wait ended before the program did.
		const why = { 0: words.notRenewed, 3: words.notFound, 4: words.byHand }[code] ?? words.underWay;
		return { none: none(why), started };
	} catch {
		return { none: none(started ? words.underWay : words.unreadable), started };
	}
}

/** The wait after `failures` failed attempts in a row: 1 minute, doubled each time up to 30. */
const waitAfter = (failures: number) => Math.min(30, 2 ** (failures - 1)) * 60_000;

/**
 * `program`'s sign-ins: `read` answers the one in the file, and `renewed` has an expired one of `account` renewed, and
 * says why it isn't. Readers of a machine at the same time share one attempt; after a failed one its answer stands
 * until the next may start.
 */
function signIns(program: Program) {
	const running = new Map<string, { readonly readers: Context[]; readonly none: Promise<None | undefined> }>();
	const failed = new Map<
		string,
		{ readonly account: string; readonly times: number; readonly until: number; readonly none: None }
	>();
	return {
		/** Said of a sign-in that is expired still, or again, right after its renewal. */
		notRenewed: wordsOf(program).notRenewed,
		read: async (machine: string, host: MachineHost, context: Context): Promise<SignIn> => {
			const found = await readSignIn(program, host, context);
			if (found.kind === "valid") failed.delete(machine);
			return found;
		},
		renewed: async (
			machine: string,
			host: MachineHost,
			account: string,
			context: Context,
		): Promise<None | undefined> => {
			const latest = failed.get(machine);
			// Another account's failure says nothing of this one.
			const last = latest?.account === account ? latest : undefined;
			if (last !== undefined && Date.now() < last.until) return last.none;
			let attempt = running.get(machine);
			if (attempt === undefined) {
				const readers: Context[] = [];
				const wanted = () => readers.some((each) => !each.abortSignal?.aborted);
				const none = renew(program, host, account, wanted).then((outcome) => {
					running.delete(machine);
					const times = (last?.times ?? 0) + 1;
					if (outcome.none === undefined) {
						if (last !== undefined) failed.delete(machine);
					} else if (outcome.started && (outcome.none.account ?? account) === account)
						failed.set(machine, { account, times, until: Date.now() + waitAfter(times), none: outcome.none });
					return outcome.none;
				});
				attempt = { readers, none };
				running.set(machine, attempt);
			}
			attempt.readers.push(context);
			return awaitWithContext(attempt.none, context);
		},
	};
}

export const claudeSignIns = () => signIns(CLAUDE);
export const codexSignIns = () => signIns(CODEX);
