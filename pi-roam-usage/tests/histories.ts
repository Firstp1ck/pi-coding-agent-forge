// Made-up histories of every program, written as the programs write them, ending at a given time.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DAY = 86_400_000;
const lines = (entries: readonly unknown[]) => `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`;
export const iso = (at: number) => new Date(at).toISOString();

async function put(path: string, text: string): Promise<string> {
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, text);
	return path;
}

export type CodexUsage = { in: number; cached: number; out: number; thinking?: number };
const codexTokens = (usage: CodexUsage) => ({
	input_tokens: usage.in,
	cached_input_tokens: usage.cached,
	output_tokens: usage.out,
	reasoning_output_tokens: usage.thinking ?? 0,
	total_tokens: usage.in + usage.out,
});

/** Today's Codex: a record per request, and the running totals after it. */
export function codexEntries(
	session: string,
	model: string,
	at: number,
	each: readonly CodexUsage[],
	tier = "default",
) {
	const total = { in: 0, cached: 0, out: 0, thinking: 0 };
	return [
		{ timestamp: iso(at), type: "session_meta", payload: { id: session } },
		{
			timestamp: iso(at),
			type: "event_msg",
			payload: { type: "thread_settings_applied", thread_settings: { service_tier: tier } },
		},
		{ timestamp: iso(at), type: "turn_context", payload: { model } },
		...each.flatMap((usage, place) => {
			total.in += usage.in;
			total.cached += usage.cached;
			total.out += usage.out;
			total.thinking += usage.thinking ?? 0;
			const timestamp = iso(at + (place + 1) * 5000);
			return [
				{
					timestamp,
					type: "token_usage_record",
					payload: { response_id: `resp_${session}_${place}`, model, usage: codexTokens(usage) },
				},
				{
					timestamp,
					type: "event_msg",
					payload: {
						type: "token_count",
						info: { total_token_usage: codexTokens(total), last_token_usage: codexTokens(usage) },
					},
				},
			];
		}),
	];
}

export const codexFile = (home: string, session: string) =>
	join(home, ".codex/sessions/2026", `rollout-${session}.jsonl`);
export const codex = (home: string, session: string, entries: readonly unknown[]) =>
	put(codexFile(home, session), lines(entries));

export function claudeEntry(session: string, id: string, model: string, at: number, usage: Record<string, unknown>) {
	return {
		type: "assistant",
		sessionId: session,
		requestId: `req_${id}`,
		timestamp: iso(at),
		message: { id: `msg_${id}`, model, usage },
	};
}
export const claude = (home: string, session: string, entries: readonly unknown[]) =>
	put(join(home, ".claude/projects/shop", `${session}.jsonl`), lines(entries));

export function piEntry(id: string, provider: string, model: string, at: number, usage: Record<string, unknown>) {
	return { type: "message", id, timestamp: iso(at), message: { role: "assistant", provider, model, usage } };
}
export const pi = (home: string, session: string, entries: readonly unknown[]) =>
	put(
		join(home, ".pi/agent/sessions/shop", `${session}.jsonl`),
		lines([{ type: "session", id: session }, ...entries]),
	);

export async function piRoam(home: string, session: string, messages: readonly Record<string, unknown>[]) {
	const folder = join(home, ".local/share/pi/pis/other/workers", session);
	await mkdir(folder, { recursive: true });
	const db = new DatabaseSync(join(folder, "store.sqlite"));
	db.exec('CREATE TABLE IF NOT EXISTS "pi.harness.durable:entries" (id INTEGER PRIMARY KEY, record TEXT NOT NULL)');
	const insert = db.prepare('INSERT INTO "pi.harness.durable:entries" (record) VALUES (?)');
	for (const message of messages) insert.run(JSON.stringify({ model: [{ role: "assistant", ...message }] }));
	db.close();
}

// Protobuf, as far as Antigravity's messages need it.
const varint = (value: number): number[] =>
	value < 128 ? [value] : [(value % 128) + 128, ...varint(Math.floor(value / 128))];
type Field = number | string | Message;
type Message = { readonly [field: number]: Field };
function message(fields: Message): number[] {
	return Object.entries(fields).flatMap(([field, value]) => {
		if (typeof value === "number") return [...varint(Number(field) * 8), ...varint(value)];
		const bytes = typeof value === "string" ? [...Buffer.from(value)] : message(value);
		return [...varint(Number(field) * 8 + 2), ...varint(bytes.length), ...bytes];
	});
}

/** One request, held by its generation and by its step; only the step says when. */
export async function antigravity(
	home: string,
	conversation: string,
	at: number,
	requests: readonly { id: string; model: string; in: number; cached: number; out: number }[],
) {
	const folder = join(home, ".gemini/antigravity-cli/conversations");
	await mkdir(folder, { recursive: true });
	const db = new DatabaseSync(join(folder, `${conversation}.db`));
	db.exec(
		"CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB); CREATE TABLE steps (idx INTEGER PRIMARY KEY, metadata BLOB)",
	);
	for (const [place, request] of requests.entries()) {
		const usage: Message = { 1: 1532, 2: request.in, 3: request.out, 5: request.cached, 9: 10, 11: request.id };
		const generation = message({ 1: { 3: 1532, 4: usage, 19: request.model } });
		const step = message({ 8: { 1: Math.floor(at / 1000) }, 9: usage });
		db.prepare("INSERT INTO gen_metadata VALUES (?, ?)").run(place, Uint8Array.from(generation));
		db.prepare("INSERT INTO steps VALUES (?, ?)").run(place * 2, Uint8Array.from(step));
	}
	db.close();
}
