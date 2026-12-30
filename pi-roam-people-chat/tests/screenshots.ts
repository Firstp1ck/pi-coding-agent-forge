// Writes `docs/screenshots/`: the window over a session on a desktop, light and dark, one's own password, picking a message for Pi, Pi's request,
// and a phone. They are published: everyone in them is made up, and the machine's and the account's names are replaced.

import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { callAnswer, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { ANSWER, ask, letIn, PASSWORD, pageWorld, say, setUp, start } from "./world.ts";

const SHOTS = fileURLToPath(new URL("../docs/screenshots/", import.meta.url));
const CALL = callAnswer("codemode", {
	code: 'return await tools.firstpick__people_chat__ask({ why: "What you found out about the header check." })',
});
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const { file, viewport, colorScheme, shows } of [
	{ file: "window-dark", viewport: CARD, colorScheme: "dark", shows: "chat" },
	{ file: "window-light", viewport: CARD, colorScheme: "light", shows: "chat" },
	{ file: "password-dark", viewport: CARD, colorScheme: "dark", shows: "password" },
	{ file: "send-to-pi-dark", viewport: CARD, colorScheme: "dark", shows: "picking" },
	{ file: "ask-dark", viewport: { width: 1100, height: 900, phone: false }, colorScheme: "dark", shows: "request" },
	{ file: "phone-dark", viewport: PHONE, colorScheme: "dark", shows: "chat" },
] as const) {
	const { page, people } = await pageWorld({ viewport, colorScheme, script: [ANSWER, CALL, "I asked you for it."] });
	const { browser, server } = page;
	const { session, ada, ben } = people;
	try {
		await ask(server, session, ada, "Why does the nightly import lose rows?");
		if (shows !== "password") await setUp(server, session, ada);
		await setUp(server, session, ben);
		if (shows !== "password") {
			await start(server, session, ada);
			await letIn(server, session, ada);
			await say(server, session, ben, "Do we tell the customer today?");
			await say(server, session, ada, "Let's wait until we know how many rows are affected.");
			await say(server, session, ben, "Fine. It only started after the header check was added on Monday.");
		}
		await page.open(`/at/w/${session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-people-chat-toggle]")`);
		await pause(2500);
		let chat = "[data-people-chat]";
		if (shows === "request") {
			await ask(server, session, ada, "Ask us for what we found out about the header check.");
			await browser.click("[data-people-chat-ask=card] button:last-child");
			chat = "[data-people-chat-ask=sheet]";
		} else await browser.click("[data-people-chat-toggle]");
		if (shows === "password") {
			await browser.wait(`document.querySelector("${chat} [data-people-chat-gate=new]")`);
			await pause(1000);
			await publicScreenshot(page, (png) => writeFileSync(`${SHOTS}${file}.png`, png));
			continue;
		}
		await browser.type(`${chat} [data-people-chat-gate] input`, PASSWORD);
		await browser.enter();
		await browser.wait(`document.querySelectorAll("${chat} li[data-people-chat-message]").length === 3`);
		if (shows === "request") await browser.click(`${chat} li:last-child input`);
		if (shows === "picking") {
			await browser.click("[data-people-chat] li:last-child button");
			await browser.type("[data-people-chat-sharer] textarea", "Check that commit first.");
		}
		await pause(1000);
		await publicScreenshot(page, (png) => writeFileSync(`${SHOTS}${file}.png`, png));
	} finally {
		await page.close(ctx);
	}
}
process.exit(0);
