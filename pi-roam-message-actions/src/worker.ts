import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { serveHistory } from "./history.ts";
import { messageActionsPlugin } from "./plugin.ts";
import { serveRewind } from "./rewind.ts";
import { registriesOf } from "./session.ts";
import { serveShell } from "./shell.ts";
import { serveSkills } from "./skills.ts";
import { snapshots } from "./snapshots.ts";

export default defineFacet((host) => {
	serveRewind(host);
	serveHistory(host);
	serveShell(host);
	serveSkills(host);
	contribute(host, messageActionsPlugin.id("snapshots"), (self) => {
		const { harness, settings } = registriesOf(self);
		const runtime = self.registry(WorkerRuntime);
		self.contribute(HarnessPlugins, [
			snapshots(() => {
				const [open, known] = [harness.value, settings.value];
				if (open === undefined || open.closing || known?.known !== true) return undefined;
				return { open, session: runtime.value.session, conversation: known.main };
			}),
		]);
	});
});
