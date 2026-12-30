// The web facet: the chat as a side tab of a session (and the phone's view), whose commands float it over the
// transcript from a title bar button.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, GroupIcon, plugin, requestForm } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { AskForChat } from "./request.ts";
import { Floating, ToggleChat } from "./web/floating.tsx";
import { ChatPane } from "./web/pane.tsx";
import { AskForm } from "./web/request-form.tsx";

const Tab = plugin("firstpick.people-chat").sidePart<undefined>("tab");

export default defineFacet((_host, self) => {
	command(self, ToggleChat);
	self.contribute(SessionParts, [
		sidePart({
			token: Tab,
			title: messages.message("title"),
			icon: GroupIcon,
			component: ChatPane,
			commands: Floating,
		}),
	]);
	requestForm(self, AskForChat, AskForm, { icon: GroupIcon, keepDraft: true });
	self.contribute(Translations, messages.translations);
});
