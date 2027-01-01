// A subscription's usage limits, asked with the sign-in the machine's own `claude` or `codex` keeps, only for a person
// who allowed it. The token is read on the server, sent from the machine to its issuer alone, and never stored or
// answered to a page. An expired one is renewed by the program itself (`usage-sign-in.ts`), never here: a refresh would
// end the program's own sign-in. What is kept of the answers, and when the next is asked for: `usage-readings.ts`.

import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { UsageProvider, UsageWindow } from "./contract.ts";

/** The provider's answer, or why there is none, with its status and how long it asks to wait, if it said so. */
export type Asked =
	| { readonly kind: "answered"; readonly windows: readonly UsageWindow[] }
	| { readonly kind: "failed"; readonly why: string; readonly status?: number; readonly retryAfter?: number };

const HOUR = 3600;

/** A `Retry-After` in milliseconds, given in seconds or as a date; none for one that asks for no wait. */
export function retryAfterOf(header: string | null, now: number): number | undefined {
	const text = header?.trim() ?? "";
	const wait = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now;
	return Number.isFinite(wait) && wait > 0 ? wait : undefined;
}

/** Asks `provider` once; never rejects. */
export async function askUsage(
	host: MachineHost,
	provider: UsageProvider,
	signIn: { readonly token: string; readonly workspace?: string },
): Promise<Asked> {
	const claude = provider === "claude";
	const name = claude ? "Anthropic" : "ChatGPT";
	try {
		const answer = await host.fetch(
			claude ? "https://api.anthropic.com/api/oauth/usage" : "https://chatgpt.com/backend-api/wham/usage",
			{
				headers: {
					authorization: `Bearer ${signIn.token}`,
					...(claude ? { "anthropic-beta": "oauth-2025-04-20" } : {}),
					...(signIn.workspace === undefined ? {} : { "chatgpt-account-id": signIn.workspace }),
				},
				signal: AbortSignal.timeout(10_000),
			},
		);
		if (!answer.ok) {
			const retryAfter = retryAfterOf(answer.headers.get("retry-after"), Date.now());
			return {
				kind: "failed",
				why: `${name} answered ${answer.status}`,
				status: answer.status,
				...(retryAfter === undefined ? {} : { retryAfter }),
			};
		}
		const body: unknown = await answer.json();
		const windows = claude ? claudeAnswer(body) : isCodexAnswer(body) ? codexWindows(body) : undefined;
		if (windows === undefined) return { kind: "failed", why: `${name}'s answer can't be read` };
		return { kind: "answered", windows };
	} catch {
		// Never the error's words: one of the transport may quote the request.
		return { kind: "failed", why: `${name} couldn't be asked` };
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
	plain("seven_day", "Weekly", "weekly", 7 * 24 * HOUR, usage.seven_day);
	for (const limit of usage.limits ?? []) {
		const model = limit.scope?.model?.display_name;
		if (limit.kind !== "weekly_scoped" || !model || typeof limit.percent !== "number") continue;
		windows.push({
			id: `weekly:${model}`,
			label: model,
			kind: "model",
			seconds: 7 * 24 * HOUR,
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
				label: session ? "Session" : "Weekly",
				kind: session ? ("session" as const) : ("weekly" as const),
				seconds,
				used: found.used_percent,
				resetsAt: (found.reset_at ?? 0) * 1000,
			},
		];
	});
}
