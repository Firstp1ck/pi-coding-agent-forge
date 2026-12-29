// The overview plugin's web facet: the card as a side entry of a session view (a tab, and the phone's view) whose
// commands float it beside the transcript, and the invisible composer part it writes tasks through.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, plugin, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { composerPart, SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { overviewPlugin } from "./plugin.ts";
import { OverviewCard } from "./web/card.tsx";
import { ComposerReporter } from "./web/composer.ts";
import { Floating, ToggleOverview } from "./web/floating.tsx";
import styles from "./web/overview.module.css";

/** The Overview pane, a side entry of `SessionParts`. */
const OverviewPane = plugin("firstpick.overview").sidePart<undefined>("card");

function Pane({ session, conversation }: SidePartProps<undefined>) {
	return (
		<div className={styles.pane}>
			<OverviewCard conversation={conversation} session={session} />
		</div>
	);
}

export default defineFacet((_host, self) => {
	command(self, ToggleOverview);
	self.contribute(SessionParts, [
		sidePart({
			token: OverviewPane,
			title: messages.message("title"),
			icon: ViewAgendaIcon,
			component: Pane,
			commands: Floating,
		}),
	]);
	composerPart(self, { slot: "controls", part: overviewPlugin.id("composer"), component: ComposerReporter });
	self.contribute(Translations, messages.translations);
});
