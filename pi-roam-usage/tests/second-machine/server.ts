// The second machine's server facet: this device's own shell and files, in the home of its own.

import { contribute, defineFacet, type FolderPath } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { HOME_IN, Second, secondPlugin } from "./contract.ts";

export default defineFacet((host) => {
	thingServer(host, Second, { implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }) });
	contribute(host, secondPlugin.id("host"), (self) =>
		self.contribute(MachineHosts, {
			kind: Second.name,
			connect: async () => {
				const home = process.env[HOME_IN] as FolderPath | undefined;
				if (home === undefined) throw new Error("the second machine has no home");
				// The test's own variables name the other home's folders.
				const agent = `${home}/.pi/agent`;
				const own = { PI_CODING_AGENT_DIR: agent, PI_CODING_AGENT_SESSION_DIR: `${agent}/sessions` };
				const shellEnv = { PATH: process.env.PATH ?? "", HOME: home, ...own };
				const env = new NodeExecutionEnv({ cwd: home, shellPath: "/bin/sh", shellEnv });
				const uploads = `${home}/uploads` as FolderPath;
				return { host: { env, home, hidden: [], platform: "posix", uploads, fetch }, close() {} };
			},
		}),
	);
});
