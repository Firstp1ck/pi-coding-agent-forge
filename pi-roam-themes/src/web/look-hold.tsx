// Draws the page in the person's look, for the page's life.

import { Theme as Scheme } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useLayoutEffect, useMemo } from "react";
import { REMEMBERED } from "../head.ts";
import { chosenOf, type LookValue, lookSheet } from "../look.ts";
import type { Mode } from "../pi-theme.ts";
import type { Theme } from "../theme.ts";
import { useStored } from "./mine.ts";
import { useTried } from "./tried.ts";

export function LookHold() {
	const stored = useStored();
	const tried = useTried();
	const [scheme] = usePreference(Scheme);
	const own = stored?.own;
	const look = useMemo(
		() => (stored === undefined ? undefined : { ...stored.look, ...tried.look }) as LookValue | undefined,
		[stored, tried.look],
	);
	const css = useMemo(
		() => (look === undefined || own === undefined ? undefined : lookSheet(look, own, tried.theme)),
		[look, own, tried.theme],
	);
	// What was only tried isn't what the next page starts with.
	const kept = useMemo(() => (stored === undefined ? undefined : lookSheet(stored.look, stored.own)), [stored]);
	useLayoutEffect(() => {
		if (css === undefined) return;
		sheet().replaceSync(css);
		return nudgeTerminals();
	}, [css]);
	useEffect(() => {
		if (kept !== undefined) remember(kept);
	}, [kept]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the chrome writes the bar's tags anew at a change of scheme.
	useEffect(() => {
		if (look !== undefined && own !== undefined) showBarColors(look, own, tried.theme);
	}, [look, own, tried.theme, scheme]);
	useLayoutEffect(
		() => () => {
			// The plugin is turned off, or a new version of it takes over and sets its own.
			const mine = adopted();
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== mine);
			delete page()[REMEMBERED];
			nudgeTerminals();
		},
		[],
	);
	return null;
}

type Page = { [REMEMBERED]?: CSSStyleSheet };
const page = () => window as unknown as Page;
const adopted = () => page()[REMEMBERED];

/** The plugin's sheet in the page: the one the head script adopted, else a new one. */
function sheet(): CSSStyleSheet {
	const there = adopted();
	if (there !== undefined) return there;
	const made = new CSSStyleSheet();
	document.adoptedStyleSheets = [...document.adoptedStyleSheets, made];
	page()[REMEMBERED] = made;
	return made;
}

function remember(css: string): void {
	try {
		if (css === "") localStorage.removeItem(REMEMBERED);
		else localStorage.setItem(REMEMBERED, css);
	} catch {
		// No storage: the next page starts in Pi Roam's own look until the preferences answer.
	}
}

/**
 * Has open terminals look at the page again; answers how to stop. They work out their colors when the scheme's attribute
 * is written, so it is written again as it is. They measure their font when their box changes, so it changes by a part of
 * a pixel for a frame. A Pi Roam that watches something else leaves them as they were until the page is loaded again.
 */
function nudgeTerminals(): () => void {
	const root = document.documentElement;
	const chosen = root.dataset.colorScheme;
	root.dataset.colorScheme = chosen ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
	if (chosen === undefined) delete root.dataset.colorScheme;
	const screens = [...document.querySelectorAll<HTMLElement>("[data-terminal-screen]")];
	for (const screen of screens) screen.style.maxBlockSize = "calc(100% - 0.25px)";
	const back = () => {
		for (const screen of screens) screen.style.removeProperty("max-block-size");
	};
	let frame = requestAnimationFrame(() => {
		frame = requestAnimationFrame(back);
	});
	return () => {
		cancelAnimationFrame(frame);
		back();
	};
}

const OWN_COLOR = "data-own-color";

/** The browser's bar takes the canvas's color, as Pi Roam gives it its own canvas's. */
function showBarColors(look: LookValue, own: readonly Theme[], tried: Theme | undefined): void {
	const root = document.documentElement.dataset.colorScheme;
	for (const tag of document.head.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
		const mode: Mode = tag.media.includes("dark")
			? "dark"
			: tag.media.includes("light")
				? "light"
				: root === "light"
					? "light"
					: "dark";
		const theme = tried?.mode === mode ? tried : chosenOf(look, own, mode);
		// What the chrome wrote is kept, to give it back with Pi Roam's own colors.
		if (tag.getAttribute(OWN_COLOR) === null || !isOurs(tag)) tag.setAttribute(OWN_COLOR, tag.content);
		const color = theme?.colors.canvas ?? tag.getAttribute(OWN_COLOR)!;
		ours.set(tag, color);
		tag.content = color;
	}
}

/** What this hold last wrote into each tag: anything else there is the chrome's. */
const ours = new WeakMap<HTMLMetaElement, string>();
const isOurs = (tag: HTMLMetaElement) => ours.get(tag) === tag.content;
