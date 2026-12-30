// The page facet: a flat thread list above the Coding rail's own sections, a header line with the project filter, the
// foot in another order, and the stylesheet over the host's rail. Rows, menus, Search, New and Archive stay the host's;
// the row menu gains Snooze, Wake, Settle, Reopen and Session details.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, InfoIcon, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailSections, RailFootView } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect } from "react";
import { makeCollapse } from "./collapse.ts";
import { FootActions } from "./contract.web.ts";
import { Details, SessionDetails } from "./details.ts";
import { Drafts, FollowDrafts, UnsentDrafts } from "./drafts.ts";
import { Foot } from "./foot.tsx";
import { Header } from "./header.tsx";
import { messages } from "./messages.ts";
import { threadSidebar } from "./plugin.ts";
import "./sidebar.module.css";
import { settleActions } from "./settle.tsx";
import { FollowWoken, snoozeActions } from "./snooze.tsx";
import { ThreadsSection } from "./threads.tsx";

export default defineFacet((host, self) => {
	host.serve(FootActions, {
		compose: (table) => {
			const actions = new Map(table.flatMap(({ value }) => value).toReversed().map((action) => [action.part, action]));
			return [...actions.values()].sort((a, b) => a.order - b.order || (a.part < b.part ? -1 : 1));
		},
	});
	const collapse = makeCollapse();
	const details = new SessionDetails();
	const drafts = new UnsentDrafts();
	// For the page's life: a phone's closed drawer and the project folders have no list, but composers all the same.
	pageHold(self, () => <FollowDrafts drafts={drafts} />);
	pageHold(self, () => <FollowWoken details={details} />);
	self.contribute(CodingRailSections, [
		{
			slot: "header",
			part: threadSidebar.id("header"),
			order: 0,
			component: ({ root }) => {
				useEffect(() => details.noteRoot(root), [root]);
				return <Header collapse={collapse} root={root} />;
			},
		},
		{
			slot: "body",
			part: threadSidebar.id("threads"),
			order: 5,
			component: (props) => (
				<Details value={details}>
					<Drafts value={drafts}>
						<ThreadsSection {...props} />
					</Drafts>
				</Details>
			),
		},
	]);
	// In the row menu, for touch and the keyboard and for reading at leisure; only where the list shows the row as a card, never in the
	// project folders.
	self.contribute(CodingRailActions, [
		...snoozeActions(details),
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
