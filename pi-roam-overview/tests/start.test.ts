// The card on a start screen: there before the first message, over the folder the session will work in.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as ctx, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./world.ts";

const run = promisify(execFile);
let w: World;
let project: WorkspaceId;
let pi: WorkspaceId;
const CARD = `document.querySelector("[data-overview-float]")`;
const shows = (text: string) => w.page.browser.wait(`${CARD}?.innerText.includes(${JSON.stringify(text)})`);
const shot = (name: string) => w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", `${name}.png`));

before(async () => {
	w = await world({ viewport: { width: 1920, height: 1000, phone: false } });
	const store = await thingsStore(w.page.server.host, ctx);
	pi = store.pi;
	project = await store.makeWorkspace(
		{ kind: Project.name, workspace: store.pi, name: "webshop", input: { folder: w.folder }, by: { kind: "manual" } },
		ctx,
	);
});
after(() => w.page.close(ctx));

const press = async (name: string, within = "[data-overview-float], [data-overview-menu]") => {
	const found = `[...document.querySelectorAll(${JSON.stringify(within)})].flatMap((root) => [...root.querySelectorAll("button")]).find((each) => !each.disabled && [each.innerText.trim(), each.getAttribute("aria-label")?.split(":")[0]].includes(${JSON.stringify(name)}))`;
	await w.page.browser.wait(`!!(${found})`);
	await w.page.browser.evaluate(`(${found}).click()`);
};
const git = async (...args: string[]) => (await run("git", args, { cwd: w.folder })).stdout.trim();

it("shows on a project's page before any message, and hides from its button", async () => {
	await w.page.open(`/at/w/${project}?from=pi.coding.app`);
	for (const text of ["Local checkout", "perf/library-speedups", "#11", "vs origin/main", "Claude"]) await shows(text);
	await shot("start-project");
	assert.ok(
		await w.page.browser.evaluate(
			`${CARD}.getBoundingClientRect().left >= document.querySelector("[data-coding-start-composer]").getBoundingClientRect().right`,
		),
		"beside the message box",
	);
	await w.page.browser.click("[data-overview-toggle]");
	await w.page.browser.wait(`!${CARD}`);
	await w.page.browser.click("[data-overview-toggle]");
	await shows("Local checkout");
});

it("writes the fix task into the message box", async () => {
	await press("Fix");
	await shows("Added to the message box");
	await w.page.browser.wait(`document.body.innerText.includes("Fix the failing checks on pull request #11")`);
});

it("runs a project script in the background, with its log", async () => {
	await press("Project scripts");
	await press("test");
	await shows("exit 0");
	await press("Log");
	await shows("tests passed");
});

it("commits with a typed message; no model writes one yet", async () => {
	await press("Git actions");
	await press("Commit only", "[data-overview-menu]");
	await shows("Write the message yourself");
	assert.equal(await w.page.browser.evaluate(`${CARD}.querySelector("form select") === null`), true);
	assert.equal(await w.page.browser.evaluate(`${CARD}.querySelector("form [type=submit]").disabled`), true);
	await w.page.browser.type("[data-overview-float] textarea", "chore: cart as a map");
	await press("Commit only", "[data-overview-float] form");
	await shows("Push 1");
	assert.equal(await git("log", "-1", "--format=%s"), "chore: cart as a map");
});

it("keeps a folder picked while a new worktree is still being made", async () => {
	const places = `document.querySelector("[data-coding-start-places]").innerText`;
	const hook = join(w.folder, ".git", "hooks", "post-checkout");
	await writeFile(hook, "#!/bin/sh\nsleep 2\n", { mode: 0o755 });
	try {
		await press("Worktree");
		await press("New worktree…");
		await w.page.browser.type("[data-overview-float] form input", "slow/one");
		await press("Create worktree");
		await press("Worktree");
		await press("perf-combined\nperf-combined", "[data-overview-menu]");
		await w.page.browser.wait(`${places}.includes("perf-combined")`);
		while (!(await git("worktree", "list")).includes("slow-one")) await new Promise((done) => setTimeout(done, 100));
		await new Promise((done) => setTimeout(done, 3000));
		assert.match(await w.page.browser.evaluate<string>(places), /perf-combined/);
	} finally {
		await rm(hook);
	}
	await w.page.open(`/at/w/${project}?from=pi.coding.app`);
	await shows("Local checkout");
});

it("has the session start in a worktree made on the card", async () => {
	await press("Worktree");
	await press("New worktree…");
	await w.page.browser.type("[data-overview-float] form input", "try/idea");
	await press("Create worktree");
	await shows("try-idea");
	await w.page.browser.wait(
		`document.querySelector("[data-coding-start-places]").innerText.includes("shop-worktrees/try-idea")`,
	);
	await shot("start-worktree");
	await w.page.browser.type("[data-coding-start-composer] [contenteditable]", " please");
	await w.page.browser.enter();
	await w.page.browser.wait(`document.querySelector("[data-transcript]") !== null`);
	await shows("try-idea");
});

it("says that a session without a project gets a new folder", async () => {
	await w.page.open(`/at/w/${pi}?from=pi.coding.app`);
	await shows("The session gets a new, empty folder");
	await shot("start-scratch");
});

it("stays closed where it would lie over the message box, until its button is pressed", async () => {
	await w.page.browser.call("Emulation.setDeviceMetricsOverride", {
		width: 1200,
		height: 900,
		deviceScaleFactor: 1,
		mobile: false,
	});
	await w.page.open(`/at/w/${project}?from=pi.coding.app`);
	await w.page.browser.wait(`document.querySelector("[data-overview-toggle]") !== null`);
	await w.page.browser.wait(`!${CARD}`);
	await w.page.browser.click("[data-overview-toggle]");
	await w.page.browser.wait(`${CARD}?.dataset.overviewFloat === "popover"`);
	await shows("Local checkout");
	await shot("start-narrow");
	await w.page.browser.escape();
	await w.page.browser.wait(`!${CARD}`);
});
