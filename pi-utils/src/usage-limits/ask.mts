// One request for a subscription's limits, and its answer as windows. Claude's and ChatGPT's are asked with the sign-in
// the machine's own `claude` or `codex` keeps: the token is read on the server, sent from the machine to its issuer
// alone, and never stored or answered. An expired one is renewed by the program itself (`sign-in.mts`), never here: a
// refresh would end the program's own sign-in. Antigravity is asked through its own command, a Google AI plan with the
// headers its requests carry. What is kept of the answers, and when the next is asked for: `readings.mts`.

import type { UsageMachine } from "./machine.mts";
import type { Asked, MachineProvider, UsageWindow } from "./types.mts";

const HOUR = 3600;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** Approximate length of a calendar month, for pace and reset display. */
const MONTH = 30 * DAY;
/** How long a provider may take to answer. */
const WAIT_MS = 10_000;

/** A `Retry-After` in milliseconds, given in seconds or as a date; none for one that asks for no wait. */
export function retryAfterOf(header: string | null, now: number): number | undefined {
	const text = header?.trim() ?? "";
	const wait = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now;
	return Number.isFinite(wait) && wait > 0 ? wait : undefined;
}

/** Asks `provider` once; never rejects. */
export async function askUsage(
	machine: UsageMachine,
	provider: MachineProvider,
	signIn: { readonly token: string; readonly workspace?: string },
): Promise<Asked> {
	if (provider === "antigravity") return askAntigravity(machine);
	const claude = provider === "claude";
	return requested(claude ? "Anthropic" : "ChatGPT", claude ? claudeAnswer : codexAnswer, () =>
		machine.fetch(
			claude ? "https://api.anthropic.com/api/oauth/usage" : "https://chatgpt.com/backend-api/wham/usage",
			{
				headers: {
					authorization: `Bearer ${signIn.token}`,
					...(claude ? { "anthropic-beta": "oauth-2025-04-20" } : {}),
					...(signIn.workspace === undefined ? {} : { "chatgpt-account-id": signIn.workspace }),
				},
				signal: AbortSignal.timeout(WAIT_MS),
			},
		),
	);
}

/** Sends `request` to `name`, and has `read` make windows of its answer: `undefined` for one of another shape. */
async function requested(
	name: string,
	read: (body: unknown) => UsageWindow[] | undefined,
	request: () => Promise<Response>,
): Promise<Asked> {
	try {
		const answer = await request();
		if (!answer.ok) {
			const retryAfter = retryAfterOf(answer.headers.get("retry-after"), Date.now());
			return {
				kind: "failed",
				why: `${name} answered ${answer.status}`,
				code: answer.status === 401 ? "expired" : [403, 429].includes(answer.status) ? "refused" : "failed",
				status: answer.status,
				...(retryAfter === undefined ? {} : { retryAfter }),
			};
		}
		const windows = read(await answer.json());
		if (windows === undefined) return { kind: "failed", why: `${name}'s answer can't be read`, code: "unreadable" };
		return { kind: "answered", windows };
	} catch {
		// Never the error's words: one of the transport may quote the request.
		return { kind: "failed", why: `${name} couldn't be asked`, code: "failed" };
	}
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether each of `names` is left out, `null`, or a window whose `share` is a number (or `null` as well). */
const areWindows = (from: Record<string, unknown>, names: readonly string[], share: string) =>
	names.every((name) => {
		const found = from[name] ?? undefined;
		return found === undefined || (isObject(found) && (found[share] === null || Number.isFinite(found[share])));
	});

// An answer without limits names them all the same: anything else must not pass for "no limits".
const isClaudeAnswer = (body: unknown) =>
	isObject(body) &&
	["five_hour", "seven_day", "limits"].some((each) => Object.hasOwn(body, each)) &&
	areWindows(body, ["five_hour", "seven_day"], "utilization") &&
	(body.limits === undefined || body.limits === null || Array.isArray(body.limits));
const isCodexAnswer = (body: unknown) =>
	isObject(body) &&
	Object.hasOwn(body, "rate_limit") &&
	(body.rate_limit === null ||
		(isObject(body.rate_limit) &&
			areWindows(body.rate_limit, ["primary_window", "secondary_window"], "used_percent")));

/** The windows of Anthropic's answer, none for anything else. */
export const claudeAnswer = (body: unknown): UsageWindow[] | undefined =>
	isClaudeAnswer(body) ? claudeWindows(body) : undefined;

const codexAnswer = (body: unknown) => (isCodexAnswer(body) ? codexWindows(body) : undefined);

type ClaudeWindow = { utilization?: number | null; resets_at?: string | null } | null | undefined;

export function claudeWindows(answer: unknown): UsageWindow[] {
	const usage = answer as {
		five_hour?: ClaudeWindow;
		seven_day?: ClaudeWindow;
		limits?: {
			kind?: string;
			percent?: number | null;
			resets_at?: string | null;
			scope?: { model?: { display_name?: string } | null } | null;
		}[];
	};
	const at = (text: string | null | undefined) => (text ? Date.parse(text) || 0 : 0);
	const windows: UsageWindow[] = [];
	const plain = (id: string, label: string, kind: "session" | "weekly", seconds: number, found: ClaudeWindow) => {
		if (typeof found?.utilization !== "number") return;
		windows.push({ id, label, kind, seconds, used: found.utilization, resetsAt: at(found.resets_at) });
	};
	plain("five_hour", "Session", "session", 5 * HOUR, usage.five_hour);
	plain("seven_day", "Weekly", "weekly", WEEK, usage.seven_day);
	for (const limit of usage.limits ?? []) {
		const model = limit.scope?.model?.display_name;
		if (limit.kind !== "weekly_scoped" || !model || typeof limit.percent !== "number") continue;
		windows.push({
			id: `weekly:${model}`,
			label: model,
			kind: "model",
			seconds: WEEK,
			used: limit.percent,
			resetsAt: at(limit.resets_at),
		});
	}
	return windows;
}

type CodexWindow = { used_percent?: number; limit_window_seconds?: number; reset_at?: number } | null | undefined;

export function codexWindows(answer: unknown): UsageWindow[] {
	const limit = (answer as { rate_limit?: { primary_window?: CodexWindow; secondary_window?: CodexWindow } | null })
		.rate_limit;
	return [limit?.primary_window, limit?.secondary_window].flatMap((found, index) => {
		if (typeof found?.used_percent !== "number") return [];
		const seconds = found.limit_window_seconds ?? 0;
		const session = seconds > 0 && seconds <= 12 * HOUR;
		return [
			{
				id: String(index),
				label: session ? "Session" : seconds > 8 * DAY ? "Monthly" : "Weekly",
				kind: session ? ("session" as const) : ("weekly" as const),
				seconds,
				used: found.used_percent,
				resetsAt: (found.reset_at ?? 0) * 1000,
			},
		];
	});
}

/** The longest `agy` may take: it starts a server of its own where none runs. */
const AGY_SECONDS = 30;

const agyFailed = (why: string, code: "failed" | "unreadable" | "old-version"): Asked => ({
	kind: "failed",
	why,
	code,
});

/** Antigravity tells its limits itself, so its sign-in stays its own. A server started by a service manager has a short `PATH`. */
async function askAntigravity(machine: UsageMachine): Promise<Asked> {
	const own = `${machine.home.replace(/[/\\]$/, "")}/.local/bin/agy`;
	try {
		for (const program of ["agy", own]) {
			const out = await machine.run([program, "usage", "--json"], { seconds: AGY_SECONDS });
			if (out.code === 127) continue;
			if (out.code === 124) return agyFailed("Antigravity took too long to answer", "failed");
			if (/unexpected argument|unknown command/i.test(out.stderr))
				return agyFailed("Antigravity is too old to tell its limits: update it to 1.5.22 or newer", "old-version");
			if (/sign in/i.test(out.stderr))
				return {
					kind: "failed",
					why: "Antigravity is not signed in: run agy on the machine to sign in",
					code: "expired",
					signedOut: true,
				};
			if (out.code !== 0) return agyFailed("Antigravity couldn't tell its limits", "failed");
			const windows = antigravityWindows(JSON.parse(out.stdout));
			return windows === undefined
				? agyFailed("Antigravity's answer can't be read", "unreadable")
				: { kind: "answered", windows };
		}
		return agyFailed("agy was not found on the machine", "failed");
	} catch (error) {
		// Never the error's words: a parse error quotes the answer.
		return error instanceof SyntaxError
			? agyFailed("Antigravity's answer can't be read", "unreadable")
			: agyFailed("Antigravity couldn't be asked", "failed");
	}
}

const objects = (value: unknown) => (Array.isArray(value) ? value.filter(isObject) : []);
const timeOf = (text: unknown) => (typeof text === "string" ? Math.max(0, Date.parse(text) || 0) : 0);

/**
 * The windows of `agy usage --json`, its own models' before others'; none for anything else. It groups its models:
 * Gemini's own go by their length, the others' by the group's name.
 */
export function antigravityWindows(answer: unknown): UsageWindow[] | undefined {
	const command = isObject(answer) ? answer.command : undefined;
	const data = isObject(command) ? command.data : undefined;
	if (!isObject(data) || !Array.isArray(data.groups)) return undefined;
	const windows = objects(data.groups).flatMap((group) => {
		const name = typeof group.name === "string" ? group.name.replace(/\s+models$/i, "") : "";
		const own = name === "" || name === "Gemini";
		return objects(group.buckets).flatMap(({ id, window, remaining_fraction: left, reset_time }): UsageWindow[] => {
			if (typeof id !== "string" || typeof left !== "number" || !Number.isFinite(left)) return [];
			const session = window === "5h";
			const weekly = window === "weekly";
			return [
				{
					id,
					label: own ? (session ? "Session" : weekly ? "Weekly" : "Limit") : name,
					kind: own ? (session ? "session" : "weekly") : "model",
					seconds: session ? 5 * HOUR : weekly ? WEEK : 0,
					used: Math.min(100, Math.max(0, (1 - left) * 100)),
					resetsAt: timeOf(reset_time),
				},
			];
		});
	});
	const order = ({ kind, seconds }: UsageWindow) => (kind === "model" ? 2 : 0) + (seconds === 5 * HOUR ? 0 : 1);
	return windows.sort((a, b) => order(a) - order(b));
}

const GOOGLE = "https://generativelanguage.googleapis.com";

/**
 * Asks for what is left of a Google AI plan's monthly allowance for other apps, which Antigravity's limits don't count.
 * `headers`: those of a request to one of the plan's models; `baseUrl`: where such a request goes.
 */
export function askGooglePlan(
	fetch: (url: string, init: RequestInit) => Promise<Response>,
	{ headers, baseUrl = GOOGLE }: { readonly headers: Record<string, string>; readonly baseUrl?: string },
	signal?: AbortSignal,
): Promise<Asked> {
	const timeout = AbortSignal.timeout(WAIT_MS);
	return requested("Google", googlePlanWindows, () =>
		fetch(new URL("/v1alpha:getUsagePerUserQuota", baseUrl).href, {
			headers: { ...headers, accept: "application/json" },
			// The headers carry a sign-in: nowhere but where it was meant to go.
			redirect: "error",
			signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
		}),
	);
}

/**
 * The one window of a Google AI plan, shared by all its models; none for an answer that doesn't say what is left, which
 * must not pass for a used-up one. The endpoint states a reset time, not a duration; a 30-day month is used for pace.
 */
export function googlePlanWindows(answer: unknown): UsageWindow[] | undefined {
	const left = isObject(answer) ? answer.remainingPercentage : undefined;
	if (!isObject(answer) || typeof left !== "number" || !Number.isFinite(left)) return undefined;
	// In tenths, which Google answers in: 100 - 94.9 would be 5.099999999999994.
	const used = Math.min(1000, Math.max(0, 1000 - Math.round(left * 10))) / 10;
	return [{ id: "monthly", label: "Monthly", kind: "model", used, resetsAt: timeOf(answer.resetTime), seconds: MONTH }];
}
