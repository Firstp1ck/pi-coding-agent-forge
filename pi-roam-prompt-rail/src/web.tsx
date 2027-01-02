import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { HistoryIcon, plugin } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { Rail } from "./rail.tsx";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		// A side entry for its `commands` alone: Pi mounts them in each session's frame, for people who may only read too.
		// Nothing opens the entry itself.
		sidePart({
			token: plugin("firstpick.prompt-rail").sidePart<undefined>("rail"),
			title: messages.message("title"),
			icon: HistoryIcon,
			component: () => null,
			opens: "open",
			commands: Rail,
		}),
	]);
	self.contribute(Translations, messages.translations);
});
