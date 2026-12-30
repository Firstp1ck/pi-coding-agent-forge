// Whether some tool call of the session is under way or asleep, from Durable's live task graph.
//
// Durable looks a sleeping call's tool up by name when it wakes and when it is stopped: with the tool gone, a person's
// answers are lost and their questions stay asked. So the tool, once switched off, is taken away only when no tool
// call is left. The graph names no tools: another tool's call keeps it a moment longer, in which it refuses new calls.

import { BACKGROUND_CONTEXT, type Context, type NativeWatchable, reportError, until, withCancel } from "@earendil-works/pi-roam/v1";
import { ToolTask } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";

/** Calls `finished` once when no tool call of the session is left, unless the function it answers is called first. */
export function whenFinished(harness: NativeWatchable<OpenHarness | undefined>, finished: () => void): () => void {
	const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
	follow(harness, finished, context).catch((error: unknown) => {
		if (context.abortSignal?.aborted !== true) reportError("questionnaire: unfinished calls", error, BACKGROUND_CONTEXT);
	});
	return () => cancel("the questionnaire was given again");
}

async function follow(harness: NativeWatchable<OpenHarness | undefined>, finished: () => void, context: Context) {
	const open = await until(harness, (now) => now !== undefined, context);
	const graph = await open!.durable.watchTaskGraph(context);
	let over = false;
	const check = ({ tasks }: typeof graph.value) => {
		if (over || Object.values(tasks).some(({ kind }) => kind === ToolTask.definition.name)) return;
		over = true;
		finished();
	};
	check(graph.value);
	if (over) return void graph.stop();
	graph.start(async (call) => {
		if (call.kind === "value") check(call.value);
	});
}
