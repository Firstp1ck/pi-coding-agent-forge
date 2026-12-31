// The look before the page's first paint. The style sheet this browser last had is kept in its `localStorage`, and a
// script in the page's head puts it in place before the plugins' code runs: without it every load would flash in Pi
// Roam's own colors. A hint only: the preferences replace it as soon as they answer.

import { themesPlugin } from "./plugin.ts";

/** Where the sheet is kept, and the name the page's window has the adopted sheet under. */
export const REMEMBERED = themesPlugin.id("sheet");

/** The page's CSP refuses a `<style>`; a constructed sheet is allowed. */
export const LOOK_HEAD_SCRIPT = `(() => {
	const name = ${JSON.stringify(REMEMBERED)};
	try {
		const css = localStorage.getItem(name);
		if (!css) return;
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(css);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		window[name] = sheet;
	} catch {}
})();`;
