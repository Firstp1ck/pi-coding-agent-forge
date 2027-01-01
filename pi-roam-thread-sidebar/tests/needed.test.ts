// A session that waits for an answer, in a real Pi and Chromium with the Questionnaire plugin: on top of the list with a
// status of its own. Needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type Ctx, type PiRoamPrincipal, Request, RequestInbox, sessionOf, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, type Browser, callAnswer, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { card, hover, link, names, noErrors, rail, still } from "./page.ts";
import { QUESTIONS } from "./sessions.ts";
import type { World } from "./world.ts";

type Rail = World & { readonly browser: Browser };

const name = "Refactor product grid";
const PINNED = "Release checklist";
const NEEDED = "[data-thread-needed]";
const WORKING = '[data-thread-shelf="working"]';
const SNOOZED = '[data-thread-shelf="snoozed"]';
const script = [callAnswer("questionnaire", QUESTIONS), "Done."];

const ask = (w: Rail) =>
	w.page.server.host.root(async (own) => {
		const author = { kind: "plugin", plugin: "firstpick.thread-sidebar", name: "Nightly" } as unknown as InputAuthor;
		await (await own.get(SessionControl, { session: sessionOf(w.at.get(name)!) })).send({ text: "Go.", author, requestId: uuidv7() }, own);
	}, ctx);

const dismiss = async (w: Rail) => {
	const client = await w.page.server.client(w.page.as, ctx);
	await client.root(async (own: Ctx<PiRoamPrincipal>) => {
		const { rows } = await (await own.get(RequestInbox, {})).actionablePage({ limit: 10 }, own);
		await (await own.get(Request, { request: rows[0]!.request })).decline!({}, own);
	}, ctx);
};

const asked = (w: Rail) => w.browser.wait(`document.querySelector('${NEEDED} ${card(w, name)}')`);

describe("Needed", { skip: BROWSER_SKIP }, () => {
	it("is on top of everything while a question is open, once, and says so", async () => {
		const w = await rail({ viewport: DESKTOP, questionnaire: true, script });
		const { browser } = w;
		await browser.click(`${WORKING} > button`);
		await browser.wait(`document.querySelector('${WORKING}[data-open]')`);
		assert.equal((await names(browser))[0], PINNED);
		await ask(w);
		await asked(w);
		// Its worker says that it works: it still isn't on that shelf, nor in its number.
		await new Promise((done) => setTimeout(done, 1_000));
		const all = await names(browser);
		assert.deepEqual(all.slice(0, 2), [name, PINNED]);
		assert.equal(all.filter((each) => each === name).length, 1);
		assert.equal(await browser.text(`${WORKING} > button span:nth-child(2)`), "1");
		assert.equal(await browser.text(`${card(w, name)} [data-thread-status="needed"]`), "Needed");
		await hover(browser, card(w, name));
		await browser.wait(`document.querySelector('[data-thread-hover-card] [data-thread-fact="status"]')?.innerText.includes("Waiting for your answer")`);
		await dismiss(w);
		await browser.wait(`!document.querySelector('${NEEDED}')`);
		await browser.wait(`document.querySelector('${card(w, name)}')`);
		noErrors(w);
	});

	it("stays away for one put off after it asked", async () => {
		const w = await rail({ viewport: DESKTOP, questionnaire: true, script });
		const { browser } = w;
		await ask(w);
		await asked(w);
		await hover(browser, card(w, name));
		await browser.wait(`document.querySelector('${card(w, name)} [data-thread-snooze]')?.checkVisibility()`);
		await browser.click(`${card(w, name)} [data-thread-snooze]`);
		const forever = '[data-thread-snooze-menu] [data-thread-snooze-choice="forever"]';
		await browser.wait(`document.querySelector('${forever}')`);
		await still(browser, forever);
		await browser.click(forever);
		await browser.wait(`!document.querySelector('${NEEDED}') && document.querySelector('${SNOOZED}')`);
		noErrors(w);
	});

	it("is said in German, also for the session that is open", async () => {
		const w = await rail({ viewport: DESKTOP, questionnaire: true, script, language: "de" });
		const { browser } = w;
		await browser.click(link(w, name));
		await browser.wait(`document.querySelector('${card(w, name)}[data-selected]')`);
		await ask(w);
		await asked(w);
		await browser.wait(`document.querySelector('[data-questionnaire="docked"]')`);
		assert.equal(await browser.text(`${NEEDED} ${card(w, name)}[data-selected] [data-thread-status]`), "Antwort nötig");
		noErrors(w);
	});
});
