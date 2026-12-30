// The page facet: the usage page over any page, the command that opens it, and its button in the Coding app's
// sidebar: an icon in the foot where Thread Sidebar draws it, else a button below Search.

import { Button } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type Command, command, pageHold, useCommand, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { modalRouteView, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { messages } from "./messages.ts";
import { usagePlugin } from "./plugin.ts";
import { FootActions } from "./web/foot.ts";
import { UsageIcon } from "./web/icon.tsx";
import { UsageModal } from "./web/page.tsx";
import { UsagePage, usageRoute } from "./web/route.ts";

const OpenUsage: Command = {
	id: usagePlugin.id("open"),
	title: messages.message("open"),
	icon: UsageIcon,
	searchTerms: [messages.message("searchCost")],
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	modalRouteView(self, { id: UsagePage, component: UsageModal, route: usageRoute });
	command(self, OpenUsage);
	pageHold(self, function UsageCommandHold() {
		useCommand(OpenUsage, () => openModalRoute(UsagePage));
		return null;
	});
	self.contribute(FootActions, [
		{
			part: usagePlugin.id("open"),
			title: messages.message("title"),
			icon: UsageIcon,
			order: 10,
			run: () => openModalRoute(UsagePage),
		},
	]);
	self.contribute(CodingRailSections, [
		{ slot: "header", part: usagePlugin.id("open"), order: 3, component: RailButton },
	]);
});

function RailButton() {
	const { t } = useMessages(messages);
	// The foot has it.
	if (useRegistry(FootActions) !== undefined) return null;
	return (
		<Button
			data-usage-open=""
			hierarchy="tertiary"
			iconStart={<UsageIcon />}
			onClick={() => openModalRoute(UsagePage)}
		>
			{t("title")}
		</Button>
	);
}
