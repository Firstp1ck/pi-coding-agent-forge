// A disposable Pi with this plugin, opened in headless Chromium.

import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type OpenedPage, openPage, owner, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

export const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
export const SETTINGS = "/?app=pi.coding.app&modal=pi.chrome.me/appearance";

export async function world(options: {
	readonly viewport: Viewport;
	readonly colorScheme?: "light" | "dark";
	readonly plugins?: readonly string[];
}): Promise<{ readonly page: OpenedPage; close(): Promise<void> }> {
	const page = await openPage(
		{
			plugins: [PLUGIN, ...(options.plugins ?? [])],
			viewport: options.viewport,
			colorScheme: options.colorScheme ?? "dark",
			allowWarnings: "the host's own pages are not under test",
			as: (server) => owner(server, ctx),
		},
		ctx,
	);
	// English whatever the machine's language is.
	const userAgent = await page.browser.evaluate<string>("navigator.userAgent");
	await page.browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
	return { page, close: () => page.close(ctx) };
}
