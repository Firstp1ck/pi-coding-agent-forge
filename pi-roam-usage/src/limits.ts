// What is left of a subscription, asked with the sign-in its own program keeps on the machine, only for a person who
// allowed it. A token is read on the server, sent from the machine to the company that issued it and nowhere else, and
// never renewed (that would end the program's own sign-in), kept, or answered to a page.

import { appendedPath, type Context, type FolderPath } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { run } from "./machine.ts";
import type { Account, Limit, Limits, Trouble } from "./own.ts";

const HOUR = 3600;
const DAY = 24 * HOUR;
const WAIT_MS = 10_000;

const unavailable = (why: Trouble): Limits => ({ kind: "unavailable", why });
const record = (value: unknown): Record<string, unknown> =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const list = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(record) : []);
const share = (used: number): number => Math.min(100, Math.max(0, used));
const time = (text: unknown): number => (typeof text === "string" ? Math.max(0, Date.parse(text) || 0) : 0);

/** What says that the program is signed in on the machine. */
const SIGN_INS: Record<Account, string> = {
	codex: ".codex/auth.json",
	claude: ".claude/.credentials.json",
	antigravity: ".gemini/antigravity-cli",
};

const signInOf = (host: MachineHost, account: Account) => appendedPath(host.home as FolderPath, SIGN_INS[account]);

/** Whether there is a sign-in to ask with; reads nothing of it. */
export async function hasSignIn(host: MachineHost, account: Account, context: Context): Promise<boolean> {
	const path = signInOf(host, account);
	if (path === undefined) return false;
	const found = await host.env.exists(path, context);
	return found.ok && found.value;
}

export async function readLimits(host: MachineHost, account: Account, context: Context): Promise<Limits> {
	try {
		const read = await (account === "antigravity" ? askAntigravity(host, context) : ask(host, account, context));
		if (!Array.isArray(read)) return read;
		return read.length === 0 ? unavailable("no-subscription") : { kind: "ready", limits: read, at: Date.now() };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		// Never the error's words: one about the file quotes it, one about the request may quote that.
		return unavailable(error instanceof SyntaxError ? "unreadable" : "failed");
	}
}

async function ask(host: MachineHost, account: "codex" | "claude", context: Context): Promise<Limits | Limit[]> {
	const file = await host.env.readTextFile(signInOf(host, account)!, context);
	if (!file.ok) return unavailable("unreadable");
	const signIn = record(JSON.parse(file.value));
	const headers: Record<string, string> = {};
	if (account === "claude") {
		const { accessToken, expiresAt } = record(signIn.claudeAiOauth);
		if (typeof accessToken !== "string") return unavailable("no-subscription");
		if (typeof expiresAt === "number" && expiresAt < Date.now()) return unavailable("expired");
		headers.authorization = `Bearer ${accessToken}`;
		headers["anthropic-beta"] = "oauth-2025-04-20";
	} else {
		const { access_token: token, account_id: id } = record(signIn.tokens);
		if (typeof token !== "string") return unavailable("no-subscription");
		headers.authorization = `Bearer ${token}`;
		if (typeof id === "string") headers["chatgpt-account-id"] = id;
	}
	const url =
		account === "claude" ? "https://api.anthropic.com/api/oauth/usage" : "https://chatgpt.com/backend-api/wham/usage";
	const answer = await host.fetch(url, { headers, signal: AbortSignal.timeout(WAIT_MS) });
	if (answer.status === 401) return unavailable("expired");
	if (!answer.ok) return unavailable("refused");
	const body: unknown = await answer.json();
	return account === "claude" ? claudeLimits(body) : codexLimits(body);
}

export function claudeLimits(answer: unknown): Limit[] {
	const usage = record(answer);
	const plain = (id: string, kind: "session" | "weekly", seconds: number): Limit[] => {
		const { utilization, resets_at: resets } = record(usage[id]);
		return typeof utilization !== "number"
			? []
			: [{ id, kind, used: share(utilization), resetsAt: time(resets), seconds }];
	};
	const scoped = list(usage.limits).flatMap((limit): Limit[] => {
		const model = record(record(limit.scope).model).display_name;
		if (limit.kind !== "weekly_scoped" || typeof model !== "string" || typeof limit.percent !== "number") return [];
		const known = { used: share(limit.percent), resetsAt: time(limit.resets_at), seconds: 7 * DAY };
		return [{ id: `weekly:${model}`, kind: "weekly", scope: model, ...known }];
	});
	return [...plain("five_hour", "session", 5 * HOUR), ...plain("seven_day", "weekly", 7 * DAY), ...scoped];
}

export function codexLimits(answer: unknown): Limit[] {
	const limits = record(record(answer).rate_limit);
	return ["primary_window", "secondary_window"].flatMap((id): Limit[] => {
		const found = record(limits[id]);
		if (typeof found.used_percent !== "number") return [];
		const seconds = typeof found.limit_window_seconds === "number" ? Math.max(0, found.limit_window_seconds) : 0;
		const kind =
			seconds === 0 ? "other" : seconds <= 12 * HOUR ? "session" : seconds <= 8 * DAY ? "weekly" : "monthly";
		const resetsAt = typeof found.reset_at === "number" ? Math.max(0, found.reset_at * 1000) : 0;
		return [{ id, kind, used: share(found.used_percent), resetsAt, seconds }];
	});
}

/** Antigravity tells its limits itself, so its sign-in stays its own. */
async function askAntigravity(host: MachineHost, context: Context): Promise<Limits | Limit[]> {
	const own = appendedPath(host.home as FolderPath, ".local/bin/agy");
	for (const program of ["agy", ...(own === undefined ? [] : [own])]) {
		const out = await run(host, [program, "usage", "--json"], { timeout: 30_000 }, context);
		if (out.code === undefined) continue;
		if (/unexpected argument|unknown command/i.test(out.stderr)) return unavailable("old-version");
		if (/sign in/i.test(out.stderr)) return unavailable("expired");
		if (out.code !== 0) return unavailable("failed");
		return antigravityLimits(JSON.parse(out.stdout));
	}
	return unavailable("failed");
}

export function antigravityLimits(answer: unknown): Limit[] {
	const groups = list(record(record(record(answer).command).data).groups);
	const limits = groups.flatMap((group) =>
		list(group.buckets).flatMap((bucket): Limit[] => {
			const { id, window, remaining_fraction: left } = bucket;
			if (typeof id !== "string" || typeof left !== "number") return [];
			const name = typeof group.name === "string" ? group.name.replace(/\s+models$/i, "") : "";
			const kind = window === "5h" ? "session" : window === "weekly" ? "weekly" : "other";
			return [
				{
					id,
					kind,
					// Its own models need no name.
					...(name === "" || name === "Gemini" ? {} : { scope: name }),
					used: share((1 - left) * 100),
					resetsAt: time(bucket.reset_time),
					seconds: kind === "session" ? 5 * HOUR : kind === "weekly" ? 7 * DAY : 0,
				},
			];
		}),
	);
	// As the others: the shorter limit first, the program's own models before others'.
	const order = (limit: Limit) => (limit.scope === undefined ? 0 : 2) + (limit.kind === "session" ? 0 : 1);
	return limits.sort((a, b) => order(a) - order(b));
}
