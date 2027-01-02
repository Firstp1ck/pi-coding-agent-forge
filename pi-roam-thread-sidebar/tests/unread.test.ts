// Unread on a real server with real session workers: an answer nobody looked at is unread for whoever asked for it, the
// first one too. The last case needs `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`, the others have no page open.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, uuidv7 } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import { card, link, names, noErrors, rail } from "./page.ts";
import { type Kit, kit } from "./sessions.ts";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe("unread", () => {
	let k: Kit;
	before(async () => {
		k = await kit();
	});
	after(async () => k?.close());

	/** Pi's own rule (`markOf`) for a session at rest. */
	const unread = async (session: SessionId, who?: PagePerson) => {
		const { answeredAt, read } = await k.reading(session, who);
		return answeredAt !== undefined && read !== undefined && read < answeredAt;
	};
	const isUnread = (session: SessionId, who?: PagePerson) => k.eventually("unread", () => unread(session, who), 5_000);
	const answered = async (session: SessionId, before = 0) => {
		await k.eventually("answered", async () => ((await k.reading(session)).answeredAt ?? 0) > before);
		return (await k.reading(session)).answeredAt!;
	};

	it("is a new session's first answer when its asker had left before it came", async () => {
		const session = await k.session(["Done."]);
		await k.submit(session);
		await answered(session);
		await isUnread(session);
	});

	it("goes once the answer was seen, and comes back with the next one only", async () => {
		const session = await k.session(["One.", "Two."]);
		await k.submit(session);
		const first = await answered(session);
		await k.read(session, first);
		assert.equal(await unread(session), false);
		await k.submit(session);
		await answered(session, first);
		await isUnread(session);
		assert.equal((await k.reading(session)).read, first, "a message never takes back what was read");
	});

	it("is for who wrote to the session, not for the others who see it", async () => {
		const ada = await person(k.t, { name: "Ada", in: [k.home], role: "viewer" }, context);
		const session = await k.session(["Done."]);
		await k.submit(session);
		await isUnread(session);
		await pause(300);
		assert.equal((await k.reading(session, ada)).read, undefined);
	});

	it("is also a session's that their agent started, and the one that one started", async () => {
		const ada = await person(k.t, { name: "Ada", in: [k.home], role: "viewer" }, context);
		const [asked, child, grandchild] = [await k.session(["Done."]), await k.session(["Done."]), await k.session(["Done."])];
		await k.submit(asked);
		await isUnread(asked);
		await k.byAgent(child, asked);
		await isUnread(child);
		await k.byAgent(grandchild, child);
		await isUnread(grandchild);
		assert.equal((await k.reading(grandchild, ada)).read, undefined);
	});

	it("isn't what a plugin asked for", async () => {
		const session = await k.session(["Done."]);
		await k.control(session);
		await answered(session);
		await pause(300);
		assert.equal((await k.reading(session)).read, undefined);
	});
});

describe("unread in the list", { skip: BROWSER_SKIP }, () => {
	it("is said of a session never opened, as its first answer takes it to the top, until it is opened", async () => {
		const w = await rail({ viewport: DESKTOP, pinned: false, language: "de", script: ["Done."] });
		const { browser } = w;
		const name = "Refactor product grid";
		const status = `${card(w, name)} [data-thread-status]`;
		assert.notEqual((await names(browser))[0], name);
		await w.page.server.host.root(async (own) => {
			const control = await own.get(SessionControl, { session: sessionOf(w.at.get(name)!) });
			await control.send({ text: "Go.", author: { kind: "person", person: w.page.as.person, name: "Test" }, requestId: uuidv7() }, own);
		}, context);
		await browser.wait(`document.querySelector('${status}')?.dataset.threadStatus === "unread"`);
		assert.equal(await browser.text(status), "Ungelesen");
		assert.equal((await names(browser))[0], name);
		await browser.click(link(w, name));
		await browser.wait(`document.querySelector('${status}')?.dataset.threadStatus === "idle"`);
		noErrors(w);
	});
});
