// The overview plugin's web facet: the card as a side entry of a session view (a tab, and the phone's view) whose
// commands float it beside the transcript, the card on the start screen, and the invisible composer part it writes tasks through. Also the terminal
// drawer's and the right panel's toggles, the launcher the panel starts with, the Browser surface, and the picker
// of the branch Changes compares with.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, PublicIcon, plugin, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { composerPart, SessionParts, type SidePartProps, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { overviewPlugin } from "./plugin.ts";
import { Browser, BrowserPane } from "./web/browser.tsx";
import { OverviewCard } from "./web/card.tsx";
import { contributeComparePicker } from "./web/compare.tsx";
import { ComposerReporter } from "./web/composer.ts";
import { Floating, OpenSurface, ToggleDrawer, ToggleOverview, TogglePanel } from "./web/floating.tsx";
import { PanelIcon } from "./web/icons.tsx";
import { browserRoute } from "./web/local-url.ts";
import styles from "./web/overview.module.css";
import { contributePaneLayout } from "./web/pane-layout.tsx";
import { SurfacesPane } from "./web/panels.ts";
import { contributeStart } from "./web/start.tsx";
import { Surfaces } from "./web/surfaces.tsx";

/** The Overview pane, a side entry of `SessionParts`. */
const OverviewPane = plugin("firstpick.overview").sidePart<undefined>("card");

function Pane({ session, conversation }: SidePartProps<undefined>) {
	return (
		<div className={styles.pane}>
			<OverviewCard conversation={conversation} session={session} />
		</div>
	);
}

export default defineFacet((host, self) => {
	for (const each of [ToggleOverview, ToggleDrawer, TogglePanel, OpenSurface]) command(self, each);
	contributePaneLayout(host);
	contributeStart(host);
	contributeComparePicker(host);
	self.contribute(SessionParts, [
		sidePart({
			token: OverviewPane,
			title: messages.message("title"),
			icon: ViewAgendaIcon,
			component: Pane,
			commands: Floating,
		}),
		sidePart({
			token: SurfacesPane,
			title: messages.message("openSurface"),
			icon: PanelIcon,
			component: Surfaces,
			// The "+" lists the same views by itself.
			opens: "open",
		}),
		sidePart({
			token: BrowserPane,
			title: messages.message("browser"),
			icon: PublicIcon,
			component: Browser,
			route: browserRoute,
			// A page in a frame starts over when it is mounted again.
			keepMounted: true,
		}),
	]);
	composerPart(self, { slot: "controls", part: overviewPlugin.id("composer"), component: ComposerReporter });
	self.contribute(Translations, messages.translations);
});
