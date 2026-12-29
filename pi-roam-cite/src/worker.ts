import { defineFacet } from "@earendil-works/pi-roam/v1";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { expandCitation } from "./expansion.ts";
import { CitationMention } from "./own.ts";
import { SIDE_CHATS, serveSideChats } from "./side-chat.ts";

export default defineFacet((host, self) => {
	// A citation carries all there is to read: nothing to look up, nothing the agents could be refused.
	mentionExpander(self, CitationMention, {
		ids: () => [],
		available: () => ({ kind: "readable" }),
		expand: async (citation, _at, budget) => expandCitation(citation, budget),
	});
	serveSideChats(host);
	self.contribute(HarnessPlugins, [SIDE_CHATS]);
});
