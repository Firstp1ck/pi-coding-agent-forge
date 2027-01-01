// The server facet: declares the favorites, and reads the models Pi in the terminal is scoped to for an owner.

import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { Favorites, TerminalScope } from "./own.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [Favorites]);
	host.serve(TerminalScope, () => ({ read: () => terminalScope() }), { admit: admitOwner });
});

/** Nothing where Pi isn't set up, or its file can't be read: it is only an offer. */
async function terminalScope(): Promise<string[]> {
	const folder = process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi", "agent");
	try {
		const settings: unknown = JSON.parse(await readFile(join(folder, "settings.json"), "utf8"));
		const models = (settings as { enabledModels?: unknown } | null)?.enabledModels;
		return Array.isArray(models) ? models.filter((each) => typeof each === "string").slice(0, 500) : [];
	} catch {
		return [];
	}
}
