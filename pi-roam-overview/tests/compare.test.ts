// The branch the Changes pane compares with: picked in its head, kept for the branch, and followed by the card.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { world } from "./world.ts";

const run = promisify(execFile);
const ROW = `document.querySelector('[data-overview-float] [data-overview-block="git"] > button:last-child')`;
const HEAD = `document.querySelector("[data-vcs-branch]")`;
const TRIGGER = `${HEAD}?.querySelector("button")`;
const MENU = `document.querySelector("[data-overview-menu]")`;
const KEY = "branch.perf/library-speedups.pi-roam-base";

it("compares a branch with the one picked in the Changes pane", { skip: BROWSER_SKIP }, async (t) => {
	// Wide enough for the card to stay open beside the pane.
	const w = await world({ viewport: { width: 2400, height: 1000, phone: false } });
	t.after(() => w.page.close(ctx));
	const { browser } = w.page;
	const git = async (...args: string[]) => (await run("git", args, { cwd: w.folder })).stdout.trim();
	const kept = () => git("config", "--get", KEY).catch(() => "");
	const shot = async (name: string) => {
		if (process.env.SHOTS !== undefined) await browser.screenshot(join(process.env.SHOTS, `${name}.png`));
	};
	const items = () =>
		browser.evaluate<string[]>(
			`[...${MENU}.querySelectorAll("button")].map((each) => each.innerText.replace(/\\s+/g, " ").trim())`,
		);
	const open = async () => {
		await browser.evaluate(`${TRIGGER}.click()`);
		await browser.wait(`${MENU}?.querySelector("button")`);
	};
	const pick = (name: string) =>
		browser.evaluate(
			`[...${MENU}.querySelectorAll("button")].find((each) => each.children[1].textContent === ${JSON.stringify(name)}).click()`,
		);
	const compared = async (name: string) => {
		await browser.wait(`${TRIGGER}?.innerText.trim() === ${JSON.stringify(`→ ${name}`)}`);
		await browser.wait(`${ROW}?.textContent.includes(${JSON.stringify(`vs ${name}+`)})`);
	};
	const commits = () =>
		browser.evaluate<string[]>(
			`[...document.querySelectorAll("[data-vcs-revision]")].map((each) => each.children[1].textContent)`,
		);

	// A release branch beside this one, and history shared with nothing.
	const tree = await git("rev-parse", "main^{tree}");
	await git("branch", "release", await git("commit-tree", tree, "-p", "main", "-m", "Release"));
	await git("branch", "unrelated", await git("commit-tree", tree, "-m", "Elsewhere"));
	await git("update-ref", "refs/remotes/origin/old", await git("rev-parse", "main"));
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await browser.wait(`${ROW}?.textContent.includes("vs origin/main+")`);
	await browser.evaluate(`${ROW}.click()`);

	await t.test("names the automatic base and lists the others", async () => {
		await compared("origin/main");
		assert.equal(
			await browser.evaluate(`[...${HEAD}.children].filter((each) => each.getClientRects().length > 0).length`),
			2,
			"the base is named once",
		);
		await open();
		const listed = await items();
		assert.equal(listed[0], "✓ Automatic origin/main");
		assert.deepEqual(listed.slice(1).sort(), [
			"main",
			"origin/main remote",
			"origin/old remote",
			"origin/perf/library-speedups remote",
			"perf-combined",
			"release",
			"unrelated",
		]);
		await shot("compare-menu");
	});

	await t.test("refuses a branch with no common history and keeps the base", async () => {
		await pick("unrelated");
		await browser.wait(`${MENU}?.innerText.includes("no history in common with unrelated")`);
		assert.equal(await kept(), "");
	});

	await t.test("narrows the list by what is typed", async () => {
		await browser.evaluate(`${MENU}.querySelector("input").focus()`);
		await browser.call("Input.insertText", { text: "LIBRARY" });
		await browser.wait(`${MENU}.querySelectorAll("button").length === 1`);
		assert.deepEqual(await items(), ["origin/perf/library-speedups remote"]);
	});

	await t.test("compares with the picked one, in the pane and on the card", async () => {
		await pick("origin/perf/library-speedups");
		await compared("origin/perf/library-speedups");
		await browser.wait(`${MENU} === null`);
		assert.equal(await kept(), "refs/remotes/origin/perf/library-speedups");
		// Nothing is committed since, so there is no Branch to switch to.
		assert.equal(await browser.evaluate(`document.querySelector("[data-vcs-scope]")`), null);
		await browser.wait(`${ROW}.textContent.includes("+3-1")`);
	});

	await t.test("shows the branch's changes after a pick that has commits", async () => {
		await open();
		await pick("release");
		await compared("release");
		await browser.wait(
			`document.querySelector('[data-vcs-scope="branch"]')?.getAttribute("aria-pressed") === "true"`,
		);
		await browser.wait(`document.querySelector("[data-vcs-revision]") !== null`);
		assert.deepEqual(await commits(), ["perf: speed up"]);
		await shot("compare-picked");
	});

	await t.test("keeps the pick over a reload, and it is the checked-out branch's alone", async () => {
		await browser.reload();
		await compared("release");
		await git("stash", "-qu");
		await git("switch", "-q", "main");
		await browser.evaluate(`document.querySelector("[data-vcs-refresh]").click()`);
		await browser.wait(`${TRIGGER}?.innerText.trim() === "→ origin/main"`);
		await git("switch", "-q", "perf/library-speedups");
		await git("stash", "pop", "-q");
		await browser.evaluate(`document.querySelector("[data-vcs-refresh]").click()`);
		await browser.wait(`${TRIGGER}?.innerText.trim() === "→ release"`);
	});

	await t.test("goes back to the automatic one, by choice or when the picked branch is gone", async () => {
		await open();
		await pick("Automatic");
		await compared("origin/main");
		assert.equal(await kept(), "");
		await open();
		await pick("release");
		await compared("release");
		await git("branch", "-qD", "release");
		await browser.evaluate(`document.querySelector("[data-vcs-refresh]").click()`);
		await browser.wait(`${TRIGGER}?.innerText.trim() === "→ origin/main"`);
	});

	await t.test("says why there is nothing to pick on a detached head", async () => {
		await git("switch", "-q", "--detach");
		await browser.evaluate(`document.querySelector("[data-vcs-refresh]").click()`);
		await browser.wait(`${HEAD}?.textContent.startsWith("Detached")`);
		await browser.evaluate(`${TRIGGER}.click()`);
		await browser.wait(`${MENU}?.innerText.includes("No branch is checked out")`);
	});
});

it("has the picker on a phone, within the screen", { skip: BROWSER_SKIP }, async (t) => {
	const w = await world({ viewport: PHONE });
	t.after(() => w.page.close(ctx));
	const { browser } = w.page;
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await browser.click("[data-overview-toggle]");
	await browser.wait(`${ROW}?.textContent.includes("vs origin/main+")`);
	await browser.evaluate(`${ROW}.click()`);
	await browser.wait(`${TRIGGER}?.innerText.trim() === "→ origin/main"`);
	await browser.evaluate(`${TRIGGER}.click()`);
	await browser.wait(`${MENU}?.querySelector("button")`);
	const { x, width } = await browser.box("[data-overview-menu]");
	assert.ok(x >= 0 && x + width <= PHONE.width, `${x} + ${width}`);
	if (process.env.SHOTS !== undefined) await browser.screenshot(join(process.env.SHOTS, "compare-phone.png"));
});
