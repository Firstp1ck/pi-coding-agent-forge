// Runs the snapshots' scripts (`scripts.ts`) where a conversation works, and reads what they answer.

import { type Context, reportError, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { EntryId } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Files, NoFiles } from "./own.ts";
import { CHECK, ENDED, REVERT, SAVE, UNDO } from "./scripts.ts";

/** Seconds: a message waits this long at most for its snapshot, then goes without. */
const SAVE_TIMEOUT = 20;
const TIMEOUT = 60;

/** The conversation whose folder is meant, in its session's open harness. */
export type Place = { readonly open: OpenHarness; readonly session: SessionId; readonly conversation: ConversationKey };

/** The last line of `script`'s output, by words; none where the conversation works nowhere. */
async function run(
	{ open, session, conversation }: Place,
	script: string,
	values: Readonly<Record<string, string>>,
	timeout: number,
	context: Context,
): Promise<readonly string[] | undefined> {
	const location = await open.location(conversation, context);
	const env = location === undefined ? undefined : await open.env(location, context);
	if (location === undefined || env === undefined) return undefined;
	const out = { stdout: "", stderr: "" };
	const options = {
		cwd: location.folder,
		env: { ...values, SESSION: session },
		timeout,
		onOutput: (text: string, _context: Context, info: { readonly stream: "stdout" | "stderr" }) => {
			out[info.stream] = (out[info.stream] + text).slice(-4_000);
		},
	};
	const ran = await env.exec(["sh", "-c", script], options, context);
	if (!ran.ok) throw ran.error;
	if (ran.value.exitCode !== 0) throw new Error(`git: ${out.stderr.trim() || `exit code ${ran.value.exitCode}`}`);
	return out.stdout.trim().split("\n").at(-1)!.split(" ");
}

/** Saves the files before the messages `entries`. One that fails is reported, and its message goes on without. */
export async function saveFiles(at: Place, entries: readonly EntryId[], context: Context): Promise<void> {
	try {
		await run(at, SAVE, { ENTRIES: entries.join(" ") }, SAVE_TIMEOUT, context);
	} catch (error) {
		if (context.abortSignal?.aborted !== true) reportError("message-actions: saving files", error, context);
	}
}

/** Notes that a run ended, for other sessions in the same worktree. */
export async function noteEnd(at: Place, context: Context): Promise<void> {
	try {
		await run(at, ENDED, {}, SAVE_TIMEOUT, context);
	} catch (error) {
		if (context.abortSignal?.aborted !== true) reportError("message-actions: noting a run's end", error, context);
	}
}

/** Whether the files can go back to before `entry`. */
export async function checkFiles(at: Place, entry: EntryId, context: Context): Promise<Files> {
	try {
		const said = await run(at, CHECK, { ENTRY: String(entry) }, TIMEOUT, context);
		if (said === undefined) return { kind: "none", why: "no-location" };
		if (said[0] === "ready") return { kind: "ready", count: Number(said[1]), state: said[2]! };
		return { kind: "none", why: said[1] as NoFiles };
	} catch (error) {
		if (context.abortSignal?.aborted === true) throw error;
		reportError("message-actions: checking files", error, context);
		return { kind: "none", why: "files-failed" };
	}
}

/** Puts the files back to before `entry`, if they still are in `state`; answers how to undo that, or why not. */
export async function revertFiles(
	at: Place,
	entry: EntryId,
	state: string,
	context: Context,
): Promise<{ readonly undo: (context: Context) => Promise<void> } | NoFiles> {
	const said = await run(at, REVERT, { ENTRY: String(entry), STATE: state }, TIMEOUT, context);
	if (said?.[0] !== "done") return (said?.[1] as NoFiles | undefined) ?? "no-location";
	const values = { ENTRY: String(entry), BACKUP: said[1]! };
	return {
		undo: async (context) => {
			const undone = await run(at, UNDO, values, TIMEOUT, context);
			if (undone?.[0] !== "ok") throw new Error(`message-actions: the files are not back; they are kept in commit ${said[1]}`);
		},
	};
}
