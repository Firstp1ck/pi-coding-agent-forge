import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { ForkFoot } from "./foot.tsx";
import { messages } from "./messages.ts";
import { messageActionsPlugin } from "./plugin.ts";
import { ViewPart } from "./view-part.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(AnswerFoot, ForkFoot, { replaces: true })]);
	composerPart(self, { slot: "below", part: messageActionsPlugin.id("view"), component: ViewPart });
	self.contribute(Translations, messages.translations);
});
