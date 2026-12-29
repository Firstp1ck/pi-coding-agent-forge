// The page facet: a flat thread list above the Coding rail's own sections, a header line with the project filter, the
// foot in another order, and the stylesheet over the host's rail. Rows, menus, Search, New and Archive stay the host's;
// the row menu gains Settle, Reopen and Session details.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, InfoIcon } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailSections, RailFootView } from "@earendil-works/pi-roam/v1/web/coding";
import { makeCollapse } from "./collapse.ts";
import { Details, SessionDetails } from "./details.ts";
import { Foot } from "./foot.tsx";
import { Header } from "./header.tsx";
import { messages } from "./messages.ts";
import { threadSidebar } from "./plugin.ts";
import "./sidebar.module.css";
import { settleActions } from "./settle.tsx";
import { ThreadsSection } from "./threads.tsx";

export default defineFacet((_host, self) => {
	const collapse = makeCollapse();
	const details = new SessionDetails();
	self.contribute(CodingRailSections, [
		{
			slot: "header",
			part: threadSidebar.id("header"),
			order: 0,
			component: ({ root }) => <Header collapse={collapse} root={root} />,
		},
		{
			slot: "body",
			part: threadSidebar.id("threads"),
			order: 5,
			component: (props) => (
				<Details value={details}>
					<ThreadsSection {...props} />
				</Details>
			),
		},
	]);
	// In the row menu, for touch and the keyboard and for reading at leisure; only where the list shows the row as a card, never in the
	// project folders.
	self.contribute(CodingRailActions, [
		...settleActions(details),
		{
			id: threadSidebar.id("details"),
			title: messages.message("details"),
			icon: InfoIcon,
			order: 85,
			appliesTo: (row) => row.kind === "workspace" && details.has(row.workspace),
			run: async (row) => details.openSheet(row.workspace),
		},
	]);
	self.contribute(Components, [
		componentOf(RailFootView, ({ model }) => <Foot collapse={collapse} model={model} />, { replaces: true }),
	]);
	self.contribute(Translations, messages.translations);
});
