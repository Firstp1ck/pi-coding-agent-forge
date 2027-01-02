// Appearance in the person's settings: the color scheme, the themes, contrast and fonts, or the editor of one theme.
// Its arrangement follows T3 Code (https://github.com/pingdotgg/t3code, MIT License, Copyright (c) 2026 T3 Tools Inc.).

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, uuidv7 } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ConfirmPopover,
	DeleteIcon,
	DownloadIcon,
	EditIcon,
	ErrorLine,
	UndoIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { Theme as Scheme } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ReactNode, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { CODE_SIZES, CONTRAST, chosenOf, type LookPart, type LookValue, PLAIN } from "../look.ts";
import { messages } from "../messages.ts";
import { MOST_THEMES } from "../own.ts";
import { PALETTES } from "../palettes.ts";
import { fileNameOf, type Mode, readPiTheme, titleOf, writePiTheme } from "../pi-theme.ts";
import { type Family, familiesOf, STOCK, type Theme } from "../theme.ts";
import styles from "./appearance.module.css";
import { FontField } from "./font-field.tsx";
import { BrushIcon, CopyIcon, MoonIcon, SunIcon } from "./icons.tsx";
import { type Stored, useLook, useStored } from "./mine.ts";
import { Ball, CodeSample, TextSample, Wireframe } from "./preview.tsx";
import { ThemeEditor } from "./theme-editor.tsx";
import { inTurn } from "./tried.ts";

const FAMILIES = familiesOf(PALETTES);
/** A theme's file is about 2 KB. */
const MOST_BYTES = 200_000;

export function AppearanceSection() {
	const stored = useStored();
	return stored === undefined ? null : <Appearance stored={stored} />;
}

function Appearance({ stored }: { readonly stored: Stored }) {
	const { own, calls } = stored;
	const { look, change, move, settle, error } = useLook(stored);
	const [scheme, setScheme] = usePreference(Scheme);
	const [edited, setEdited] = useState<Theme>();
	/** `data-opens` of the button that opened the editor, for the keyboard to go on from there. */
	const opener = useRef<string>(undefined);
	// Not in an effect after the paint: the settings take a focus lost with the editor to their start, twice.
	useLayoutEffect(() => {
		if (edited !== undefined || opener.current === undefined) return;
		document.querySelector<HTMLElement>(`[data-opens="${CSS.escape(opener.current)}"]`)?.focus();
		opener.current = undefined;
	}, [edited]);
	const picking = useAction();
	const { t } = useMessages(messages);
	const colorsOf = (mode: Mode) => chosenOf(look, own, mode)?.colors ?? STOCK[mode];

	const keep = async (theme: Theme, ctx: Context) => {
		await inTurn(() => calls.keep({ themes: [theme], look: { [theme.mode]: theme.id } }, ctx));
	};
	const edit = (theme: Theme, from: string) => {
		opener.current = from;
		setEdited(theme);
	};
	if (edited !== undefined)
		return (
			<ThemeEditor
				contrast={look.contrast}
				key={edited.id}
				onClose={() => setEdited(undefined)}
				onSave={keep}
				theme={edited}
			/>
		);

	return (
		<div className={styles.body} data-appearance="">
			<section className={styles.part}>
				<h3 className={styles.heading}>{t("colorScheme")}</h3>
				<fieldset aria-label={t("colorScheme")} className={styles.schemes}>
					{(["system", "light", "dark"] as const).map((each) => (
						<button
							aria-pressed={scheme === each}
							className={styles.scheme}
							data-scheme={each}
							key={each}
							onClick={() => void picking.overlap((ctx) => setScheme(each, ctx))}
							type="button"
						>
							<Wireframe
								{...(each === "dark" ? {} : { light: colorsOf("light") })}
								{...(each === "light" ? {} : { dark: colorsOf("dark") })}
							/>
							{t(each)}
						</button>
					))}
				</fieldset>
				<ErrorLine text={picking.error} />
			</section>
			<Themes calls={calls} change={change} look={look} onEdit={edit} own={own} />
			<ErrorLine text={error} />
			<section className={styles.part}>
				<h3 className={styles.heading}>{t("interface")}</h3>
				<div className={styles.rows}>
					<Row
						control={
							<Contrast onChange={(contrast) => move({ contrast })} onRest={settle} value={look.contrast} />
						}
						label={t("contrast")}
						onReset={look.contrast === PLAIN.contrast ? undefined : () => change({ contrast: PLAIN.contrast })}
						text={t("contrastText")}
					/>
				</div>
			</section>
			<section className={styles.part}>
				<h3 className={styles.heading}>{t("typography")}</h3>
				<div className={styles.rows}>
					<Row
						control={
							<FontField
								label={t("interfaceFont")}
								onChange={(interfaceFont) => move({ interfaceFont })}
								onRest={settle}
								standard="Niphra Sans"
								value={look.interfaceFont}
							/>
						}
						label={t("interfaceFont")}
						onReset={look.interfaceFont === "" ? undefined : () => change({ interfaceFont: "" })}
						text={t("interfaceFontText")}
					>
						<TextSample />
					</Row>
					<Row
						control={
							<>
								<FontField
									label={t("codeFont")}
									onChange={(codeFont) => move({ codeFont })}
									onRest={settle}
									standard="Niphra Mono"
									value={look.codeFont}
								/>
								<select
									aria-label={t("codeSize")}
									className={styles.field}
									onChange={(event) => change({ codeSize: Number(event.currentTarget.value) })}
									value={look.codeSize}
								>
									<option value={0}>{t("standard")}</option>
									{CODE_SIZES.map((size) => (
										<option key={size} value={size}>
											{t("pixels", size)}
										</option>
									))}
								</select>
							</>
						}
						label={t("codeFont")}
						onReset={
							look.codeFont === "" && look.codeSize === 0
								? undefined
								: () => change({ codeFont: "", codeSize: 0 })
						}
						text={t("codeFontText")}
					>
						<CodeSample />
					</Row>
				</div>
			</section>
		</div>
	);
}

type ThemesProps = {
	readonly look: LookValue;
	readonly own: readonly Theme[];
	readonly change: (part: LookPart) => void;
	readonly calls: Stored["calls"];
	/** `from`: the `data-opens` of the button that was pressed. */
	readonly onEdit: (theme: Theme, from: string) => void;
};

function Themes({ look, own, change, calls, onEdit }: ThemesProps) {
	const { t } = useMessages(messages);
	const adding = useAction();
	const [refused, setRefused] = useState<string>();
	const files = useRef<HTMLInputElement>(null);
	const full = own.length >= MOST_THEMES;

	const start = (from: Pick<Theme, "mode" | "colors">, name: string, button: string) => {
		if (full) return setRefused(t("tooMany", MOST_THEMES));
		onEdit({ id: uuidv7(), name: name.slice(0, 60), mode: from.mode, colors: from.colors }, button);
	};
	const create = () => {
		const mode = document.documentElement.dataset.colorScheme ?? deviceMode();
		const at = mode === "light" ? "light" : "dark";
		start({ mode: at, colors: chosenOf(look, own, at)?.colors ?? STOCK[at] }, t("newTheme"), "create");
	};
	/** Reads and stores `list` as one act: the button waits for all of it, and a second one never drops the first. */
	const add = (list: readonly File[]) => {
		setRefused(undefined);
		return adding.overlap(async (ctx) => {
			const read: Theme[] = [];
			for (const file of list) {
				const theme = await themeIn(file);
				if (theme === undefined) return setRefused(t("notATheme", file.name));
				read.push(theme);
			}
			if (read.length === 0) return;
			if (read.length > MOST_THEMES) return setRefused(t("tooMany", MOST_THEMES));
			const chosen = Object.fromEntries(read.map(({ id, mode }) => [mode, id]));
			await inTurn(() => calls.keep({ themes: read, look: chosen }, ctx));
		});
	};

	return (
		<section className={styles.part}>
			<div className={styles.headingRow}>
				<h3 className={styles.heading}>{t("themes")}</h3>
				<Button
					data-opens="create"
					hierarchy="secondary"
					iconStart={<BrushIcon />}
					onClick={create}
					semantic="neutral"
				>
					{t("create")}
				</Button>
				<Button
					hierarchy="secondary"
					iconStart={<AddIcon />}
					onClick={() => files.current?.click()}
					pending={adding.pending}
					semantic="neutral"
				>
					{t("add")}
				</Button>
				<input
					accept=".json,application/json"
					data-theme-files=""
					hidden
					multiple
					onChange={(event) => {
						const list = [...(event.currentTarget.files ?? [])];
						// The same file can be chosen again.
						event.currentTarget.value = "";
						void add(list);
					}}
					ref={files}
					type="file"
				/>
			</div>
			<ErrorLine text={refused ?? adding.error} />
			<div className={styles.cards}>
				<ThemeCard
					change={change}
					look={look}
					name="Pi Roam"
					onDuplicate={(mode, button) => start({ mode, colors: STOCK[mode] }, t("copyOf", "Pi Roam"), button)}
					sides={{
						light: { id: null, colors: STOCK.light },
						dark: { id: null, colors: STOCK.dark },
					}}
				/>
				{FAMILIES.map((family) => (
					<ThemeCard
						change={change}
						key={family.name}
						look={look}
						name={family.name}
						onDuplicate={(mode, button) => {
							const theme = family.themes.find((each) => each.mode === mode) ?? family.themes[0]!;
							start(theme, t("copyOf", theme.name), button);
						}}
						sides={sidesOf(family)}
					/>
				))}
				{own.map((theme) => (
					<ThemeCard
						change={change}
						key={theme.id}
						look={look}
						name={theme.name}
						onDuplicate={(_, button) => start(theme, t("copyOf", theme.name), button)}
						sides={{ [theme.mode]: theme }}
					>
						<IconButton
							aria-label={t("edit", theme.name)}
							data-opens={`edit ${theme.id}`}
							onClick={() => onEdit(theme, `edit ${theme.id}`)}
						>
							<EditIcon />
						</IconButton>
						<IconButton aria-label={t("save", theme.name)} onClick={() => download(theme)}>
							<DownloadIcon />
						</IconButton>
						<ConfirmPopover
							act={t("removeAct")}
							onConfirm={async (ctx) => void (await inTurn(() => calls.remove({ id: theme.id }, ctx)))}
							text={t("removeText")}
							title={t("removeTitle", theme.name)}
							trigger={
								<IconButton aria-label={t("remove", theme.name)} semantic="negative">
									<DeleteIcon />
								</IconButton>
							}
						/>
					</ThemeCard>
				))}
			</div>
		</section>
	);
}

type Side = { readonly id: string | null; readonly colors: Theme["colors"] };
type Sides = { readonly [mode in Mode]?: Side };

const sidesOf = ({ themes }: Family): Sides => Object.fromEntries(themes.map((theme) => [theme.mode, theme]));

/**
 * A theme's card. A ball takes the theme for its mode only; the name, or the card around it, for each mode it has.
 */
function ThemeCard({
	name,
	sides,
	look,
	change,
	onDuplicate,
	children,
}: {
	readonly name: string;
	readonly sides: Sides;
	readonly look: LookValue;
	readonly change: (part: LookPart) => void;
	/** `mode`: the one the page shows, or the one the theme has. `button`: its `data-opens`. */
	readonly onDuplicate: (mode: Mode, button: string) => void;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const modes = (["light", "dark"] as const).filter((mode) => sides[mode] !== undefined);
	const chosen = (mode: Mode) => look[mode] === sides[mode]?.id;
	const copies = `copy ${modes.map((mode) => sides[mode]!.id).join(" ")}`;
	const takeAll = () => change(Object.fromEntries(modes.map((mode) => [mode, sides[mode]!.id])));
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the name's button does the same for the keyboard.
		// biome-ignore lint/a11y/useKeyWithClickEvents: as above.
		<div
			className={styles.card}
			data-theme-card={name}
			onClick={(event) => {
				if (
					!(event.target as Element).closest("button, [role=dialog]") &&
					event.currentTarget.contains(event.target as Node)
				)
					takeAll();
			}}
		>
			<div className={styles.balls}>
				{modes.map((mode) => {
					const label = t(mode === "light" ? "useLight" : "useDark", name);
					return (
						<button
							aria-label={label}
							aria-pressed={chosen(mode)}
							className={styles.pick}
							data-mode={mode}
							key={mode}
							onClick={() => change({ [mode]: sides[mode]!.id })}
							title={label}
							type="button"
						>
							<Ball colors={sides[mode]!.colors} mode={mode} />
							{chosen(mode) ? (
								<span className={styles.badge}>{mode === "light" ? <SunIcon /> : <MoonIcon />}</span>
							) : null}
						</button>
					);
				})}
			</div>
			<div className={styles.cardFoot} data-own={children === undefined ? undefined : ""}>
				<button
					aria-label={t("use", name)}
					aria-pressed={modes.every(chosen)}
					className={styles.cardName}
					onClick={takeAll}
					title={name}
					type="button"
				>
					{name}
				</button>
				<IconButton
					aria-label={t("duplicate", name)}
					data-opens={copies}
					onClick={() => onDuplicate(modes.length === 1 ? modes[0]! : shownMode(), copies)}
				>
					<CopyIcon />
				</IconButton>
				{children}
			</div>
		</div>
	);
}

function Row({
	label,
	text,
	control,
	onReset,
	children,
}: {
	readonly label: string;
	readonly text: string;
	readonly control: ReactNode;
	readonly onReset: (() => void) | undefined;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.row}>
			<div className={styles.rowWords}>
				<div className={styles.rowLabel}>
					{label}
					{onReset === undefined ? null : (
						<IconButton aria-label={t("reset", label)} onClick={onReset}>
							<UndoIcon />
						</IconButton>
					)}
				</div>
				<div className={styles.rowText}>{text}</div>
			</div>
			<div className={styles.rowControl}>{control}</div>
			{children === undefined ? null : <div className={styles.rowSample}>{children}</div>}
		</div>
	);
}

function Contrast({
	value,
	onChange,
	onRest,
}: {
	readonly value: number;
	readonly onChange: (value: number) => void;
	readonly onRest: () => void;
}) {
	const { t } = useMessages(messages);
	const id = useId();
	return (
		<>
			<output className={styles.percent} htmlFor={id}>
				{value}%
			</output>
			<input
				aria-label={t("contrast")}
				className={styles.slider}
				id={id}
				max={CONTRAST.max}
				min={CONTRAST.min}
				onBlur={onRest}
				onChange={(event) => onChange(Number(event.currentTarget.value))}
				onKeyUp={onRest}
				onPointerCancel={onRest}
				onPointerUp={onRest}
				step={CONTRAST.step}
				type="range"
				value={value}
			/>
		</>
	);
}

const deviceMode = (): Mode => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

/** The mode the page is in now. */
function shownMode(): Mode {
	const chosen = document.documentElement.dataset.colorScheme;
	return chosen === "light" || chosen === "dark" ? chosen : deviceMode();
}

/** `shownMode`, followed: the device's scheme and the person's choice change under an open editor. */
export const useShownMode = (): Mode => useSyncExternalStore(followMode, shownMode);

function followMode(read: () => void): () => void {
	const device = matchMedia("(prefers-color-scheme: dark)");
	const chosen = new MutationObserver(read);
	device.addEventListener("change", read);
	chosen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
	return () => {
		device.removeEventListener("change", read);
		chosen.disconnect();
	};
}

async function themeIn(file: File): Promise<Theme | undefined> {
	if (file.size > MOST_BYTES) return undefined;
	try {
		const theme = readPiTheme(JSON.parse(await file.text()));
		return theme === undefined
			? undefined
			: { id: uuidv7(), name: titleOf(theme.name).slice(0, 60), mode: theme.mode, colors: theme.colors };
	} catch {
		return undefined;
	}
}

function download(theme: Theme): void {
	const url = URL.createObjectURL(new Blob([writePiTheme(theme)], { type: "application/json" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = `${fileNameOf(theme.name)}.json`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
