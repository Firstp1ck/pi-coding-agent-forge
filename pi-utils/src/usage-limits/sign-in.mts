// The sign-ins Claude Code and Codex keep on a machine, and their renewal once expired, which `claude` and `codex` do
// themselves: nothing here sends a refresh token or writes these files. And Antigravity's, which only it reads.

import { createHash } from "node:crypto";
import { type UsageMachine, unlessAborted } from "./machine.mts";
import type { MachineProvider, UsageTrouble } from "./types.mts";

/** `account` tells one sign-in's limits from another's; `workspace` is the one the token is used in, for ChatGPT. */
type Valid = {
	readonly kind: "valid";
	readonly token: string;
	readonly account: string;
	readonly workspace?: string;
};
/** `account`: whose sign-in is still there, `null` when there is none, left out when it can't be told. */
type None = {
	readonly kind: "none";
	readonly why: string;
	readonly code: UsageTrouble;
	readonly account?: string | null;
};
export type SignIn = Valid | None | { readonly kind: "expired"; readonly account: string };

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

type Said = { readonly why: string; readonly code: UsageTrouble };

/** The words of each outcome, with the program's name and command. */
const wordsOf = ({ name, command }: Pick<Program, "name" | "command">) =>
	({
		missing: { why: `No ${name} sign-in on this machine`, code: "none" },
		unreadable: { why: `${name}'s sign-in file can't be read`, code: "unreadable" },
		byHand: { why: `The sign-in expired: run ${command} on the machine to renew it`, code: "expired" },
		notFound: {
			why: `The sign-in expired, and ${command} was not found on the machine to renew it`,
			code: "expired",
		},
		notRenewed: {
			why: `The sign-in expired, and ${command} couldn't renew it: run ${command} on the machine`,
			code: "expired",
		},
		underWay: {
			why: `The sign-in expired, and ${command} may still be renewing it: the card looks again by itself`,
			code: "renewing",
		},
	}) as const satisfies Record<string, Said>;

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
			code: "no-subscription",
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
	if (!isText(token))
		return { kind: "none", why: "Codex is not signed in with ChatGPT", code: "no-subscription", account: null };
	const workspace = tokens?.account_id;
	const { exp, sub } = claimsOf(token);
	// A workspace has several people, each with limits of their own.
	const account = isText(workspace) && isText(sub) ? hashed(`${workspace}\n${sub}`) : hashed(token);
	if (typeof exp === "number" && exp * 1000 <= Date.now()) return { kind: "expired", account };
	return { kind: "valid", token, account, ...(isText(workspace) ? { workspace } : {}) };
}

async function readSignIn(program: Program, machine: UsageMachine, signal?: AbortSignal): Promise<SignIn> {
	const words = wordsOf(program);
	const read = await machine.read(`${program.folder}/${program.file}`, signal);
	if (!read.ok)
		return read.missing ? { kind: "none", ...words.missing, account: null } : { kind: "none", ...words.unreadable };
	try {
		return program.parse(read.text);
	} catch {
		// Never the error's words: a parse error quotes the file.
		return { kind: "none", ...words.unreadable };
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
	'{"id":1,"method":"initialize","params":{"clientInfo":{"name":"pi-roam","title":null,"version":"1"},"capabilities":null}}' \\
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

/** Above the script's own wait. */
const EXEC_SECONDS = 30;
const READ_MS = 10_000;

/** Why it isn't renewed, if so, and whether the program was started for it. */
type Outcome = { readonly none: None | undefined; readonly started: boolean };

/** Has `program` renew the expired sign-in of `expected`; starts nothing once `wanted` is false. */
async function renew(
	program: Program,
	machine: UsageMachine,
	expected: string,
	wanted: () => boolean,
): Promise<Outcome> {
	const words = wordsOf(program);
	// No reader's signal: one that leaves must not end the wait of the others.
	const read = () => readSignIn(program, machine, AbortSignal.timeout(READ_MS));
	let started = false;
	let account: string | undefined;
	const none = (said: Said): None => ({ kind: "none", ...said, ...(account === undefined ? {} : { account }) });
	try {
		// Renewed since the caller read it, by another reader or the person's own program.
		const before = await read();
		if (before.kind !== "expired") return { none: before.kind === "none" ? before : undefined, started };
		account = before.account;
		// Another account's by now, which the caller has to look at first.
		if (account !== expected) return { none: undefined, started };
		if (machine.windows || !wanted()) return { none: none(words.byHand), started };
		started = true;
		const argv = ["/bin/sh", "-c", program.script, "sh"];
		const { code } = await machine.run(argv, { seconds: EXEC_SECONDS, folder: program.folder });
		// `claude` exits 0 for a failed renewal too: the file alone tells, also whose sign-in it holds by now.
		const after = await read();
		if (after.kind === "valid") return { none: undefined, started };
		if (after.kind === "none" && (code === 0 || after.account === null)) return { none: after, started };
		if (after.kind === "expired") account = after.account;
		// By the script's exit code; any other: the wait ended before the program did.
		const said = { 0: words.notRenewed, 3: words.notFound, 4: words.byHand }[code] ?? words.underWay;
		return { none: none(said), started };
	} catch {
		return { none: none(started ? words.underWay : words.unreadable), started };
	}
}

/** The wait after `failures` failed attempts in a row: 1 minute, doubled each time up to 30. */
const waitAfter = (failures: number) => Math.min(30, 2 ** (failures - 1)) * 60_000;

export type SignIns = {
	/** Said of a sign-in that is expired still, or again, right after its renewal. */
	readonly notRenewed: Said;
	/** `name` tells the machine from others. */
	read(name: string, machine: UsageMachine, signal?: AbortSignal): Promise<SignIn>;
	renewed(name: string, machine: UsageMachine, account: string, signal?: AbortSignal): Promise<None | undefined>;
};

/**
 * `program`'s sign-ins: `read` answers the one in the file, and `renewed` has an expired one of `account` renewed, and
 * says why it isn't. Readers of a machine at the same time share one attempt; after a failed one its answer stands
 * until the next may start.
 */
function signIns(program: Program): SignIns {
	type Reader = AbortSignal | undefined;
	const running = new Map<string, { readonly readers: Reader[]; readonly none: Promise<None | undefined> }>();
	const failed = new Map<
		string,
		{ readonly account: string; readonly times: number; readonly until: number; readonly none: None }
	>();
	return {
		notRenewed: wordsOf(program).notRenewed,
		read: async (name, machine, signal) => {
			const found = await readSignIn(program, machine, signal);
			if (found.kind === "valid") failed.delete(name);
			return found;
		},
		renewed: async (name, machine, account, signal) => {
			const latest = failed.get(name);
			// Another account's failure says nothing of this one.
			const last = latest?.account === account ? latest : undefined;
			if (last !== undefined && Date.now() < last.until) return last.none;
			let attempt = running.get(name);
			if (attempt === undefined) {
				const readers: Reader[] = [];
				const wanted = () => readers.some((each) => !each?.aborted);
				const none = renew(program, machine, account, wanted).then((outcome) => {
					running.delete(name);
					const times = (last?.times ?? 0) + 1;
					if (outcome.none === undefined) {
						if (last !== undefined) failed.delete(name);
					} else if (outcome.started && (outcome.none.account ?? account) === account)
						failed.set(name, { account, times, until: Date.now() + waitAfter(times), none: outcome.none });
					return outcome.none;
				});
				attempt = { readers, none };
				running.set(name, attempt);
			}
			attempt.readers.push(signal);
			return unlessAborted(attempt.none, signal);
		},
	};
}

export const claudeSignIns = () => signIns(CLAUDE);
export const codexSignIns = () => signIns(CODEX);

/** A sign-in only its owner can look into: it is there, and every account looks the same. */
export const sealedSignIn = (name: string): SignIn => ({ kind: "valid", token: "", account: hashed(name) });

/**
 * Antigravity's: its command renews it and says when there is none. Whose it is isn't told, so numbers can outlive a
 * change of the account until the next answer, or until Antigravity says that nobody is signed in.
 */
export const antigravitySignIns = (): SignIns => {
	const expired: Said = { why: "Antigravity is not signed in: run agy on the machine to sign in", code: "expired" };
	return {
		notRenewed: expired,
		read: async (_name, machine, signal) =>
			(await hasSignIn(machine, "antigravity", signal))
				? sealedSignIn("antigravity")
				: { kind: "none", why: "No Antigravity sign-in on this machine", code: "none", account: null },
		renewed: async () => ({ kind: "none", ...expired }),
	};
};

/** What says that a program is signed in on the machine, below the home. */
const SIGN_INS: Record<MachineProvider, string> = {
	claude: `${CLAUDE.folder}/${CLAUDE.file}`,
	codex: `${CODEX.folder}/${CODEX.file}`,
	antigravity: ".gemini/antigravity-cli",
};

/** Whether `provider`'s program left a sign-in on the machine; reads nothing of it. */
export const hasSignIn = async (machine: UsageMachine, provider: MachineProvider, signal?: AbortSignal) =>
	(await machine.info(SIGN_INS[provider], signal)) !== undefined;
