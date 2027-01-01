// Sessions that wait for an answer, on a real server with real session workers and the Questionnaire plugin: who has them
// on the shelf, and when they leave it. No page.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { callAnswer, type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import { type Kit, kit, QUESTIONNAIRE, QUESTIONS } from "./sessions.ts";

describe("needing an answer", () => {
	let k: Kit;
	before(async () => {
		k = await kit([QUESTIONNAIRE]);
	});
	after(async () => k?.close());

	const has = async (session: SessionId, who?: PagePerson) => (await k.needed(who)).some((each) => each.session === session);
	async function asking(): Promise<SessionId> {
		const session = await k.session([callAnswer("questionnaire", QUESTIONS), "Done."]);
		await k.control(session);
		await k.eventually("it asks", () => has(session));
		return session;
	}

	it("has a session while its question is open, though Pi says it works, and the newest question first", async () => {
		const first = await asking();
		await k.eventually("working", async () => (await k.needed()).find(({ session }) => session === first)?.attention === "working");
		const second = await asking();
		assert.deepEqual((await k.needed()).map(({ session }) => session), [second, first]);
		await k.decline(first);
		await k.eventually("answered", async () => !(await has(first)));
		assert.ok(await has(second));
		await k.decline(second);
	});

	it("is for who can answer: not for a Viewer, nor without a role", async () => {
		const ada = await person(k.t, { name: "Ada", in: [k.home], role: "viewer" }, context);
		const bo = await person(k.t, { name: "Bo", in: [k.home], role: "participant" }, context);
		const eve = await person(k.t, { name: "Eve", in: [], role: "viewer" }, context);
		const session = await asking();
		await k.eventually("Bo may answer", () => has(session, bo));
		assert.deepEqual(await k.needed(ada), []);
		await assert.rejects(k.needed(eve));
		await k.decline(session, bo);
		await k.eventually("answered by Bo", async () => !(await has(session)));
	});

	it("lasts over a restart", async () => {
		const session = await asking();
		await k.restart();
		await k.eventually("still asked", () => has(session));
		await k.decline(session);
	});
});
