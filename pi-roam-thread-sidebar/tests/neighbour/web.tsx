import { Button } from "@earendil-works/elanor-react";
import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { messages } from "@earendil-works/pi-roam/v1/coding";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useState } from "react";
import { neighbour } from "./plugin.ts";

// As a plugin without this package's contract declares it.
const FootActions = plugin("firstpick.thread-sidebar").registry<readonly object[], readonly object[]>("foot-actions", {
	version: 1,
});

function Action() {
	const [pressed, press] = useState(false);
	return (
		<Button data-neighbour-action="" hierarchy="tertiary" iconStart={<AddIcon />} onClick={() => press(true)}>
			{pressed ? "Neighbour pressed" : "Neighbour action"}
		</Button>
	);
}

export default defineFacet((_host, self) => {
	const press = () => document.body.toggleAttribute("data-neighbour-foot");
	const foot = { title: messages.message("newSession"), icon: AddIcon, run: press };
	self.contribute(FootActions, [
		{ ...foot, part: neighbour.id("second"), order: 2 },
		{ ...foot, part: neighbour.id("first"), order: 1 },
	]);
	self.contribute(CodingRailSections, [
		{ slot: "header", part: neighbour.id("action"), order: 1, component: Action },
		{ slot: "body", part: neighbour.id("group"), order: 20, component: () => <p data-neighbour-group="">Neighbour group</p> },
	]);
});
