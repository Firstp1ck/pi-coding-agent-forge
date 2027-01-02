// A second machine for tests, whose home is the folder `HOME_IN` names.

import { obj, plugin } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";

export const secondPlugin = plugin("usage-test.second-machine");

export const HOME_IN = "USAGE_TEST_SECOND_HOME";

export const Second = secondPlugin.thing("second", {
	implements: Machine,
	version: 1,
	seed: { name: "Second machine", input: {} },
	input: obj({}),
	ticks: {},
});
