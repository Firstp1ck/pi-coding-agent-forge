// A subscription's usage limits, asked with the sign-in the machine's own `claude` or `codex` keeps, only for a person
// who allowed it. The token is read on the server, sent from the machine to its issuer alone, and never stored or
// answered to a page. An expired one of Claude's is renewed by `claude` itself (`usage-sign-in.ts`), never here: a
// refresh would end the program's own sign-in.

import { appendedPath, type Context, type FolderPath } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { Usage } from "./contract.ts";

type Window = Extract<Usage, { kind: "ready" }>["windows"][number];

const unavailable = (why: string): Usage => ({ kind: "unavailable", why });

const HOUR = 3600;

/** Claude's usage with `claudeToken`, else Codex's with the sign-in in its file. */
export async function readUsage(host: MachineHost, claudeToken: string | undefined, context: Context): Promise<Usage> {
	try {
		if (claudeToken !== undefined) {
			const answer = await host.fetch("https://api.anthropic.com/api/oauth/usage", {
				headers: { authorization: `Bearer ${claudeToken}`, "anthropic-beta": "oauth-2025-04-20" },
				signal: AbortSignal.timeout(10_000),
			});
			if (!answer.ok) return unavailable(`Anthropic answered ${answer.status}`);
			return { kind: "ready", windows: claudeWindows(await answer.json()) };
		}
		const path = appendedPath(host.home as FolderPath, ".codex/auth.json");
		const read = path === undefined ? undefined : await host.env.readTextFile(path, context);
		if (!read?.ok) return unavailable("No Codex sign-in on this machine");
		const signIn = JSON.parse(read.value) as { tokens?: { access_token?: string; account_id?: string } };
		const tokens = signIn.tokens;
		if (!tokens?.access_token) return unavailable("Codex is not signed in with ChatGPT");
		const answer = await host.fetch("https://chatgpt.com/backend-api/wham/usage", {
			headers: {
				authorization: `Bearer ${tokens.access_token}`,
				...(tokens.account_id ? { "chatgpt-account-id": tokens.account_id } : {}),
			},
			signal: AbortSignal.timeout(10_000),
		});
		if (!answer.ok) return unavailable(`ChatGPT answered ${answer.status}`);
		return { kind: "ready", windows: codexWindows(await answer.json()) };
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		// Never the error's words: a parse error quotes the file, a transport one may quote the request.
		return unavailable(error instanceof SyntaxError ? "The sign-in file can't be read" : "The request failed");
	}
}

type ClaudeWindow = { utilization?: number | null; resets_at?: string | null } | null | undefined;

export function claudeWindows(answer: unknown): Window[] {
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
	const windows: Window[] = [];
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

export function codexWindows(answer: unknown): Window[] {
	const limit = (answer as { rate_limit?: { primary_window?: CodexWindow; secondary_window?: CodexWindow } })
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
