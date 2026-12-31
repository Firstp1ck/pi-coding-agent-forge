// The README's pictures, from a real Pi with a scripted model: `npm run screenshots`.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { type Browser, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CARD, publicScreenshot } from "../../dev/pi-roam/screenshot.mts";
import { mouse, pause, press, type Point, PROMPT } from "./hands.ts";
import { type World, world } from "./world.ts";
import { worktree } from "./worktree.ts";

const OUT = new URL("../docs/screenshots/", import.meta.url);
mkdirSync(OUT, { recursive: true });

// `browser.wait` waits without an end: a picture that never comes must not keep the run going.
setTimeout(() => {
	console.error("screenshots: not done after 5 minutes");
	process.exit(1);
}, 5 * 60_000).unref();

const shot = (w: World, name: string, clip?: Parameters<typeof publicScreenshot>[2]) =>
	publicScreenshot(w.page, (png) => writeFileSync(new URL(name, OUT), png), clip);

/** Rests the pointer on `selector`. */
async function rest(browser: Browser, selector: string): Promise<Point> {
	const { x, y, width, height } = await browser.box(selector);
	const at = { x: x + width / 2, y: y + height / 2 };
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...at });
	await pause(900);
	return at;
}

/** An answer with a command in it. */
const ANSWER =
	"The importer drops rows with more than 200 characters in the name, without a warning. I raised the limit.\n\n" +
	"To check it:\n\n```sh\nnpm test --silent\ngit status --short\n```";

for (const colorScheme of ["dark", "light"] as const) {
	const folder = worktree();
	const w = await world({ viewport: CARD, colorScheme, turns: 1, folder, script: [ANSWER] });
	for (const name of ["import.ts", "import.test.ts", "limits.ts"]) writeFileSync(join(folder, name), "changed since\n");
	const { browser } = w;
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("[data-message-actions-fork]") && document.querySelector("[data-message-actions-edit]")`);
		await pause(800);
		const near = ({ x, y }: Point) => ({ x: Math.max(0, x - 210), y: y - 90, width: 420, height: 130 });
		await shot(w, `fork-${colorScheme}.png`, near(await rest(browser, "[data-message-actions-fork]")));
		const pencil = await rest(browser, "[data-message-actions-edit]");
		await shot(w, `edit-${colorScheme}.png`, { ...near(pencil), x: pencil.x - 330 });
		// All three at once: the keyboard's focus on the pencil, the pointer on Run, and Fork, which always shows.
		await browser.evaluate(`document.querySelector("[data-message-actions-edit]").focus({ focusVisible: true })`);
		await rest(browser, "[data-message-actions-run]");
		await shot(w, `buttons-${colorScheme}.png`);
		await browser.evaluate("document.activeElement.blur()");
		await rest(browser, "[data-message-actions-edit]");
		await mouse(browser, "Pressed", pencil);
		await mouse(browser, "Released", pencil);
		await browser.wait(`document.querySelector("[data-message-actions-files]:not([data-message-actions-files=checking])")`);
		await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5 });
		await pause(500);
		await shot(w, `dialog-${colorScheme}.png`);
	} finally {
		await w.page.close(ctx);
	}
}

for (const colorScheme of ["dark", "light"] as const) {
	const folder = worktree();
	writeFileSync(join(folder, "package.json"), JSON.stringify({ scripts: { test: "echo 12 tests passed" } }));
	const w = await world({ viewport: { width: 1100, height: 760, phone: false }, colorScheme, turns: 1, folder, script: [ANSWER] });
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await w.browser.wait(`document.querySelector("[data-message-actions-run]")`);
		await pause(800);
		const at = await rest(w.browser, "[data-message-actions-run]");
		await mouse(w.browser, "Pressed", at);
		await mouse(w.browser, "Released", at);
		await w.browser.wait(`document.querySelector("[data-terminals-pane]")`);
		await pause(3000);
		await rest(w.browser, "[data-message-actions-run]");
		await shot(w, `run-${colorScheme}.png`);
	} finally {
		await w.page.close(ctx);
	}
}

for (const colorScheme of ["dark", "light"] as const) {
	const folder = worktree();
	// Not named as the skill: `@review` would find the folder too, and Enter might take that.
	const skill = join(folder, ".pi/skills/diff-check");
	mkdirSync(skill, { recursive: true });
	writeFileSync(
		join(skill, "SKILL.md"),
		"---\nname: review\ndescription: Review selected code or files for correctness, security, performance, and maintainability.\n---\n\n" +
			"Review the files or the diff the user names. Do not edit anything.\n\nStart with the verdict in one sentence. Then the findings, worst first.\n",
	);
	const w = await world({ viewport: { width: 1100, height: 640, phone: false }, colorScheme, turns: 1, folder, script: [ANSWER] });
	const { browser } = w;
	try {
		await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
		await browser.wait(`document.querySelector("${PROMPT}")`);
		await pause(800);
		await browser.evaluate(`document.querySelector("${PROMPT}").focus()`);
		await browser.call("Input.insertText", { text: "Check limits.ts with @review" });
		await browser.wait(`document.querySelector("[role=listbox]")?.innerText.includes("Review selected")`);
		await press(browser, "Enter");
		const chip = `${PROMPT} [data-mention-type="pi.prompt.skill"]`;
		await browser.wait(`document.querySelector(${JSON.stringify(chip)})`);
		const at = await rest(browser, chip);
		await mouse(browser, "Pressed", at);
		await mouse(browser, "Released", at);
		await browser.wait(`document.querySelector("[data-message-actions-skill-open]:not(:disabled)")`);
		await pause(900);
		await shot(w, `skill-${colorScheme}.png`);
	} finally {
		await w.page.close(ctx);
	}
}

const w = await world({ viewport: PHONE, colorScheme: "dark", turns: 1 });
try {
	await w.page.open(`/at/w/${w.session}?from=pi.coding.app`);
	await w.browser.wait(`document.querySelector("[data-message-actions-edit]")`);
	await pause(800);
	await shot(w, "phone-dark.png");
	await w.browser.evaluate(`document.querySelector("[data-message-actions-edit]").click()`);
	await pause(900);
	await shot(w, "phone-dialog-dark.png");
} finally {
	await w.page.close(ctx);
}
