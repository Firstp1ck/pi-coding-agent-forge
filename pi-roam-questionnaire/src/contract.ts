// The questionnaire's names, shared by every facet.
//
// - `QuestionnaireTools`: the thing that gives the agents the tool. Pi seeds one, so every session has it; a place can
//   switch it off or hide it, as it can with each of Pi's own tool sets.
// - `QuestionsRequest`: a set of questions put to the people in a session. Raised from the tool call that waits for
//   it; `notice: false`: its settlement wakes that call instead of starting a turn.

import { invalid, obj, participant } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { questionnairePlugin } from "./plugin.ts";
import { Answers, areAnswers, Questions } from "./questions.ts";

/** The tool's name for the model. */
export const TOOL = "questionnaire";

/** The one switch: the tool. */
export const SWITCHES = ["ask"] as const;

export const QuestionnaireTools = questionnairePlugin.thing("tools", toolSwitches(SWITCHES, "Questionnaire"));

export const QuestionsRequest = questionnairePlugin.request("questions", {
	version: 1,
	input: obj({ questions: Questions }),
	answer: obj({ answers: Answers }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("requestTitle"),
	describe: ({ questions }) =>
		questions.length === 1 ? questions[0]!.prompt : `${questions[0]!.prompt} (+${questions.length - 1})`,
	validateAnswer: ({ questions }, { answers }) => {
		if (!areAnswers(questions, answers)) throw invalid("args", "These answers don't fit the questions.");
	},
});
