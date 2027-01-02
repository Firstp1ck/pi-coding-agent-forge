// The card in a real browser over a real repository: what it shows and what its rows do.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access, readFile, rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./world.ts";

const run = promisify(execFile);
let w: World;
const CARD = `document.querySelector("[data-overview-float]")`;

const shows = (text: string) => w.page.browser.wait(`${CARD}?.innerText.includes(${JSON.stringify(text)})`);
const git = async (...args: string[]) => (await run("git", args, { cwd: w.folder })).stdout.trim();
/** Presses the card's or a menu's button whose text or name is `name`. */
const press = async (name: string, within = "[data-overview-float], [data-overview-menu]") => {
	const found = `[...document.querySelectorAll(${JSON.stringify(within)})].flatMap((root) => [...root.querySelectorAll("button, a")]).find((each) => each.innerText.trim().split("\\n").at(-1) === ${JSON.stringify(name)} || each.getAttribute("aria-label")?.startsWith(${JSON.stringify(`${name}:`)}) || each.getAttribute("aria-label") === ${JSON.stringify(name)})`;
	await w.page.browser.wait(`!!(${found}) && !(${found}).disabled`);
	await w.page.browser.evaluate(`(${found}).setAttribute("data-test-press", "")`);
	await w.page.browser.click("[data-test-press]");
	await w.page.browser.evaluate(`document.querySelector("[data-test-press]")?.removeAttribute("data-test-press")`);
};
const shot = (name: string) => w.page.browser.screenshot(join(process.env.SHOTS ?? "/tmp", `${name}.png`));

before(async () => {
	w = await world({ viewport: DESKTOP });
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await shows("perf/library-speedups");
});
after(() => w.page.close(ctx));

it("shows the machine, the checkout, the pull request with its failed check and the changes against main", async () => {
	for (const text of [hostname(), "Local checkout", "#11", "1 failed", "Commit and Push", "vs origin/main"])
		await shows(text);
});

it("moves a block by keyboard step by step, in and out of its group, its grip keeping the focus", async () => {
	const grip = `${CARD}.querySelector('[data-overview-block="environment"] > button')`;
	const at = `[...${CARD}.querySelectorAll("[data-overview-block]")].findIndex((each) => each.dataset.overviewBlock === "environment")`;
	const ALT = 1;
	const step = async (key: string, to: number) => {
		const event = { key, code: key, windowsVirtualKeyCode: key === "ArrowUp" ? 38 : 40, modifiers: ALT };
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...event });
		await w.page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...event });
		await w.page.browser.wait(`${at} === ${to}`);
		assert.equal(await w.page.browser.evaluate(`document.activeElement === ${grip}`), true, `${key} to ${to}`);
	};
	await w.page.browser.evaluate(`${grip}.focus()`);
	for (const to of [1, 2, 3, 4]) await step("ArrowDown", to);
	for (const to of [3, 2, 1, 0]) await step("ArrowUp", to);
});

it("writes the fix task into the message box", async () => {
	await press("Fix");
	await shows("Added to the message box");
	await w.page.browser.wait(`document.body.innerText.includes("Fix the failing checks on pull request #11")`);
});

it("runs a package script and shows its log, then keeps it as the project's script", async () => {
	await press("Project scripts");
	await press("test");
	await shows("exit 0");
	await press("Log");
	await shows("tests passed");
	await press("Project scripts");
	await press("Save test");
	await shows("Run test");
});

it("names each button by what it shows", async () => {
	const unlike = await w.page.browser.evaluate<string[]>(
		`[...${CARD}.querySelectorAll("button[aria-label]")].filter((each) => each.querySelector("svg") !== null && each.innerText.trim() !== "" && !each.getAttribute("aria-label").includes(each.innerText.trim())).map((each) => each.getAttribute("aria-label"))`,
	);
	assert.deepEqual(unlike, []);
	assert.equal(
		await w.page.browser.evaluate(
			`[...${CARD}.querySelectorAll("button")].find((each) => each.innerText.trim() === "Run test").title`,
		),
		"npm run test",
	);
});

it("lists a server listening below the folder and stops it", async () => {
	await writeFile(join(w.folder, "package.json"), JSON.stringify({ scripts: { serve: "node server.cjs" } }));
	await writeFile(join(w.folder, "server.cjs"), 'require("node:http").createServer(() => {}).listen(0);\n');
	await press("Project scripts");
	await press("serve");
	await shows("Servers");
	await shot("servers");
	const stop = `[...document.querySelectorAll('[data-overview-float] button')].find((each) => each.getAttribute("aria-label")?.startsWith("Stop the server"))`;
	await w.page.browser.evaluate(`(${stop}).click()`);
	await w.page.browser.wait(`!${CARD}.innerText.includes("Servers")`);
});

it("can still commit only with a typed message, then push separately", async () => {
	await press("Git actions");
	await press("Commit only", "[data-overview-menu]");
	await w.page.browser.type("[data-overview-float] textarea", "chore: cart as a map");
	await press("Commit only", "[data-overview-float] form");
	await shows("Push 1");
	assert.equal(await git("log", "-1", "--format=%s"), "chore: cart as a map");
	assert.equal(await git("status", "--porcelain"), "");
	await press("Push 1");
	await w.page.browser.wait(`!${CARD}.innerText.includes("Push 1")`);
	assert.equal(await git("rev-list", "--count", "@{upstream}..HEAD"), "0");
});

it("pulls into a branch with commits of its own, then pushes the merge; says which files conflict", async () => {
	const other = join(w.folder, "../colleague");
	const theirs = async (...args: string[]) =>
		run("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.invalid", ...args], { cwd: other });
	const both = async (file: string, mine: string, colleagues: string) => {
		for (const [folder, text] of [
			[other, colleagues],
			[w.folder, mine],
		] as const)
			await writeFile(join(folder, file), text);
		await theirs("add", file);
		await theirs("commit", "-m", `${file}: theirs`);
		await theirs("push");
		await git("add", file);
		await git("commit", "-m", `${file}: mine`);
		await git("fetch");
	};
	await run("git", ["clone", "-q", "-b", "perf/library-speedups", join(w.folder, "../shop.git"), other]);
	await both("same.txt", "the same\n", "the same\n");
	await writeFile(join(other, "theirs.txt"), "theirs\n");
	await theirs("add", "theirs.txt");
	await theirs("commit", "-m", "Their file");
	await theirs("push");
	await git("fetch");
	await press("Pull 2");
	await press("Push 2");
	await w.page.browser.wait(`!${CARD}.innerText.includes("Push 2")`);
	assert.equal(await git("rev-list", "--left-right", "--count", "HEAD...@{upstream}"), "0\t0");
	await access(join(w.folder, "theirs.txt"));

	await theirs("pull", "--ff-only");
	await both("same.txt", "mine\n", "theirs\n");
	const head = await git("rev-parse", "HEAD");
	await press("Pull 1");
	await shows("Nothing was pulled. Your commits and the remote's change the same lines in same.txt.");
	await shot("pull-conflict");
	assert.equal(await git("rev-parse", "HEAD"), head);
	assert.equal(await git("status", "--porcelain", "--untracked-files=no"), "");
	// The next tests start from what the remote has.
	await git("reset", "--hard", "@{upstream}");
	await rm(other, { recursive: true, force: true });
});

it("leads from a push the moved remote refused to a pull, also when it can't be fetched at first", async () => {
	const origin = join(w.folder, "../shop.git");
	const other = join(w.folder, "../colleague");
	const theirs = async (...args: string[]) =>
		run("git", ["-c", "user.name=Ada", "-c", "user.email=ada@example.invalid", ...args], { cwd: other });
	await run("git", ["clone", "-q", "-b", "perf/library-speedups", origin, other]);
	await writeFile(join(other, "moved-on.txt"), "theirs\n");
	await theirs("add", "-A");
	await theirs("commit", "-m", "Moved on");
	await theirs("push");
	await git("config", "remote.origin.pushurl", origin);
	await git("config", "remote.origin.url", join(w.folder, "../nowhere.git"));
	await writeFile(join(w.folder, "mine.txt"), "mine\n");
	await w.page.browser.reload();
	await press("Commit and Push");
	await w.page.browser.type("[data-overview-float] form textarea", "Mine");
	await press("Commit and Push", "[data-overview-float] form");
	await shows(
		"Commit saved locally, but the push was refused: the remote has commits you don't have, and fetching them failed.",
	);
	const head = await git("rev-parse", "HEAD");
	assert.equal(await git("log", "-1", "--format=%s"), "Mine");
	await git("config", "remote.origin.url", origin);
	await press("Push 1");
	await shows(
		"This branch wasn't pushed: the remote has commits you don't have. Use Pull to bring them in, then Push.",
	);
	assert.equal(await git("rev-parse", "HEAD"), head, "nothing is merged unasked");
	await shot("push-behind");
	await press("Pull 1");
	await press("Push 2");
	await w.page.browser.wait(`!${CARD}.innerText.includes("Push 2")`);
	await access(join(w.folder, "moved-on.txt"));
	assert.equal(await git("--git-dir", origin, "rev-parse", "perf/library-speedups"), await git("rev-parse", "HEAD"));
	await git("config", "--unset", "remote.origin.pushurl");
	await rm(other, { recursive: true, force: true });
});

it("creates a branch and switches back", async () => {
	await press("Find or create a branch");
	await w.page.browser.type("[data-overview-menu] input", "feature/next");
	await press("Create branch feature/next");
	await shows("feature/next");
	assert.equal(await git("branch", "--show-current"), "feature/next");
	await press("Find or create a branch");
	await press("perf/library-speedups");
	await shows("perf/library-speedups");
	assert.equal(await git("branch", "--show-current"), "perf/library-speedups");
});

it("shows the context's size once the model answered", async () => {
	await w.page.browser.type("[contenteditable], textarea:not([data-overview-float] textarea)", " hello");
	await w.page.browser.enter();
	await shows("Context");
	await shot("answered");
});

it("moves the session into a new worktree", async () => {
	await press("Worktree");
	await press("New worktree…");
	await w.page.browser.type("[data-overview-float] form input", "try/idea");
	await press("Create worktree");
	await shows("try-idea");
	assert.match(await readFile(join(`${w.folder}-worktrees`, "try-idea", ".git"), "utf8"), /worktrees/);
});

it("hides an item from the right-click menu and keeps it hidden", async () => {
	await w.page.browser.evaluate(
		`${CARD}.querySelector("section").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 1100, clientY: 80 }))`,
	);
	await shows("Show in overview");
	await shot("items");
	await press("Changes", "[data-overview-items]");
	await w.page.browser.evaluate(`document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }))`);
	await w.page.browser.wait(`!${CARD}.innerText.includes("vs origin/main")`);
	await w.page.browser.reload();
	await shows("Push");
	assert.equal(await w.page.browser.evaluate<boolean>(`${CARD}.innerText.includes("vs origin/main")`), false);
});

it("stops a running script, its children with it", async () => {
	await press("Project scripts");
	await press("Add project script");
	await w.page.browser.type('[data-overview-float] input[name="name"]', "wait");
	await w.page.browser.type('[data-overview-float] input[name="command"]', "sleep 297; true");
	await press("Save", "[data-overview-float] form");
	await press("Project scripts");
	await press("wait");
	await press("Stop wait");
	await w.page.browser.wait(`${CARD}.querySelector('[aria-label="Remove wait"]') !== null`);
	await assert.rejects(run("pgrep", ["-f", "^sleep 297$"]));
});
