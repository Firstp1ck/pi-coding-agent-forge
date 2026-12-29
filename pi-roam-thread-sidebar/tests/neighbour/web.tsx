import { Button } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { AddIcon } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { useState } from "react";
import { neighbour } from "./plugin.ts";

function Action() {
	const [pressed, press] = useState(false);
	return (
		<Button data-neighbour-action="" hierarchy="tertiary" iconStart={<AddIcon />} onClick={() => press(true)}>
			{pressed ? "Neighbour pressed" : "Neighbour action"}
		</Button>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "header", part: neighbour.id("action"), order: 1, component: Action },
		{ slot: "body", part: neighbour.id("group"), order: 20, component: () => <p data-neighbour-group="">Neighbour group</p> },
	]);
});
