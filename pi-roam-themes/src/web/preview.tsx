// Small pictures of a theme: the ball on its card, the page in miniature, and text and code in the page's own colors.
// The first two follow T3 Code (https://github.com/pingdotgg/t3code, MIT License, Copyright (c) 2026 T3 Tools Inc.).

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CSSProperties } from "react";
import { messages } from "../messages.ts";
import type { Colors, Mode } from "../pi-theme.ts";
import styles from "./appearance.module.css";

const BALL = {
	light: { ground: "#ffffff", accent: "72% 22%", glow: "72%", second: "18% 82%" },
	dark: { ground: "#09090b", accent: "28% 78%", glow: "62%", second: "82% 18%" },
} as const;

/** A theme as a ball: its canvas, lit by its two accents. */
export function Ball({ colors, mode }: { readonly colors: Colors; readonly mode: Mode }) {
	const { ground, accent, glow, second } = BALL[mode];
	return (
		<span aria-hidden="true" className={styles.ball} data-mode={mode}>
			<span
				className={styles.ballFill}
				style={{
					backgroundColor: `color-mix(in oklab, ${colors.canvas} 80%, ${ground})`,
					backgroundImage: [
						`radial-gradient(circle at ${accent} in oklab, ${colors.accent} 0%, color-mix(in oklab, ${colors.accent} ${glow}, transparent) 28%, transparent 58%)`,
						`radial-gradient(circle at ${second} in oklab, color-mix(in oklab, ${colors.label} 45%, transparent) 0%, transparent 55%)`,
					].join(", "),
				}}
			/>
		</span>
	);
}

/** Colors as the variables `.pane` is drawn with. */
const paneStyle = (colors: Colors) =>
	({
		"--pane-canvas": colors.canvas,
		"--pane-side": colors.side,
		"--pane-fill": colors.fill,
		"--pane-text": colors.text,
		"--pane-accent": colors.accent,
		"--pane-success": colors.success,
		"--pane-warning": colors.warning,
	}) as CSSProperties;

/** The page in miniature; two halves side by side with `light` and `dark` both given. */
export function Wireframe({ light, dark }: { readonly light?: Colors; readonly dark?: Colors }) {
	const split = light !== undefined && dark !== undefined;
	return (
		<span aria-hidden="true" className={styles.wireframe}>
			{light === undefined ? null : <Pane colors={light} half={split ? "start" : undefined} />}
			{dark === undefined ? null : <Pane colors={dark} half={split ? "end" : undefined} />}
		</span>
	);
}

function Pane({ colors, half }: { readonly colors: Colors; readonly half: "start" | "end" | undefined }) {
	return (
		<span className={styles.pane} data-half={half} style={paneStyle(colors)}>
			<span className={styles.paneSide}>
				<i />
				<i />
				<i />
				<i />
			</span>
			<span className={styles.paneMain}>
				<i className={styles.paneAsk} />
				<i className={styles.paneLine} />
				<i className={styles.paneLine} />
				<span className={styles.paneField}>
					<i />
					<i />
				</span>
			</span>
			<span className={styles.paneCard}>
				<i />
				<i />
				<i />
			</span>
		</span>
	);
}

/** A sentence in the interface's font. */
export function TextSample() {
	const { t } = useMessages(messages);
	return (
		<p className={styles.sample}>
			{t("sample")} <span className={styles.sampleLink}>{t("sampleLink")}</span>
		</p>
	);
}

type Piece = readonly [text: string, role?: string];

const LINES: readonly { readonly change?: "added" | "removed"; readonly pieces: readonly Piece[] }[] = [
	{ pieces: [["// 0O 1lI", "comment"]] },
	{
		pieces: [
			["export function ", "keyword"],
			["formatUser", "function"],
			["(", "punctuation"],
			["user", "variable"],
			[": ", "punctuation"],
			["User", "type"],
			[") {", "punctuation"],
		],
	},
	{
		change: "removed",
		pieces: [
			["  return ", "keyword"],
			["user.name", "variable"],
			[".", "punctuation"],
			["slice", "function"],
			["(", "punctuation"],
			["0", "number"],
			[");", "punctuation"],
		],
	},
	{
		change: "added",
		pieces: [
			["  return ", "keyword"],
			['"Name: "', "string"],
			[" + ", "punctuation"],
			["user.name", "variable"],
			[";", "punctuation"],
		],
	},
	{ pieces: [["}", "punctuation"]] },
];

/** A few lines of code with a change in them. */
export function CodeSample() {
	return (
		<pre className={styles.code}>
			{LINES.map(({ change, pieces }) => (
				<span className={styles.codeLine} data-change={change} key={pieces[0]![0]}>
					{pieces.map(([text, role], at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the pieces never change.
						<span data-role={role} key={at}>
							{text}
						</span>
					))}
				</span>
			))}
		</pre>
	);
}
