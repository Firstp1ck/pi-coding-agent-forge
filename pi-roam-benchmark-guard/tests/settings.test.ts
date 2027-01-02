// The guard's settings in a real Pi and Chromium: which ID they show where. Needs
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { GuardKind } from "../src/contract.ts";

const PLUGIN = testPluginFrom(new URL("..", import.meta.url));
const COPY = 'button[aria-label="Copy session ID"]';

let folder: string;
let page: OpenedPage | undefined;
afterEach(async () => {
	await page?.close(ctx);
	page = undefined;
	await rm(folder, { recursive: true, force: true });
});

/** A project with a guard and a session under it, in an English browser. */
async function guarded() {
	folder = await mkdtemp(join(tmpdir(), "guard-settings-"));
	await mkdir(join(folder, "work"));
	const opened = await openPage(
		{ plugins: [PLUGIN], as: owner, viewport: DESKTOP, allowWarnings: "the host's own pages are not under test" },
		ctx,
	);
	page = opened;
	const { browser, server } = opened;
	const userAgent = await browser.evaluate<string>("navigator.userAgent");
	await browser.call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
	const by = { kind: "person", person: opened.as.person } as const;
	const places = await server.host.root(async (own) => {
		const things = await own.get(Things, {});
		const input = { folder: ids.folder(join(folder, "work")) };
		const home = { workspace: await things.pi({}, own), name: "Benchmarks", input, by };
		const { workspace: project } = await makeWorkspace(things, Project, home, own);
		await makeThing(things, GuardKind, { workspace: project, name: "Benchmark Guard", input: {}, by }, own);
		const inside = { workspace: project, name: "Aquarium", input: {}, by };
		return { project, session: (await makeWorkspace(things, SessionWorkspace, inside, own)).workspace };
	}, ctx);
	return { ...places, page: opened, browser, server };
}

/** Opens the guard from `place`'s settings; the page's text once it shows the place's ID. */
async function guardAt({ page, browser }: Awaited<ReturnType<typeof guarded>>, place: WorkspaceId): Promise<string> {
	const row = '[...document.querySelectorAll("main button")].find((each) => each.textContent.startsWith("Benchmark Guard"))';
	await page.open(`/at/w/${place}/settings`);
	await browser.wait(row);
	await browser.evaluate(`${row}.click()`);
	await browser.wait(`document.querySelector("main").innerText.includes(${JSON.stringify(place)})`);
	return browser.evaluate<string>('document.querySelector("main").innerText');
}

it("says whose ID it shows, and asks for it in the profile only at a session", { skip: BROWSER_SKIP }, async () => {
	const w = await guarded();
	const atProject = await guardAt(w, w.project);
	assert.match(atProject, /This ID belongs to Benchmarks\./);
	assert.doesNotMatch(atProject, /session ID|Enter this ID/i);
	const atSession = await guardAt(w, w.session);
	assert.match(atSession, /Session ID[^]*Enter this ID in the reviewer profile/);
	assert.doesNotMatch(atSession, /belongs to/);
	assert.deepEqual(w.browser.errors, []);
	assert.deepEqual(w.server.errors, []);
});
