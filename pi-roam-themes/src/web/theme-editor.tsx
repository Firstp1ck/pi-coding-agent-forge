// One theme being made or changed. The page shows it while its mode is the page's; nothing is kept before Save.

import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { hexOf } from "../color.ts";
import { type Draft, draftOf, inMode, isWrong, shownSide, withChosen, withRefused, withText } from "../draft.ts";
import { messages } from "../messages.ts";
import { CODE_ROLES, type ColorRole, type Colors, type Mode } from "../pi-theme.ts";
import type { Theme } from "../theme.ts";
import { tokensOf } from "../tokens.ts";
import styles from "./appearance.module.css";
import { useShownMode } from "./appearance.tsx";
import { Ball, CodeSample, TextSample, Wireframe } from "./preview.tsx";
import { tryTheme } from "./tried.ts";

const MAIN = ["canvas", "text", "accent"] as const;
const MORE = ["side", "fill", "muted", "border", "accent2", "label", "link", "success", "warning", "error"] as const;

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
	const [named, setNamed] = useState(theme.name);
	const [draft, setDraft] = useState(() => draftOf(theme.mode, theme.colors));
	/** The color being changed, until its field is left, and the draft as it was before. */
	const changing = useRef<{ readonly role: ColorRole; readonly before: Draft }>(undefined);
	const form = useRef<HTMLFormElement>(null);
	const shown = useShownMode();
	const action = useAction();
	const { mode } = draft;
	const { colors, typed, refused } = shownSide(draft);
	useLayoutEffect(() => tryTheme({ id: theme.id, name: theme.name, mode, colors }), [theme, mode, colors]);
	/** Whether this editor still shows: a save that ends after it was closed closes no other. */
	const open = useRef(false);
	// The pressed button is gone with the list. Before the page knows: the settings take a lost focus to their start.
	useLayoutEffect(() => form.current?.querySelector("button")?.focus(), []);
	useEffect(() => {
		open.current = true;
		return () => {
			open.current = false;
			tryTheme(undefined);
		};
	}, []);
	const name = named.trim();
	/** The draft as the change of a color ends: a code that is none stays, without the colors passed on the way. */
	const settled = () => {
		const ended = changing.current;
		changing.current = undefined;
		if (ended === undefined) return draft;
		const text = typed[ended.role];
		return isWrong(text) ? withText(ended.before, ended.role, text) : withText(draft, ended.role, undefined);
	};
	const field = (role: ColorRole) => {
		const before = () => {
			if (changing.current?.role !== role) changing.current = { role, before: settled() };
			return changing.current.before;
		};
		return (
			<Fragment key={role}>
				<ColorField
					color={colors[role]}
					label={t(role)}
					onChoose={(color) => setDraft(withChosen(before(), role, color))}
					onLeave={() => setDraft(settled())}
					onType={(text) => {
						const start = before();
						const color = hexOf(text);
						setDraft(color === undefined ? withText(draft, role, text) : withChosen(start, role, color, text));
					}}
					typed={typed[role]}
				/>
				{refused === role ? (
					<div className={styles.colorRefused}>
						<ErrorLine text={t("notAColor", t(role))} />
					</div>
				) : null}
			</Fragment>
		);
	};
	return (
		<form
			className={styles.body}
			data-theme-editor=""
			ref={form}
			onSubmit={(event) => {
				event.preventDefault();
				if (name === "") return;
				const wrong = [...MAIN, ...MORE, ...CODE_ROLES].find((role) => isWrong(typed[role]));
				if (wrong !== undefined) {
					setDraft(withRefused(settled(), wrong));
					const code = form.current?.querySelector<HTMLElement>("[data-color-code][aria-invalid=true]");
					// In a closed part nothing can be focused.
					code?.closest("details")?.setAttribute("open", "");
					code?.focus();
					return;
				}
				void action
					.run((ctx) => onSave({ id: theme.id, name, mode, colors }, ctx))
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
						onChange={(event) => setNamed(event.currentTarget.value)}
						required
						type="text"
						value={named}
					/>
				</label>
				<div className={styles.named}>
					{t("mode")}
					<SegmentedControl.Root<Mode>
						aria-label={t("mode")}
						onValueChange={([next]) => {
							if (next === undefined || next === mode) return;
							setDraft(inMode(settled(), next));
						}}
						value={[mode]}
					>
						<SegmentedControl.Item value="light">{t("light")}</SegmentedControl.Item>
						<SegmentedControl.Item value="dark">{t("dark")}</SegmentedControl.Item>
					</SegmentedControl.Root>
				</div>
			</div>
			<p className={styles.rowText}>{t(mode === shown ? "preview" : "previewOther")}</p>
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

/** A color as the browser's picker and as its code. A code being typed counts once it is one; one that isn't stays. */
function ColorField({
	label,
	color,
	typed,
	onChoose,
	onType,
	onLeave,
}: {
	readonly label: string;
	readonly color: string;
	/** The code being typed; undefined: the color's own shows. */
	readonly typed: string | undefined;
	readonly onChoose: (color: string) => void;
	readonly onType: (text: string) => void;
	readonly onLeave: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.color}>
			<input
				aria-label={label}
				className={styles.swatch}
				onBlur={onLeave}
				onChange={(event) => onChoose(event.currentTarget.value)}
				type="color"
				value={color}
			/>
			<span className={styles.colorName}>{label}</span>
			<input
				aria-invalid={isWrong(typed)}
				aria-label={t("colorCode", label)}
				className={styles.colorCode}
				data-color-code=""
				maxLength={7}
				onBlur={onLeave}
				onChange={(event) => onType(event.currentTarget.value)}
				spellCheck={false}
				type="text"
				value={typed ?? color}
			/>
		</div>
	);
}
