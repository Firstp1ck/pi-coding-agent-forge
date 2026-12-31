// The Thread Sidebar plugin's own sidebar beside this plugin: it takes a theme's colors and the interface font, and has
// its own look back without them. The names both use are plain text in two packages, so only this test holds them equal.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { testPluginFrom } from "../../dev/pi-roam/test-fixture.mts";
import { contrast } from "../src/color.ts";
import type { LookPart } from "../src/look.ts";
import { Mine } from "../src/own.ts";
import { PALETTES } from "../src/palettes.ts";
import { world } from "./world.ts";

let w: Awaited<ReturnType<typeof world>>;
const evaluate = <T>(expression: string) => w.page.browser.evaluate<T>(expression);
const wait = (expression: string) => w.page.browser.wait(`!!(${expression})`);

/** What the sidebar is drawn with; the colors as `#rrggbb`. No session is open: a probe has the selected card's. */
const drawn = () =>
	evaluate<Record<"surface" | "toolbar" | "quiet" | "selected" | "edge" | "font", string>>(`(() => {
		const hex = (color) => {
			const paint = document.createElement("canvas").getContext("2d");
			paint.fillStyle = color;
			paint.fillRect(0, 0, 1, 1);
			return "#" + [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3).map((part) => part.toString(16).padStart(2, "0")).join("");
		};
		const of = (selector) => getComputedStyle(document.querySelector(selector));
		const side = of("[data-coding-sidebar]");
		const probe = document.createElement("i");
		probe.style.cssText = "background:var(--thread-active);color:var(--thread-active-edge)";
		document.querySelector("[data-coding-sidebar]").append(probe);
		const { backgroundColor, color } = getComputedStyle(probe);
		const [selected, edge] = [hex(backgroundColor), hex(color)];
		probe.remove();
		return {
			selected,
			edge,
			surface: hex(side.backgroundColor),
			toolbar: hex(of("[data-coding-rail-actions]").backgroundColor),
			quiet: hex(of("[data-command-menu-button]").color),
			font: side.fontFamily,
		};
	})()`);

/** Changes the look as the settings do, and waits until the page has it. */
async function look(part: LookPart, shown: string): Promise<void> {
	const client = await w.page.server.client(w.page.as, ctx);
	try {
		await client.root(async (own) => (await own.get(Mine, {})).change!(part, own), ctx);
	} finally {
		await client.close(ctx);
	}
	await wait(shown);
}
const variable = (name: string) => `getComputedStyle(document.documentElement).getPropertyValue("--semantic-${name}")`;

before(async () => {
	w = await world({
		viewport: DESKTOP,
		colorScheme: "dark",
		plugins: [testPluginFrom(new URL("../../pi-roam-thread-sidebar/", import.meta.url))],
	});
	await w.page.open("/?app=pi.coding.app");
	await wait(`document.querySelector("[data-coding-sidebar] [data-thread-filter]")`);
});
after(() => w.close());

it("gives the thread sidebar a theme's colors and the interface font, and its own look back", async () => {
	const own = await drawn();
	assert.match(own.font, /^"Thread Sidebar Inter"/);

	for (const id of ["catppuccin-mocha", "solarized-dark", "nord"]) {
		const { canvas, side } = PALETTES.find((theme) => theme.id === id)!.colors;
		await look({ dark: id }, `${variable("color-background-canvas")} === "${canvas}"`);
		const themed = await drawn();
		assert.equal(themed.surface, side, id);
		assert.equal(themed.toolbar, side, id);
		assert.ok(contrast(themed.quiet, side) >= 4.45, `${id}: ${themed.quiet} on ${side}`);
		assert.equal(themed.font, own.font);
	}

	await look({ interfaceFont: "JetBrains Mono" }, `${variable("font-family-ui")}.includes("JetBrains Mono")`);
	assert.match((await drawn()).font, /^"JetBrains Mono"/);

	await look({ dark: null, interfaceFont: "" }, `!${variable("font-family-ui")}.includes("JetBrains Mono")`);
	assert.deepEqual(await drawn(), own);
});

it("raises the selected card in a light theme's own colors", async () => {
	await w.page.browser.call("Emulation.setEmulatedMedia", {
		features: [{ name: "prefers-color-scheme", value: "light" }],
	});
	await wait(`matchMedia("(prefers-color-scheme: light)").matches`);
	const own = await drawn();
	assert.equal(own.selected, "#ffffff");
	// Gruvbox's canvas and sidebar are nearly one color: the edge has to show the card.
	for (const id of ["catppuccin-latte", "gruvbox-light", "rose-pine-dawn", "solarized-light"]) {
		const { canvas, side } = PALETTES.find((theme) => theme.id === id)!.colors;
		await look({ light: id }, `${variable("color-background-canvas")} === "${canvas}"`);
		const themed = await drawn();
		assert.equal(themed.surface, side, id);
		assert.equal(themed.selected, canvas, id);
		const seen = Math.max(contrast(themed.selected, side), contrast(themed.edge, side));
		assert.ok(seen >= 1.15, `${id}: ${themed.selected} with ${themed.edge} on ${side}`);
	}
	await look({ light: null }, `!${variable("color-background-canvas")}.includes("#fdf6e3")`);
	assert.deepEqual(await drawn(), own);
});
