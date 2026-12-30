// The page facet: the questions above the message field, the same form in the card's and the Inbox's sheet, the tool's
// words in the transcript, and the switch in Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, command, HowToVoteIcon, requestForm } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { composerPart, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { QuestionnaireTools, QuestionsRequest, SWITCHES, TOOL } from "./contract.ts";
import { DockPart } from "./dock.tsx";
import { QuestionsForm } from "./form.tsx";
import { PICK_OPTION } from "./keys.ts";
import { messages } from "./messages.ts";
import { questionnairePlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	requestForm(self, QuestionsRequest, QuestionsForm, {
		icon: HowToVoteIcon,
		title: messages.message("requestTitle"),
		// The form stays while the request is read again: the focus and the caret with it.
		keepDraft: true,
	});
	composerPart(self, { slot: "below", part: questionnairePlugin.id("dock"), component: DockPart });
	for (const pick of PICK_OPTION) command(self, pick);
	toolCard(self, TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("cardAsked") }),
		running: () => ({ kind: "tool", verb: messages.message("cardAsking") }),
	});
	switchesPage(self, QuestionnaireTools, {
		makeRow: CheckRow,
		title: messages.message("kindTitle"),
		icon: HowToVoteIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: { ask: { label: messages.message("toolAsk") } },
	});
	self.contribute(Translations, messages.translations);
});
