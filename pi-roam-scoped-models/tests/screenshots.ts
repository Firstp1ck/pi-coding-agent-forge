// Writes `docs/screenshots/`: the favorites on a desktop, light and dark, a provider's models, a search, and a phone.
// The session, its providers and the favorites are made up.

import { writeFileSync } from "node:fs";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { world } from "./world.ts";

const OUT = new URL("../docs/screenshots/", import.meta.url);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const { viewport, colorScheme, name } of [
	{ viewport: CARD, colorScheme: "dark", name: "dark" },
	{ viewport: CARD, colorScheme: "light", name: "light" },
	{ viewport: PHONE, colorScheme: "dark", name: "phone-dark" },
] as const) {
	const { page, session, store, model } = await world({ viewport, colorScheme });
	const { browser } = page;
	const save = (shows: string) =>
		publicScreenshot(page, (png) => writeFileSync(new URL(`${shows}-${name}.png`, OUT), png));
	try {
		await store([
			model("OpenAI", "GPT-7 Sol"),
			model("Anthropic", "Claude Opus 7"),
			model("OpenRouter", "Z.ai: GLM Flash"),
			model("OpenRouter", "DeepSeek: DeepSeek Flash"),
			model("lmstudio", "Qwen4 35B"),
		]);
		await page.open(`/at/w/${session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-providers-model-trigger]")`);
		await pause(1000);
		await browser.click("[data-providers-model-trigger]");
		await browser.wait(`document.querySelectorAll("[data-scoped-models] [data-providers-model]").length === 5`);
		await pause(600);
		await save("favorites");
		if (name !== "dark") continue;
		await browser.call("Input.insertText", { text: "flash" });
		await pause(600);
		await save("search");
	} finally {
		await page.close(ctx);
	}
}
process.exit(0);
