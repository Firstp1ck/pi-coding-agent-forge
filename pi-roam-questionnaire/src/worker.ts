// The worker facet: the `questionnaire` tool, given to a session's main agent while the nearest questionnaire thing has
// it on, and a prompt section saying when to use it.
//
// A call raises one request, keeps its id in the call's task (a memo) and sleeps until it settles: no invocation is
// held meanwhile, so the worker may stop and the server may restart. Each wake runs `execute` from the top; raising
// again from the same call answers the same request, with the status a restart may have missed.

import {
	type Context,
	checkValue,
	contribute,
	defineFacet,
	described,
	forbidden,
	invalid,
	lit,
	obj,
	opt,
	type RequestId,
	SessionRequestWrites,
	type Static,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	section,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	answered,
	defineTool,
	managedPart,
	SessionHarness,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { QuestionnaireTools, QuestionsRequest, SWITCHES, TOOL } from "./contract.ts";
import { questionnairePlugin } from "./plugin.ts";
import { answeredWith, Outcome, type Question, Questions, unanswered, wrongQuestions } from "./questions.ts";
import { whenFinished } from "./unfinished.ts";

/** The memos of a call's task: that it began to ask, and the request it raised. */
const ASKING = questionnairePlugin.id("asking");
const ASKED = questionnairePlugin.id("asked");

const WHEN = `When you need a decision, a preference or a missing detail from the person and can list likely answers, call \`${TOOL}\` instead of asking in your reply. It waits and returns their answers, and you go on in the same turn.
- Find out yourself what files or tools can tell you. Ask only what changes what you do next.
- Put related questions into one call. Mark the option you recommend with \`recommended\`.
- Never use it for passwords, keys or other secrets: answers are stored with the session.
- If it returns no answers, don't guess them.`;

/** Whether the agents may start a call now, else why not. */
type Allowed = () => string | undefined;

function askTool(allowed: Allowed) {
	return defineTool({
		name: TOOL,
		direct: true,
		// A subagent's conversation is seldom open: it reports to the main agent, which asks.
		scope: "main",
		description:
			"Asks the person one or more single- or multiple-choice questions in a panel above their message field, waits " +
			"for the answers and returns them. They can type an answer of their own unless `allowOther` is false.",
		parameters: obj({
			action: opt(described(lit("start"), "Not needed.")),
			questions: described(Questions, "Everything you need to know now, in one call."),
		}),
		structuredOutputSchema: Outcome,
		// Whole: the largest answers the schema takes, every character escaped, are about 2.5 MB on one line.
		outputLimits: { maxBytes: 4 * 1024 * 1024 },
		// Run again it raises nothing new: the same call is given the same request.
		replay: "safe",
		execute: async ({ questions }, api, context) => {
			if (api.wake === undefined) {
				const refused = allowed();
				if (refused !== undefined) throw forbidden(refused);
				const wrong = wrongQuestions(questions);
				if (wrong !== undefined) throw invalid("args", `${TOOL}: ${wrong}`);
				// Asked on the next pass, at once: a call that has slept is cleaned up (`cancel`) however it is stopped, one
				// stopped in its first pass isn't, and its questions would stay asked.
				return { kind: "sleep", until: api.now() };
			}
			const asked = await api.memo<RequestId>(ASKED, context);
			if (asked !== undefined) {
				const settled = await api.readSignal(RequestSettled, asked, context);
				if (settled?.kind === "value") return answered(outcomeOf(questions, settled.value));
			}
			let receipt: Awaited<ReturnType<typeof ask>>;
			try {
				await api.memo(ASKING, true, context);
				receipt = await ask(questions, api, context);
			} catch (error) {
				// A wake while the server's part isn't back (the plugin reloads) waits on the request already asked.
				if (asked === undefined) throw error;
				return { kind: "sleep", signals: [RequestSettled.key(asked)] };
			}
			if (asked === undefined) await api.memo<RequestId>(ASKED, receipt.request, context);
			// Closed with no wake to come (its session was archived while it waited): never asleep for good.
			if (receipt.status !== "open" && receipt.status !== "resolved") return answered(unanswered(receipt.status));
			return { kind: "sleep", signals: [RequestSettled.key(receipt.request)] };
		},
		// Stopped: nobody is asked any more. Stopped between the ask and the note of its request, asking again gives it.
		cancel: async ({ questions }, api, context) => {
			if ((await api.memo<boolean>(ASKING, context)) === undefined) return;
			const asked = await api.memo<RequestId>(ASKED, context);
			await withdraw(asked ?? (await ask(questions, api, context)).request, context);
		},
	});
}

/** Asks `questions` from the call of `api`: the same call gets the same request each time. */
function ask(questions: Question[], api: Parameters<typeof withRequestInvocation>[0], context: Context) {
	return raiseAsAgents(QuestionsRequest, { input: { questions }, why: "" }, withRequestInvocation(api, context));
}

/** What the agent gets of a settled request. */
function outcomeOf(questions: readonly Question[], { status, result }: RequestSettledValue): Outcome {
	if (status !== "resolved") return unanswered(status);
	// Stored JSON, checked by the server when it was answered.
	if (checkValue(QuestionsRequest.answer, result) !== undefined) return unanswered("closed");
	return answeredWith(questions, (result as Static<typeof QuestionsRequest.answer>).answers);
}

async function withdraw(request: RequestId, context: Context): Promise<void> {
	await chord(async (ctx) => {
		const worker = ctx.principal;
		if (worker?.kind !== "worker") return;
		await (await ctx.get(SessionRequestWrites, { session: worker.session })).withdraw({ request }, ctx);
	}, context);
}

/** Said while the agent of the conversation has the tool: a subagent has none. */
const whenSection = section("questionnaire", ({ agent }) =>
	agent.tools.some((tool) => tool.name === TOOL) ? WHEN : undefined,
);

export default defineFacet((host, self) => {
	// The part follows the open harness, a registry: read from an object's `self`, so it has a host-lifetime one.
	contribute(host, questionnairePlugin.id("agent"), (self) => {
		const harness = self.registry(SessionHarness);
		let nearestNow: string | undefined;
		// Whether the tool, no longer given, has no call left that needs it (`unfinished.ts`).
		let gone = false;
		thingHarness(self, QuestionnaireTools, (things) => {
			const nearest = things.at(-1);
			nearestNow = nearest?.thing;
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			const off = use?.disabled.value ?? [];
			const given = use !== undefined && !off.includes("ask");
			if (given) gone = false;
			// A call is checked again: the model may have made it before the tool was taken away.
			const allowed: Allowed = () => {
				const now = nearest !== undefined && nearestNow === nearest.thing ? withTicks(nearest.ref, "use") : undefined;
				return now === undefined || now.disabled.value.includes("ask") ? `${TOOL} is switched off here` : undefined;
			};
			const switched =
				use === undefined ? undefined : againWhen([use.disabled], (now: readonly string[]) => [...now].sort().join(","));
			const finishing =
				given || gone
					? undefined
					: (refresh: () => void) =>
							whenFinished(harness, () => {
								gone = true;
								refresh();
							});
			return {
				...(given || !gone ? { tools: [askTool(allowed)] } : {}),
				...(given ? { prompt: [whenSection] } : {}),
				...(use === undefined ? {} : managedPart(off)),
				again: againAll(...[switched, finishing].filter((each) => each !== undefined)),
			};
		});
	});
	switchesTools(self, QuestionnaireTools, {
		description: `Questionnaire: whether agents get the \`${TOOL}\` tool, which asks a person questions.`,
		names: SWITCHES,
		seed: "Questionnaire",
	});
});
