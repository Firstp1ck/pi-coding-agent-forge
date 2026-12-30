// The reader of a machine's agent histories: a program of its own, run by Node on the machine (`machine.ts` copies it
// there), so it imports nothing but Node and keeps to TypeScript that Node strips. It reads token counts, models, times
// and session ids, never what was said, and prints one JSON answer; progress goes to stderr, a JSON line each.
//
// Histories only grow at their end, so its cache keeps each file's records and where it stopped: the next run reads
// what is new. How each program writes its usage is what T3 Code's readers (MIT) worked out; see DEVELOPMENT.md.

import { createHash } from "node:crypto";
import { type Dirent, readFileSync } from "node:fs";
import { chmod, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { availableParallelism, homedir, setPriority } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

/** The programs whose histories are read, in the order a page lists them. */
export const SOURCES = ["codex", "claude", "antigravity", "pi", "pi-roam"] as const;
export type Source = (typeof SOURCES)[number];

/** Times are kept in quarters of an hour: every time zone's days start at one. */
export const QUARTER_MS = 15 * 60_000;
/** Prompt sizes from which some models cost more; a record keeps how many of them its prompt is over. */
export const PROMPT_STEPS = [32_000, 100_000, 128_000, 200_000, 256_000, 272_000, 512_000] as const;
/** What a record's `speed` counts from: `standard`, `fast` (priority), `ultrafast`. */
export const SPEEDS = ["standard", "fast", "ultrafast"] as const;
/** The days kept, whatever the programs themselves delete: the longest range shown and a little. */
const KEPT_DAYS = 92;
/** A long read is kept this often, so one cut off goes on from there. */
const KEEP_MS = 10_000;
/** A change of what a record holds, or how a history is read, starts the cache anew. */
const CACHE_VERSION = 1;

/**
 * One record: `key` (names the model's answer in every copy of a history; `""`: counted as it is), the index of its
 * session and model, the quarter hour, the prompt's step, the speed; tokens in (not cached), read from the cache,
 * written to it, of those with a one hour life, out, of those thinking; the cost its program recorded (`-1`: none);
 * and how many answers it adds up.
 */
export type Rec = [
	key: string,
	session: number,
	quarter: number,
	model: number,
	step: number,
	speed: number,
	input: number,
	cacheRead: number,
	cacheWrite: number,
	cacheWrite1h: number,
	output: number,
	thinking: number,
	cost: number,
	answers: number,
];

/** A record in the answer: its source for its key, sessions and models numbered over all files. */
export type Row = [source: number, ...rest: Rec extends [string, ...infer R] ? R : never];

export type ScanAnswer = {
	readonly version: 1;
	/** Each source: whether its history is on the machine, and how many of its files could not be read. */
	readonly sources: { readonly [S in Source]?: { readonly files: number; readonly failed: number } };
	readonly models: readonly string[];
	readonly rows: readonly Row[];
};

type Tokens = {
	input: number;
	cacheRead: number;
	cacheWrite: number;
	cacheWrite1h: number;
	output: number;
	thinking: number;
};

type Found = {
	readonly key: string;
	readonly session: string;
	readonly at: number;
	readonly model: string;
	readonly speed: number;
	readonly tokens: Tokens;
	readonly cost: number;
};

type State = Record<string, unknown>;

type FileCache = {
	readonly source: Source;
	size: number;
	mtime: number;
	inode: number;
	/** Where the next read starts: a byte of a text, an entry of a database. */
	offset: number;
	/** The hash of the bytes before `offset`: another one says the file was written anew. */
	guard: string;
	state: State;
	sessions: string[];
	models: string[];
	records: Rec[];
};

const count = (value: unknown): number =>
	typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const object = (value: unknown): State =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as State) : {};
const hash = (value: string): string => createHash("sha1").update(value).digest("base64").slice(0, 16);

function parsed(line: string): State {
	try {
		return object(JSON.parse(line));
	} catch {
		return {};
	}
}

function promptStep({ input, cacheRead, cacheWrite }: Tokens): number {
	const prompt = input + cacheRead + cacheWrite;
	return PROMPT_STEPS.filter((step) => prompt > step).length;
}

/** Adds records to a file's, one per answer or, without a key, one per quarter hour, session and model. */
class Adder {
	private readonly known = new Map<string, Rec>();
	private readonly file: FileCache;

	constructor(file: FileCache) {
		this.file = file;
		for (const rec of file.records) this.known.set(rec[0] === "" ? this.place(rec) : rec[0], rec);
	}

	private place(rec: Rec): string {
		return `#${rec[1]}:${rec[2]}:${rec[3]}:${rec[4]}:${rec[5]}:${rec[12] >= 0}`;
	}

	private index(list: string[], value: string): number {
		const at = list.indexOf(value);
		return at === -1 ? list.push(value) - 1 : at;
	}

	add(found: Found): void {
		const { tokens } = found;
		if (!(found.at > 0) || found.model === "") return;
		if (tokens.input + tokens.cacheRead + tokens.cacheWrite + tokens.output === 0 && !(found.cost > 0)) return;
		const rec: Rec = [
			found.key === "" ? "" : hash(found.key),
			this.index(this.file.sessions, found.session),
			Math.floor(found.at / QUARTER_MS),
			this.index(this.file.models, found.model),
			promptStep(tokens),
			found.speed,
			tokens.input,
			tokens.cacheRead,
			tokens.cacheWrite,
			Math.min(tokens.cacheWrite, tokens.cacheWrite1h),
			tokens.output,
			Math.min(tokens.output, tokens.thinking),
			found.cost,
			1,
		];
		const at = rec[0] === "" ? this.place(rec) : rec[0];
		const known = this.known.get(at);
		if (known === undefined) {
			this.known.set(at, rec);
			this.file.records.push(rec);
		} else if (rec[0] === "") plus(known, rec);
		else most(known, rec);
	}
}

function plus(into: Rec, rec: Rec): void {
	for (const at of [6, 7, 8, 9, 10, 11, 13] as const) into[at] += rec[at];
	if (rec[12] >= 0) into[12] = Math.max(0, into[12]) + rec[12];
}

/** An answer written more than once, some of its copies from before it ended: the most of each count. */
function most(into: Rec, rec: Rec): void {
	for (const at of [4, 6, 7, 8, 9, 10, 11, 12] as const) into[at] = Math.max(into[at], rec[at]);
}

// ---- Claude Code: a JSON line per block of an answer, each with the answer's usage so far -------------------------

function claudeTokens(usage: State): Tokens {
	return {
		input: count(usage.input_tokens),
		cacheRead: count(usage.cache_read_input_tokens),
		cacheWrite: count(usage.cache_creation_input_tokens),
		cacheWrite1h: count(object(usage.cache_creation).ephemeral_1h_input_tokens),
		output: count(usage.output_tokens),
		thinking: count(object(usage.output_tokens_details).thinking_tokens),
	};
}

function claudeLine(line: string): Found[] {
	const entry = parsed(line);
	const message = object(entry.message);
	const usage = object(message.usage);
	const model = text(message.model);
	// `<synthetic>`: Claude Code's own words, which no model said.
	if (entry.type !== "assistant" || message.usage === undefined || model === "<synthetic>") return [];
	const id = `${text(message.id)}:${text(entry.requestId)}`;
	const shared = {
		session: text(entry.sessionId),
		at: Date.parse(text(entry.timestamp)),
		speed: usage.speed === "fast" ? 1 : 0,
	};
	const key = id === ":" ? "" : `claude:${id}`;
	const cost = typeof entry.costUSD === "number" ? entry.costUSD : -1;
	// An advisor is another model asked within the answer; the answer's own usage leaves it out.
	const advisors = (Array.isArray(usage.iterations) ? usage.iterations : []).flatMap((each: unknown, index) => {
		const step = object(each);
		if (step.type !== "advisor_message") return [];
		return [
			{ ...shared, key: key && `${key}:${index}`, model: text(step.model), tokens: claudeTokens(step), cost: -1 },
		];
	});
	return [{ ...shared, key, model, tokens: claudeTokens(usage), cost }, ...advisors];
}

// ---- Codex: a JSON line per event; a request's usage as a record of its own, in older versions only as running totals

const CODEX_LINE =
	/"type":"(?:session_meta|turn_context|token_usage_record)"|"payload":\{"type":"(?:token_count|thread_settings_applied)"/;
/** A forked session starts with its parent's events, written at once. */
const FORK_GAP_MS = 1000;

type CodexUsage = readonly [input: number, cached: number, written: number, output: number, thinking: number];

function codexUsage(value: unknown): CodexUsage | undefined {
	const usage = object(value);
	if (typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") return undefined;
	return [
		count(usage.input_tokens),
		count(usage.cached_input_tokens),
		count(usage.cache_write_input_tokens),
		count(usage.output_tokens),
		count(usage.reasoning_output_tokens),
	];
}

function codexTokens([input, cacheRead, cacheWrite, output, thinking]: CodexUsage): Tokens {
	return {
		input: Math.max(0, input - cacheRead - cacheWrite),
		cacheRead,
		cacheWrite,
		cacheWrite1h: 0,
		output,
		thinking,
	};
}

function codexLine(line: string, state: State): Found[] {
	const entry = parsed(line);
	const payload = object(entry.payload);
	const at = Date.parse(text(entry.timestamp));
	if (entry.type === "session_meta") {
		// Only the first is this session's: a fork copies its parent's too.
		if (state.session !== undefined) return [];
		state.session = text(payload.id) || text(payload.session_id);
		const spawned = object(object(object(payload.source).subagent).thread_spawn).parent_thread_id;
		if (typeof payload.forked_from_id === "string" || typeof spawned === "string") state.copied = at;
		return [];
	}
	if (entry.type === "turn_context") {
		if (text(payload.model) !== "") state.model = payload.model;
		// A session goes on in whatever version of Codex opens it: each turn says anew whether it has records.
		state.records = false;
		return [];
	}
	if (payload.type === "thread_settings_applied") {
		const tier = object(payload.thread_settings).service_tier;
		state.speed = tier === "priority" || tier === "fast" ? 1 : tier === "ultrafast" ? 2 : 0;
		return [];
	}
	const copied = typeof state.copied === "number" && at - state.copied < FORK_GAP_MS;
	if (copied) state.copied = at;
	else delete state.copied;
	const found = (usage: CodexUsage, key: string, model = text(state.model)): Found[] => [
		{ key, session: text(state.session), at, model, speed: count(state.speed), tokens: codexTokens(usage), cost: -1 },
	];
	if (entry.type === "token_usage_record") {
		const usage = codexUsage(payload.usage);
		const response = text(payload.response_id);
		if (usage === undefined || response === "") return [];
		state.records = true;
		return copied ? [] : found(usage, `codex:${response}`, text(payload.model) || text(state.model));
	}
	const info = object(payload.info);
	const last = codexUsage(info.last_token_usage);
	const total = codexUsage(info.total_token_usage);
	if (last === undefined) return [];
	const before = state.total as CodexUsage | undefined;
	const same = String(total ?? last) === String(total === undefined ? state.last : before);
	const older = total !== undefined && before !== undefined && total[0] < before[0] && at <= count(state.totalAt);
	if (older) return [];
	state.last = last;
	if (total !== undefined) {
		state.total = total;
		state.totalAt = at;
	}
	// The totals come again with each change of the limits; without in and out they say how full the context is.
	if (same || copied || state.records === true || last[0] + last[3] === 0) return [];
	return found(last, "");
}

// ---- Pi: a JSON line per entry, tokens and cost as pi-ai counts them; Pi Roam keeps the same messages in a database -

function piTokens(usage: State): Tokens {
	return {
		input: count(usage.input),
		cacheRead: count(usage.cacheRead),
		cacheWrite: count(usage.cacheWrite),
		cacheWrite1h: count(usage.cacheWrite1h),
		output: count(usage.output),
		thinking: count(usage.reasoning),
	};
}

/** A cost of 0 says that Pi knew no price. */
function piCost(usage: State): number {
	const total = object(usage.cost).total;
	return typeof total === "number" && total > 0 ? total : -1;
}

function piModel(message: State): string {
	// pi-ai's scripted provider for tests: nobody was asked.
	if (message.provider === "faux") return "";
	return `${text(message.provider)}/${text(message.responseModel) || text(message.model)}`;
}

function piLine(line: string, state: State): Found[] {
	const entry = parsed(line);
	if (entry.type === "session") {
		state.session = text(entry.id);
		return [];
	}
	const message = entry.type === "message" ? object(entry.message) : entry;
	const usage = object(message.usage);
	if (message.usage === undefined) return [];
	const answer = message.role === "assistant" || entry.type === "usage";
	// Tools and summaries ask models too, without saying which.
	if (!answer && message.role !== "toolResult" && entry.type !== "compaction" && entry.type !== "branch_summary")
		return [];
	const model = answer ? piModel(message) : "Tools and summaries";
	return [
		{
			// A fork copies its parent's entries with their ids and times.
			key: `pi:${text(entry.id)}:${text(entry.timestamp)}:${model}`,
			session: text(state.session),
			at: Date.parse(text(entry.timestamp)),
			model,
			speed: 0,
			tokens: piTokens(usage),
			cost: piCost(usage),
		},
	];
}

function readPiRoam(db: DatabaseSync, file: FileCache, adder: Adder, session: string): void {
	const rows = db
		.prepare(
			`SELECT id, record FROM "pi.harness.durable:entries" WHERE id > ? AND record LIKE '%"usage":{%' ORDER BY id`,
		)
		.iterate(file.offset);
	for (const row of rows) {
		file.offset = Number(row.id);
		const messages = parsed(text(row.record)).model;
		for (const each of Array.isArray(messages) ? messages : []) {
			const message = object(each);
			if (message.role !== "assistant") continue;
			const usage = object(message.usage);
			const model = piModel(message);
			adder.add({
				// A forked session holds its parent's messages.
				key: `pi-roam:${text(message.responseId)}:${count(message.timestamp)}:${model}:${count(usage.output)}`,
				session,
				at: count(message.timestamp),
				model,
				speed: 0,
				tokens: piTokens(usage),
				cost: piCost(usage),
			});
		}
	}
}

// ---- Antigravity: a database per conversation, its usage in protobuf messages without a published schema ------------

type Fields = Map<number, (number | Uint8Array)[]>;

function fields(bytes: Uint8Array | undefined): Fields {
	const found: Fields = new Map();
	if (bytes === undefined) return found;
	let at = 0;
	const varint = (): number => {
		let value = 0;
		for (let scale = 1; ; scale *= 128) {
			const byte = bytes[at++];
			if (byte === undefined) throw new Error("cut off");
			value += (byte & 127) * scale;
			if (byte < 128) return value;
		}
	};
	while (at < bytes.length) {
		const tag = varint();
		const wire = tag % 8;
		let value: number | Uint8Array | undefined;
		if (wire === 0) value = varint();
		else if (wire === 2) {
			const size = varint();
			if (at + size > bytes.length) throw new Error("cut off");
			value = bytes.subarray(at, at + size);
			at += size;
		} else if (wire === 1) at += 8;
		else if (wire === 5) at += 4;
		else throw new Error("not a message");
		if (value === undefined) continue;
		const field = Math.floor(tag / 8);
		const values = found.get(field);
		if (values === undefined) found.set(field, [value]);
		else values.push(value);
	}
	return found;
}

const numberIn = (message: Fields, field: number): number => count(message.get(field)?.[0]);
const bytesIn = (message: Fields, field: number): Uint8Array | undefined => {
	const value = message.get(field)?.[0];
	return typeof value === "object" ? value : undefined;
};
const wordsIn = (message: Fields, field: number): string => {
	const bytes = bytesIn(message, field);
	return bytes === undefined ? "" : new TextDecoder().decode(bytes).trim();
};
const timeIn = (message: Fields): number => numberIn(message, 1) * 1000;

/** `Claude Opus 5.5 (Thinking)` as the model's price is listed: `claude-opus-5-5-thinking`. */
function antigravityModel(name: string): string {
	const plain = name
		.toLowerCase()
		.replace(/\s*\(([^)]*)\)$/, "-$1")
		.replace(/\s+/g, "-");
	return plain.startsWith("claude-") ? plain.replaceAll(".", "-") : plain;
}

type Asked = { readonly usage: Fields; readonly model: string; readonly modelId: number; readonly at: number };

function readAntigravity(db: DatabaseSync, adder: Adder, session: string, changed: number): void {
	const tables = new Set(
		db
			.prepare("SELECT name FROM sqlite_master")
			.all()
			.map((row) => row.name),
	);
	const blobs = (table: string, column: string): Fields[] =>
		tables.has(table)
			? db
					.prepare(`SELECT ${column} AS data FROM ${table} WHERE ${column} IS NOT NULL`)
					.all()
					.map((row) => fields(row.data as Uint8Array))
			: [];
	const started = blobs("trajectory_metadata_blob", "data").map((each) => timeIn(fields(bytesIn(each, 2))))[0] ?? 0;
	const asked: Asked[] = [];
	const names = new Map<number, string>();
	const take = (message: Fields, own: number, retries: number, model: string, modelId: number, at: number) => {
		const usages = [
			bytesIn(message, own),
			...(message.get(retries) ?? []).map((retry) =>
				typeof retry === "object" ? bytesIn(fields(retry), 2) : undefined,
			),
		];
		if (model !== "" && modelId > 0) names.set(modelId, model);
		for (const usage of usages) {
			if (usage === undefined) continue;
			const read = fields(usage);
			const id = numberIn(read, 1) || modelId;
			asked.push({ usage: read, model: id === modelId ? model : "", modelId: id, at });
		}
	};
	for (const row of blobs("gen_metadata", "data")) {
		const generation = fields(bytesIn(row, 1));
		const at = timeIn(fields(bytesIn(fields(bytesIn(generation, 9)), 4)));
		const model = antigravityModel(wordsIn(generation, 19) || wordsIn(generation, 21));
		take(generation, 4, 17, model, numberIn(generation, 3), at);
	}
	for (const step of blobs("steps", "metadata")) {
		const at = timeIn(fields(bytesIn(step, 8))) || timeIn(fields(bytesIn(step, 1)));
		const model = fields(bytesIn(step, 24));
		take(step, 9, 28, antigravityModel(wordsIn(model, 12) || wordsIn(model, 8)), numberIn(model, 1), at);
	}
	// A generation and its step both hold the request, by the same ids.
	const keys = new Map<string, string>();
	const times = new Map<string, number>();
	const keyed = asked.map((each, index) => {
		const ids = [11, 12, 7].map((field) => wordsIn(each.usage, field)).filter((id) => id !== "");
		const key = ids.map((id) => keys.get(id)).find((id) => id !== undefined) ?? ids[0] ?? `${session}:${index}`;
		for (const id of ids) keys.set(id, key);
		// Often only one of the two says when.
		if (each.at > 0 && !times.has(key)) times.set(key, each.at);
		return { ...each, key };
	});
	for (const { usage, model, modelId, key } of keyed) {
		const thinking = numberIn(usage, 9);
		adder.add({
			key: `antigravity:${key}`,
			session,
			at: times.get(key) ?? (started || changed),
			model: model || names.get(modelId) || `antigravity-${modelId}`,
			speed: 0,
			tokens: {
				input: numberIn(usage, 2),
				cacheRead: numberIn(usage, 5),
				cacheWrite: numberIn(usage, 4),
				cacheWrite1h: 0,
				output: Math.max(numberIn(usage, 3), thinking + numberIn(usage, 10)),
				thinking,
			},
			cost: -1,
		});
	}
}

// ---- Files --------------------------------------------------------------------------------------------------------

type Listed = {
	readonly path: string;
	readonly source: Source;
	readonly size: number;
	readonly mtime: number;
	readonly inode: number;
};
type Read = { readonly path: string; readonly file: FileCache | null };

const CHUNK = 1024 * 1024;
/** How much a thread reads before it says so. */
const TICK = 16 * CHUNK;
const GUARD = 64;
/** Codex's lines say what they are at their start; the rest of one can be a program's whole output. */
const HEAD = 400;

async function readLines(
	listed: Listed,
	before: FileCache | undefined,
	tick: (bytes: number) => void,
): Promise<FileCache> {
	const handle = await open(listed.path, "r");
	try {
		const guardAt = async (offset: number): Promise<string> => {
			const size = Math.min(GUARD, offset);
			const bytes = Buffer.alloc(size);
			await handle.read(bytes, 0, size, offset - size);
			return hash(bytes.toString("latin1"));
		};
		const goesOn =
			before !== undefined &&
			before.inode === listed.inode &&
			before.offset > 0 &&
			before.offset <= listed.size &&
			before.guard === (await guardAt(before.offset));
		const file = goesOn ? before : fresh(listed);
		const adder = new Adder(file);
		const codex = listed.source === "codex";
		const read =
			listed.source === "claude"
				? (line: string) => claudeLine(line)
				: codex
					? (line: string) => codexLine(line, file.state)
					: (line: string) => piLine(line, file.state);
		const holds = (line: Buffer): boolean =>
			codex
				? CODEX_LINE.test(line.toString("latin1", 0, HEAD))
				: line.includes('"usage"') || (listed.source === "pi" && line.includes('"session"'));
		const take = (line: Buffer) => {
			if (holds(line)) for (const found of read(line.toString("utf8"))) adder.add(found);
		};
		const chunk = Buffer.allocUnsafe(CHUNK);
		let rest: Buffer[] = [];
		let restSize = 0;
		let skipping = false;
		for (let at = file.offset; ; ) {
			const { bytesRead } = await handle.read(chunk, 0, CHUNK, at);
			if (bytesRead === 0) break;
			let start = 0;
			for (;;) {
				const end = chunk.subarray(0, bytesRead).indexOf(10, start);
				if (end === -1) break;
				if (skipping) skipping = false;
				else if (restSize === 0) take(chunk.subarray(start, end));
				else take(Buffer.concat([...rest, chunk.subarray(start, end)]));
				rest = [];
				restSize = 0;
				start = end + 1;
				file.offset = at + start;
			}
			at += bytesRead;
			tick(bytesRead);
			if (skipping || start === bytesRead) continue;
			// The start of a line that goes on in the next chunk, kept only if the line counts.
			rest.push(Buffer.from(chunk.subarray(start, bytesRead)));
			restSize += bytesRead - start;
			if (codex && restSize >= HEAD && !holds(Buffer.concat(rest))) {
				skipping = true;
				rest = [];
				restSize = 0;
			}
		}
		file.guard = await guardAt(file.offset);
		return file;
	} finally {
		await handle.close();
	}
}

const fresh = ({ source, size, mtime, inode }: Listed): FileCache => ({
	source,
	size,
	mtime,
	inode,
	offset: 0,
	guard: "",
	state: {},
	sessions: [],
	models: [],
	records: [],
});

async function readDatabase(listed: Listed, before: FileCache | undefined): Promise<FileCache> {
	// Loaded only here: an older Node has none, and still reads the other histories.
	const { DatabaseSync } = await import("node:sqlite");
	const db = new DatabaseSync(listed.path, { readOnly: true });
	try {
		db.exec("PRAGMA busy_timeout = 1000");
		if (listed.source === "pi-roam") {
			const file = before !== undefined && before.inode === listed.inode ? before : fresh(listed);
			readPiRoam(db, file, new Adder(file), basename(dirname(listed.path)));
			return file;
		}
		// Antigravity writes its rows again as an answer grows.
		const file = fresh(listed);
		readAntigravity(db, new Adder(file), basename(listed.path, ".db"), listed.mtime);
		return file;
	} finally {
		db.close();
	}
}

async function readOne({ listed, before }: Job, tick: (bytes: number) => void): Promise<Read> {
	try {
		const lines = listed.source === "codex" || listed.source === "claude" || listed.source === "pi";
		const file = await (lines ? readLines(listed, before, tick) : readDatabase(listed, before));
		if (!lines) tick(newBytes({ listed, before }));
		file.size = listed.size;
		file.mtime = listed.mtime;
		return { path: listed.path, file };
	} catch {
		return { path: listed.path, file: null };
	}
}

/** The files below `root` that `takes` names, each folder once however many links lead to it. */
async function filesBelow(root: string, takes: (name: string) => boolean, seen: Set<string>): Promise<string[]> {
	const real = await realpath(root).catch(() => undefined);
	if (real === undefined || seen.has(real)) return [];
	seen.add(real);
	const entries: Dirent[] = await readdir(real, { withFileTypes: true }).catch(() => []);
	const found = await Promise.all(
		entries.map(async (entry) => {
			const path = join(real, entry.name);
			if (entry.isFile()) return takes(entry.name) ? [path] : [];
			if (entry.isSymbolicLink() && !(await stat(path).catch(() => undefined))?.isDirectory()) return [];
			return filesBelow(path, takes, seen);
		}),
	);
	return found.flat();
}

export type ScanOptions = {
	/** The folder of the cache. */
	readonly folder: string;
	/** Data folders of Pi Roam beside the usual one. */
	readonly piRoam: readonly string[];
	readonly home?: string;
	readonly now?: number;
	readonly threads?: number;
	readonly env?: Readonly<Record<string, string | undefined>>;
};

function rootsOf({ piRoam, home = homedir(), env = process.env }: ScanOptions): Record<Source, string[]> {
	const codex = env.CODEX_HOME || join(home, ".codex");
	const pi = env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent");
	const t3 = env.T3CODE_HOME || join(home, ".t3");
	const data = env.XDG_DATA_HOME || join(home, ".local", "share");
	return {
		codex: [
			join(codex, "sessions"),
			join(codex, "archived_sessions"),
			// What T3 Code asks Codex beside a thread: Codex keeps no session of it, T3 Code its usage.
			join(t3, "userdata", "usage", "codex-samples"),
		],
		claude: [join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "projects")],
		antigravity: [
			...["antigravity", "antigravity-cli", "antigravity-ide"].map((name) =>
				join(home, ".gemini", name, "conversations"),
			),
			// T3 Code gives Antigravity a home of its own per account.
			join(t3, "userdata", "providers", "antigravity"),
		],
		pi: [env.PI_CODING_AGENT_SESSION_DIR || join(pi, "sessions")],
		"pi-roam": [...piRoam.map((folder) => join(folder, "workers")), join(data, "pi", "pis")],
	};
}

const TAKES: Record<Source, (name: string) => boolean> = {
	codex: (name) => name.endsWith(".jsonl"),
	claude: (name) => name.endsWith(".jsonl"),
	antigravity: (name) => name.endsWith(".db") && name !== "conversation_summaries.db",
	pi: (name) => name.endsWith(".jsonl"),
	"pi-roam": (name) => name === "store.sqlite",
};

async function list(options: ScanOptions, since: number): Promise<Map<Source, Listed[]>> {
	const roots = rootsOf(options);
	const lists = new Map<Source, Listed[]>();
	for (const source of SOURCES) {
		const seen = new Set<string>();
		const paths = (await Promise.all(roots[source].map((root) => filesBelow(root, TAKES[source], seen)))).flat();
		// Pi Roam's server has a store too, which holds no conversations.
		const taken = source === "pi-roam" ? paths.filter((path) => path.split(sep).at(-3) === "workers") : paths;
		if (taken.length === 0 && seen.size === 0) continue;
		const listed = await Promise.all(
			taken.map(async (path): Promise<Listed[]> => {
				const info = await stat(path).catch(() => undefined);
				if (info === undefined) return [];
				// What a database has not taken in yet stands in its log.
				const log = path.endsWith(".jsonl") ? undefined : await stat(`${path}-wal`).catch(() => undefined);
				const mtime = Math.max(info.mtimeMs, log?.mtimeMs ?? 0);
				const size = info.size + (log?.size ?? 0);
				return mtime < since ? [] : [{ path, source, size, mtime, inode: info.ino }];
			}),
		);
		lists.set(source, listed.flat());
	}
	return lists;
}

type Cache = { version: number; files: Record<string, FileCache> };

async function cacheAt(path: string): Promise<Cache["files"]> {
	try {
		const cache = JSON.parse(await readFile(path, "utf8")) as Cache;
		return cache.version === CACHE_VERSION ? cache.files : {};
	} catch {
		return {};
	}
}

type Job = { readonly listed: Listed; readonly before: FileCache | undefined };

/** Below this, starting threads takes longer than reading. */
const THREADS_FROM = 64 * 1024 * 1024;

/** What is new in a file, as far as its size says. */
const newBytes = ({ listed, before }: Job): number => Math.max(0, listed.size - (before?.offset ?? 0));

async function readAll(
	jobs: readonly Job[],
	threads: number,
	tick: (bytes: number) => void,
	done: (read: Read) => void,
): Promise<void> {
	const left = jobs.reduce((sum, job) => sum + newBytes(job), 0);
	if (threads < 2 || left < THREADS_FROM) {
		for (const job of jobs) done(await readOne(job, tick));
		return;
	}
	// The largest first, so no thread is left alone with one at the end.
	const queue = [...jobs].sort((a, b) => b.listed.size - a.listed.size);
	await Promise.all(
		Array.from({ length: Math.min(threads, queue.length) }, async () => {
			const worker = new Worker(new URL(import.meta.url), { workerData: { usageReader: true } });
			try {
				await new Promise<void>((resolved, reject) => {
					const next = () => {
						const job = queue.shift();
						if (job === undefined) resolved();
						else worker.postMessage(job);
					};
					worker.on("message", (told: Read | number) => {
						if (typeof told === "number") {
							tick(told);
							return;
						}
						done(told);
						next();
					});
					worker.on("error", reject);
					next();
				});
			} finally {
				await worker.terminate();
			}
		}),
	);
}

/** Reads the histories changed since the last time; `progress` is told the bytes read and to read. */
export async function scan(
	options: ScanOptions,
	progress: (done: number, total: number) => void = () => {},
): Promise<ScanAnswer> {
	const now = options.now ?? Date.now();
	const since = now - KEPT_DAYS * 86_400_000;
	const cachePath = join(options.folder, "history.json");
	await clear(options.folder);
	const files = await cacheAt(cachePath);
	const lists = await list(options, since);
	const jobs: Job[] = [];
	for (const listed of [...lists.values()].flat()) {
		const before = files[listed.path];
		if (before === undefined || before.size !== listed.size || before.mtime !== listed.mtime)
			jobs.push({ listed, before });
	}
	const failed = new Map<Source, number>();
	const sourceOf = new Map(jobs.map(({ listed }) => [listed.path, listed.source]));
	// A database counts as 0 or whole; a text rewritten since is read from its start: never more than all.
	const total = jobs.reduce((sum, job) => sum + newBytes(job), 0);
	let read = 0;
	const tick = (bytes: number) => {
		read = Math.min(total, read + bytes);
		progress(read, total);
	};
	tick(0);
	let saved = Date.now();
	let saving: Promise<void> | undefined;
	await readAll(
		jobs,
		options.threads ?? Math.min(4, Math.ceil(availableParallelism() / 2)),
		tick,
		({ path, file }) => {
			const source = sourceOf.get(path)!;
			// A file that can't be read now keeps what was read of it.
			if (file === null) failed.set(source, (failed.get(source) ?? 0) + 1);
			else files[path] = file;
			if (saving !== undefined || Date.now() - saved < KEEP_MS) return;
			saving = keep(cachePath, { version: CACHE_VERSION, files })
				.catch(() => undefined)
				.finally(() => {
					saved = Date.now();
					saving = undefined;
				});
		},
	);
	await saving;
	const first = Math.floor(since / QUARTER_MS);
	let changed = jobs.length > 0;
	for (const [path, file] of Object.entries(files)) {
		const kept = file.records.filter((rec) => rec[2] >= first);
		if (kept.length === file.records.length) continue;
		changed = true;
		file.records = kept;
		// Nothing left, and nothing to go on from: its program deleted it.
		if (kept.length === 0 && (await stat(path).catch(() => undefined)) === undefined) delete files[path];
	}
	if (changed) await keep(cachePath, { version: CACHE_VERSION, files });
	const sources = Object.fromEntries(
		[...lists].map(([source, listed]) => [source, { files: listed.length, failed: failed.get(source) ?? 0 }]),
	);
	return { version: 1, sources, ...merged(files, first) };
}

/** What readers that were cut off while they wrote left behind. */
async function clear(folder: string): Promise<void> {
	for (const name of await readdir(folder).catch(() => [])) {
		if (!name.startsWith("history.json.")) continue;
		const path = join(folder, name);
		const info = await stat(path).catch(() => undefined);
		if (info !== undefined && Date.now() - info.mtimeMs > 3_600_000) await rm(path, { force: true });
	}
}

async function keep(path: string, cache: Cache): Promise<void> {
	await mkdir(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}`;
	try {
		await writeFile(temporary, JSON.stringify(cache), { mode: 0o600 });
		await chmod(temporary, 0o600);
		await rename(temporary, path);
	} catch (error) {
		await rm(temporary, { force: true });
		throw error;
	}
}

/** Every file's records as one table: each answer once, whatever histories hold a copy. */
function merged(files: Cache["files"], first: number): Pick<ScanAnswer, "models" | "rows"> {
	const answers = new Map<string, { readonly source: Source; readonly rec: Rec }>();
	const models = new Map<string, number>();
	const sessions = new Map<string, number>();
	const index = (map: Map<string, number>, value: string): number => {
		const at = map.get(value) ?? map.size;
		map.set(value, at);
		return at;
	};
	let plain = 0;
	// By name, which starts with the time: the session an answer was given in comes before its copies.
	for (const path of Object.keys(files).sort()) {
		const file = files[path]!;
		for (const rec of file.records) {
			if (rec[2] < first) continue;
			const own = [...rec] as Rec;
			own[1] = index(sessions, `${file.source}:${file.sessions[rec[1]]}`);
			own[3] = index(models, file.models[rec[3]]!);
			const key = rec[0] === "" ? `#${plain++}` : rec[0];
			const known = answers.get(key);
			if (known === undefined) answers.set(key, { source: file.source, rec: own });
			else most(known.rec, own);
		}
	}
	const ordered: Row[] = [];
	const places = new Map<string, Row>();
	for (const { source, rec } of answers.values()) {
		const [, ...rest] = rec;
		const place = `${source}:${rec.slice(1, 6).join(":")}:${rec[12] >= 0}`;
		const row = places.get(place);
		if (row === undefined) {
			const made: Row = [SOURCES.indexOf(source), ...rest];
			places.set(place, made);
			ordered.push(made);
		} else plus(row as unknown as Rec, rec);
	}
	return { models: [...models.keys()], rows: ordered };
}

if (!isMainThread && (workerData as { usageReader?: boolean } | null)?.usageReader === true)
	parentPort!.on("message", async (job: Job) => {
		let read = 0;
		const tick = (bytes: number) => {
			read += bytes;
			if (read < TICK) return;
			parentPort!.postMessage(read);
			read = 0;
		};
		const answer = await readOne(job, tick);
		parentPort!.postMessage(read);
		parentPort!.postMessage(answer);
	});
else if (isMainThread && process.argv[2] === "--scan") {
	// It can run while someone works: everything else goes first.
	try {
		setPriority(10);
	} catch {
		// Not on every system.
	}
	const options = JSON.parse(process.argv[3] ?? readFileSync(0, "utf8")) as ScanOptions;
	let told = 0;
	const answer = await scan({ ...options, folder: resolve(options.folder) }, (done, total) => {
		if (done !== total && Date.now() - told < 200) return;
		told = Date.now();
		process.stderr.write(`${JSON.stringify({ done, total })}\n`);
	});
	process.stdout.write(JSON.stringify(answer));
}
