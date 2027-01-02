import { defineFacet } from "@earendil-works/pi-roam/v1";
import { fauxProvider } from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { Key, Ultra } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, Ultra);
	thingHarness(self, Key);
	self.contribute(
		ModelProviderCode,
		[Ultra, Key].map((kind) => ({
			kind: kind.name,
			load: async () => fauxProvider({ provider: "google-ai-ultra" }).provider,
		})),
	);
});
