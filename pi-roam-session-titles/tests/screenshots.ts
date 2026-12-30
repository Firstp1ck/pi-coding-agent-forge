// Writes `docs/screenshots/`: a suggested title above the message box, in both colour schemes. A made-up conversation; a
// local endpoint answers as the title model, so nothing leaves the machine.

import { mkdirSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";

const OUT = new URL("../docs/screenshots/", import.meta.url);
mkdirSync(OUT, { recursive: true });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const DIALOG = '[role="dialog"][aria-label="Generate session title"]';
const GENERATE = `[...document.querySelectorAll('${DIALOG} button')].find((el) => el.textContent.trim() === "Generate" && !el.disabled)`;
const ANSWER =
	"Sow both on the same day, in the same soil. Genovese germinates in about a week, Thai basil needs a few days more.\n\n" +
	"Keep twelve pots of each and count the seedlings every morning.";

const endpoint = createServer((req, res) => {
	req.resume().on("end", () => {
		const event = (delta: object, finish_reason: string | null) => {
			const choices = [{ index: 0, delta, finish_reason }];
			return `data: ${JSON.stringify({ id: "title", object: "chat.completion.chunk", created: 1, model: "gpt-7-luna", choices })}\n\n`;
		};
		res.writeHead(200, { "Content-Type": "text/event-stream" });
		res.end(
			`${event({ role: "assistant", content: "Basil Germination Trial" }, null)}${event({}, "stop")}data: [DONE]\n\n`,
		);
	});
});
await new Promise<void>((resolve) => endpoint.listen(0, "127.0.0.1", resolve));
const { port } = endpoint.address() as AddressInfo;

for (const colorScheme of ["dark", "light"] as const) {
	const page = await openPage(
		{
			plugins: [testPluginFrom(new URL("..", import.meta.url)), TEST_MODEL_PROVIDER],
			as: owner,
			viewport: CARD,
			colorScheme,
			allowWarnings: "the host's own pages are not under test",
		},
		ctx,
	);
	try {
		const { server, browser } = page;
		const userAgent = await browser.evaluate<string>("navigator.userAgent");
		await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
		await writeFile(
			join(server.dataDir, "models.json"),
			JSON.stringify({
				providers: {
					openai: {
						name: "OpenAI",
						baseUrl: `http://127.0.0.1:${port}/v1`,
						api: "openai-completions",
						apiKey: "fixture-key",
						models: [{ id: "gpt-7-luna", name: "GPT-7 Luna" }],
					},
				},
			}),
		);
		const store = await thingsStore(server.host, ctx);
		const chat = await testModelProvider(server, { workspace: store.pi, by: page.as, script: [ANSWER] }, ctx);
		const session = sessionOf(
			await store.makeWorkspace(
				{
					workspace: store.pi,
					kind: SessionWorkspace.name,
					name: "how do i compare two kinds of basil",
					by: { kind: "person", person: page.as.person },
					input: { model: { provider: chat, model: "faux-1", thinking: "off" }, location: null },
				},
				ctx,
			),
		);
		await server.host.root(
			async (root) =>
				(await root.get(SessionControl, { session })).send(
					{ text: "How do I compare two kinds of basil?", author: page.as, requestId: "screenshot" },
					root,
				),
			ctx,
		);
		await page.open(`/w/${store.pi}/${session}?app=pi.coding.app`);
		await browser.wait('document.body.textContent.includes("every morning.")');
		await browser.click('button[aria-label="Generate session title"]');
		await browser.wait(`document.querySelector('${DIALOG} select')?.options[0]?.textContent.includes("GPT-7 Luna")`);
		await browser.wait(GENERATE);
		await browser.evaluate(`${GENERATE}.click()`);
		await browser.wait(`document.querySelector('${DIALOG} output')?.textContent.includes("Basil Germination Trial")`);
		await pause(800);
		await publicScreenshot(page, (png) => writeFileSync(new URL(`suggestion-${colorScheme}.png`, OUT), png));
	} finally {
		await page.close(ctx);
	}
}
process.exit(0);
