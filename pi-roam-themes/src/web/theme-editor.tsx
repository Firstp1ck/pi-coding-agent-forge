// One theme being made or changed. The page shows it while its mode is the page's; nothing is kept before Save.

import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hexOf, mix } from "../color.ts";
import { messages } from "../messages.ts";
import { CODE_ROLES, type ColorRole, type Colors, type Mode, modeOf } from "../pi-theme.ts";
import { STOCK, type Theme } from "../theme.ts";
import { tokensOf } from "../tokens.ts";
import styles from "./appearance.module.css";
import { shownMode } from "./appearance.tsx";
import { Ball, CodeSample, TextSample, Wireframe } from "./preview.tsx";
import { tryTheme } from "./tried.ts";

const MAIN = ["canvas", "text", "accent"] as const;
const MORE = ["side", "fill", "muted", "border", "accent2", "label", "link", "success", "warning", "error"] as const;

/** A changed main color takes those made from it along; each can still be changed after. */
export function withColor(colors: Colors, role: ColorRole, color: string, mode: Mode): Colors {
	const next = { ...colors, [role]: color };
	if (role === "accent") return { ...next, link: color };
	if (role !== "canvas" && role !== "text") return next;
	return {
		...next,
		side: mix(next.canvas, "#000000", mode === "light" ? 0.04 : 0.25),
		fill: mix(next.canvas, next.text, 0.1),
		border: mix(next.canvas, next.text, 0.35),
		muted: mix(next.text, next.canvas, 0.3),
	};
}

/** The variables the page would have with the draft, for a part of a page that is in the other mode. */
const tokenStyle = (colors: Colors, mode: Mode, contrast: number) =>
	Object.fromEntries(
		Object.entries(tokensOf(colors, mode, contrast)).map(([name, value]) => [`--semantic-color-${name}`, value]),
	) as CSSProperties;

export function ThemeEditor({
	theme,
	contrast,
	onSave,
	onClose,
}: {
	readonly theme: Theme;
	/** The contrast setting, for the preview. */
	readonly contrast: number;
	readonly onSave: (theme: Theme, ctx: Context) => Promise<void>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState(theme);
	/** The draft's colors in the mode it was in before, for when it comes back to it. */
	const [left, setLeft] = useState<{ readonly [mode in Mode]?: Colors }>({});
	const action = useAction();
	const { colors, mode } = draft;
	useLayoutEffect(() => tryTheme(draft), [draft]);
	/** Whether this editor still shows: a save that ends after it was closed closes no other. */
	const open = useRef(false);
	useEffect(() => {
		open.current = true;
		return () => {
			open.current = false;
			tryTheme(undefined);
		};
	}, []);
	const name = draft.name.trim();
	const set = (role: ColorRole, color: string) => {
		// A dark background makes it a theme for dark mode, whatever it was.
		const to = role === "canvas" ? modeOf(color) : mode;
		if (to !== mode) setLeft({ ...left, [mode]: colors });
		setDraft((now) => ({ ...now, mode: to, colors: withColor(now.colors, role, color, to) }));
	};
	const field = (role: ColorRole) => (
		<ColorField color={colors[role]} key={role} label={t(role)} onChange={(color) => set(role, color)} />
	);
	return (
		<form
			className={styles.body}
			data-theme-editor=""
			onSubmit={(event) => {
				event.preventDefault();
				if (name === "") return;
				void action
					.run((ctx) => onSave({ ...draft, name }, ctx))
					.then((done) => {
						if (done.kind === "done" && open.current) onClose();
					});
			}}
		>
			<div className={styles.headingRow}>
				<Button hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={onClose} semantic="neutral">
					{t("back")}
				</Button>
			</div>
			<div className={styles.editorHead}>
				<Ball colors={colors} mode={mode} />
				<label className={styles.named}>
					{t("name")}
					<input
						className={styles.field}
						maxLength={60}
						onChange={(event) => {
							const { value } = event.currentTarget;
							setDraft((now) => ({ ...now, name: value }));
						}}
						required
						type="text"
						value={draft.name}
					/>
				</label>
				<div className={styles.named}>
					{t("mode")}
					<SegmentedControl.Root<Mode>
						aria-label={t("mode")}
						onValueChange={([next]) => {
							if (next === undefined || next === mode) return;
							// The other mode needs other colors: those it had, or Pi Roam's with the accents kept.
							const { accent, accent2, label, link } = colors;
							setLeft({ ...left, [mode]: colors });
							setDraft((now) => ({
								...now,
								mode: next,
								colors: left[next] ?? { ...STOCK[next], accent, accent2, label, link },
							}));
						}}
						value={[mode]}
					>
						<SegmentedControl.Item value="light">{t("light")}</SegmentedControl.Item>
						<SegmentedControl.Item value="dark">{t("dark")}</SegmentedControl.Item>
					</SegmentedControl.Root>
				</div>
			</div>
			<p className={styles.rowText}>{t(mode === shownMode() ? "preview" : "previewOther")}</p>
			<div className={styles.editorPreview}>
				<Wireframe {...{ [mode]: colors }} />
				<div className={styles.drafted} style={tokenStyle(colors, mode, contrast)}>
					<TextSample />
					<CodeSample />
				</div>
			</div>
			<fieldset className={styles.part}>
				<legend className={styles.heading}>{t("mainColors")}</legend>
				<div className={styles.colors}>{MAIN.map(field)}</div>
			</fieldset>
			<details className={styles.part}>
				<summary className={styles.heading}>{t("moreColors")}</summary>
				<div className={styles.colors}>{MORE.map(field)}</div>
				<h4 className={styles.heading}>{t("codeColors")}</h4>
				<div className={styles.colors}>{CODE_ROLES.map(field)}</div>
			</details>
			<ErrorLine text={action.error} />
			<div className={styles.editorFoot}>
				<Button hierarchy="secondary" onClick={onClose} semantic="neutral">
					{t("cancel")}
				</Button>
				<Button disabled={name === ""} hierarchy="primary" pending={action.pending} type="submit">
					{t("saveTheme")}
				</Button>
			</div>
		</form>
	);
}

/** A color as the browser's picker and as its code. A code being typed counts once it is one. */
function ColorField({
	label,
	color,
	onChange,
}: {
	readonly label: string;
	readonly color: string;
	readonly onChange: (color: string) => void;
}) {
	const { t } = useMessages(messages);
	const [typed, setTyped] = useState<string>();
	return (
		<div className={styles.color}>
			<input
				aria-label={label}
				className={styles.swatch}
				onChange={(event) => onChange(event.currentTarget.value)}
				type="color"
				value={color}
			/>
			<span className={styles.colorName}>{label}</span>
			<input
				aria-invalid={typed !== undefined && hexOf(typed) === undefined}
				aria-label={t("colorCode", label)}
				className={styles.colorCode}
				maxLength={7}
				onBlur={() => setTyped(undefined)}
				onChange={(event) => {
					const text = event.currentTarget.value;
					setTyped(text);
					// Three digits are a color too, and may still become six.
					const code = hexOf(text);
					if (code !== undefined) onChange(code);
				}}
				spellCheck={false}
				type="text"
				value={typed ?? color}
			/>
		</div>
	);
}
