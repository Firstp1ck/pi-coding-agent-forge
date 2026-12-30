// The server facet: the tool's switch, a value per thing, and the questions' request type. The worker raises the
// requests, and Pi wakes the waiting call when one settles: nothing more here.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { QuestionnaireTools, QuestionsRequest, SWITCHES } from "./contract.ts";
import { questionnairePlugin } from "./plugin.ts";

const Switches = questionnairePlugin.thingValue(QuestionnaireTools, "switches", switchesValue(SWITCHES));

export default defineFacet((host, self) => {
	serveRequestTypes(self, [QuestionsRequest]);
	serveToolSwitches(host, QuestionnaireTools, SWITCHES, Switches);
});
