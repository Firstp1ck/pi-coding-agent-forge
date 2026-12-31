// The page facet: draws every page in the person's look, and adds Appearance to their settings, with a command to it.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, command, pageHold, useCommand } from "@earendil-works/pi-roam/v1/web";
import { MeModalRoute, meRoute } from "@earendil-works/pi-roam/v1/web/chrome";
import { openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { messages } from "./messages.ts";
import { themesPlugin } from "./plugin.ts";
import { AppearanceSection } from "./web/appearance.tsx";
import { BrushIcon } from "./web/icons.tsx";
import { LookHold } from "./web/look-hold.tsx";

/** The section's piece of the address: `?modal=pi.chrome.me/appearance`. */
const SECTION = "appearance";

const OpenAppearance: Command = {
	id: themesPlugin.id("open"),
	title: messages.message("open"),
	icon: BrushIcon,
	searchTerms: [messages.message("search")],
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, LookHold);
	preferenceSection(self, {
		name: SECTION,
		title: messages.message("appearance"),
		icon: BrushIcon,
		component: AppearanceSection,
	});
	command(self, OpenAppearance);
	pageHold(self, function AppearanceCommandHold() {
		useCommand(OpenAppearance, () =>
			openModalRoute(MeModalRoute, meRoute.format({ kind: "section", name: SECTION })),
		);
		return null;
	});
});
