// Snoozing from the page: the clock on a card under the pointer with its menu, and one dialog for the row menu, for a
// finger and for a time of one's own. The dialog is the list's, not the card's: a snoozed card leaves its place.

import { Button, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import { type Context, type EpochMs, type Messages, type SessionId, sessionOf, type Translator, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ActionRow, CloseIcon, ErrorLine, Menu, RowList, RowSheet, useAction, useHeld, useHost, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import type { RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { type Dispatch, type FormEvent, type SetStateAction, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type SessionDetails, type SnoozeStep, useSnoozing } from "./details.ts";
import { Icon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { threadSidebar } from "./plugin.ts";
import { FOREVER, SnoozedShelf, Snoozing } from "./snooze.ts";
import {
	type Choice,
	choicesOf,
	type Day,
	DEFAULTS,
	dateOf,
	endAt,
	endOf,
	idOfOption,
	leftOf,
	minutesOf,
	type Option,
	precisionOf,
	timeOf,
	type Unit,
} from "./snooze-times.ts";
import dialog from "./snooze.module.css";
import { SCREEN, SnoozeOptions } from "./state.ts";
import styles from "./threads.module.css";

type T = typeof messages extends Messages<infer N, infer M> ? Translator<N, M> : never;

/** Snoozes session `id` until a time, as the person. */
export function useSnooze(id: WorkspaceId): (until: EpochMs, context: Context) => Promise<null> {
	const host = useHost();
	return useMemo(
		() => (until, context) =>
			host.root(async (ctx) => (await ctx.get(Snoozing, { session: sessionOf(id) })).snooze({ until }, ctx), context),
		[host, id],
	);
}

/** Ends the snooze made at `at`; none while the session has no snooze. */
export function useWake(id: WorkspaceId, at: EpochMs | undefined): ((context: Context) => Promise<null>) | undefined {
	const host = useHost();
	return useMemo(
		() =>
			at === undefined
				? undefined
				: (context) => host.root(async (ctx) => (await ctx.get(Snoozing, { session: sessionOf(id) })).wake({ at }, ctx), context),
		[host, id, at],
	);
}

const PAGE = ["page"] as const;

/** The session the page is about, by its address. */
export function useReading(): SessionId | undefined {
	const route = useRoute();
	return route.kind === "target" || route.kind === "at" ? sessionOf(route.target.workspace) : undefined;
}

/**
 * Ends a woken session's snooze as the reader moves on from it: until then it keeps its place on top. For the page's life
 * and over the whole sidebar: a filter, a phone's drawer or the project folders take the card away, not the reader. Held
 * all that time, the shelf also notices a failure wherever it is. Renders nothing.
 */
export function FollowWoken({ details }: { readonly details: SessionDetails }) {
	const host = useHost();
	const { overlap } = useAction();
	const reading = useReading();
	const root = useSyncExternalStore(details.subscribe, details.root);
	const hold = useHeld(SnoozedShelf, root === undefined ? undefined : { ...SCREEN, workspace: root }, PAGE);
	const woken = hold.kind === "ready" ? hold.held.data.page.woken : undefined;
	/** The woken sessions the reader has open, by when they were snoozed. */
	const seen = useRef(new Map<SessionId, EpochMs>());
	useEffect(() => {
		const open = woken?.find(({ row }) => row.row === reading);
		if (open !== undefined && reading !== undefined) seen.current.set(reading, open.at);
		for (const [id, at] of seen.current) {
			if (id === reading) continue;
			seen.current.delete(id);
			// A failure goes unsaid: the session stays marked, and the next visit ends it.
			void overlap((context) =>
				host.root(async (ctx) => (await ctx.get(Snoozing, { session: id })).wake({ at }, ctx), context),
			);
		}
	}, [host, overlap, reading, woken]);
	return null;
}

/** Menu items on the rows the list shows as cards: Snooze…, also on a snoozed one for another time, and Wake. */
export function snoozeActions(details: SessionDetails): readonly RailAction[] {
	return [
		{
			id: threadSidebar.id("wake"),
			title: messages.message("wake"),
			icon: () => <Icon name="wake" />,
			order: 78,
			appliesTo: (row) => row.kind === "workspace" && details.acts(row.workspace)?.wake !== undefined,
			run: async (row, context) => {
				if (row.kind === "workspace") await details.acts(row.workspace)?.wake?.(context);
			},
		},
		{
			id: threadSidebar.id("snooze"),
			title: messages.message("snoozeMore"),
			icon: () => <Icon name="clock" />,
			order: 79,
			appliesTo: (row) => row.kind === "workspace" && details.acts(row.workspace)?.snooze === true,
			run: async (row) => details.openSnooze(row.workspace, "choices"),
		},
	];
}

/** The pointer's shortcut on a card: the times, right there. The keyboard and a finger have the row menu. */
export function SnoozeButton({ id, details }: { readonly id: WorkspaceId; readonly details: SessionDetails }) {
	const { t } = useMessages(messages);
	const action = useAction();
	const snooze = useSnooze(id);
	return (
		<>
			<Menu.Root>
				<Menu.Trigger
					render={
						<button
							aria-label={t("snoozeThread")}
							className={styles.snooze}
							data-thread-snooze=""
							disabled={action.pending}
							tabIndex={-1}
							title={t("snoozeThread")}
							type="button"
						/>
					}
				>
					<Icon name="clock" />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup className={dialog.menu} data-thread-snooze-menu="">
							<MenuChoices
								onCustom={() => details.openSnooze(id, "custom")}
								onPick={(until) => action.run((context) => snooze(until, context))}
							/>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{action.error === undefined ? null : (
				<div className={styles.refused} data-thread-refused="">
					<ErrorLine text={action.error} />
				</div>
			)}
		</>
	);
}

/** The pointer's shortcut on a snoozed card, in Settle's place. */
export function WakeButton({ wake }: { readonly wake: (context: Context) => Promise<null> }) {
	const { t } = useMessages(messages);
	const action = useAction();
	return (
		<>
			<button
				aria-label={t("wake")}
				className={styles.settle}
				data-thread-wake=""
				disabled={action.pending}
				onClick={() => action.run(wake)}
				tabIndex={-1}
				title={t("wake")}
				type="button"
			>
				<Icon name="wake" />
			</button>
			{action.error === undefined ? null : (
				<div className={styles.refused} data-thread-refused="">
					<ErrorLine text={action.error} />
				</div>
			)}
		</>
	);
}

/** The options as the menu opened with them. */
function useChoices(): readonly Choice[] {
	const [options] = usePageSlot(SnoozeOptions);
	const [now] = useState(() => new Date());
	return useMemo(() => choicesOf(options, now), [options, now]);
}

/** An option chosen: "In 1 hour" counts from now; a time of day stays the one that was shown. */
const picked = ({ option, until }: Choice): EpochMs => (option.kind === "after" ? (endOf(option, new Date()) ?? until) : until);

function MenuChoices({ onPick, onCustom }: { readonly onPick: (until: EpochMs) => void; readonly onCustom: () => void }) {
	const { t } = useMessages(messages);
	return (
		<>
			{useChoices().map((choice) => (
				<Menu.Item
					closeOnClick
					data-thread-snooze-choice={idOfOption(choice.option)}
					key={idOfOption(choice.option)}
					onClick={() => onPick(picked(choice))}
				>
					<span className={dialog.choice}>
						{labelOf(t, choice.option)} <span className={dialog.when}>{whenOf(t, choice.until)}</span>
					</span>
				</Menu.Item>
			))}
			<Menu.Item closeOnClick data-thread-snooze-choice="forever" onClick={() => onPick(FOREVER)}>
				{t("indefinitely")}
			</Menu.Item>
			<Menu.Separator />
			<Menu.Item closeOnClick data-thread-snooze-choice="custom" onClick={onCustom}>
				{t("custom")}
			</Menu.Item>
		</>
	);
}

function labelOf(t: T, option: Option): string {
	if (option.kind === "at") {
		if (option.day === "tomorrow") return t("tomorrow");
		if (option.day === "monday") return t("nextWeek");
		return t(option.time >= "17:00" ? "thisEvening" : "laterToday");
	}
	const { minutes } = option;
	if (minutes % (24 * 60) === 0) return t("inDays", minutes / (24 * 60));
	return minutes % 60 === 0 ? t("inHours", minutes / 60) : t("inMinutes", minutes);
}

const whenOf = (t: T, until: number) => t(precisionOf(until, new Date()), until);

/** The open dialog of the list, if a card asked for it. */
export function SnoozeDialog({ details }: { readonly details: SessionDetails }) {
	const open = useSnoozing(details);
	return open === undefined ? null : <OpenDialog details={details} first={open.step} id={open.id} key={open.id} />;
}

function OpenDialog({ id, first, details }: { readonly id: WorkspaceId; readonly first: SnoozeStep; readonly details: SessionDetails }) {
	const { t } = useMessages(messages);
	const [step, setStep] = useState<SnoozeStep | "options">(first);
	// Here, not in its form: the person comes back to it from the options.
	const [typed, setTyped] = useState(firstTyped);
	const startCustom = () => {
		setTyped(firstTyped());
		setStep("custom");
	};
	const title = step === "options" ? "snoozeOptions" : step === "custom" ? "customSnooze" : "snoozeThread";
	return (
		<RowSheet
			data={{ "data-thread-snooze-dialog": step }}
			Icon={() => <Icon name="clock" />}
			line={t(step === "options" ? "optionsHere" : "snoozeWhen")}
			onClose={() => details.closeSnooze()}
			title={t(title)}
		>
			{({ close }) =>
				step === "choices" ? (
					<DialogChoices close={close} id={id} onCustom={startCustom} />
				) : step === "custom" ? (
					<CustomForm close={close} id={id} onOptions={() => setStep("options")} onTyped={setTyped} typed={typed} />
				) : (
					<OptionsForm onBack={() => setStep("custom")} />
				)
			}
		</RowSheet>
	);
}

function DialogChoices({ id, close, onCustom }: { readonly id: WorkspaceId; readonly close: () => void; readonly onCustom: () => void }) {
	const { t } = useMessages(messages);
	const choices = useChoices();
	const snooze = useSnooze(id);
	const action = useAction();
	const pick = (until: EpochMs) =>
		action.run(async (context) => {
			await snooze(until, context);
			close();
		});
	return (
		<>
			<ErrorLine text={action.error} />
			<RowList>
				{choices.map((choice) => (
					<ActionRow
						data={{ "data-thread-snooze-choice": idOfOption(choice.option) }}
						key={idOfOption(choice.option)}
						label={t("optionAt", labelOf(t, choice.option), whenOf(t, choice.until))}
						onChoose={() => pick(picked(choice))}
						plain
					/>
				))}
				<ActionRow data={{ "data-thread-snooze-choice": "forever" }} label={t("indefinitely")} onChoose={() => pick(FOREVER)} plain />
				<ActionRow data={{ "data-thread-snooze-choice": "custom" }} label={t("custom")} onChoose={onCustom} plain />
			</RowList>
		</>
	);
}

type Typed = { readonly mode: "date" | "duration"; readonly date: string; readonly time: string; readonly amount: string; readonly unit: Unit };

/** What the form starts with: an hour from now, or two hours as a duration. */
function firstTyped(): Typed {
	const soon = new Date(Date.now() + 60 * 60_000);
	return { mode: "date", date: dateOf(soon), time: timeOf(soon), amount: "2", unit: "hours" };
}

function CustomForm({
	id,
	typed,
	close,
	onOptions,
	onTyped,
}: {
	readonly id: WorkspaceId;
	readonly typed: Typed;
	readonly close: () => void;
	readonly onOptions: () => void;
	readonly onTyped: Dispatch<SetStateAction<Typed>>;
}) {
	const { t } = useMessages(messages);
	const snooze = useSnooze(id);
	const action = useAction();
	const [wrong, setWrong] = useState(false);
	const change = (next: Partial<Typed>) => {
		onTyped((before) => ({ ...before, ...next }));
		setWrong(false);
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const now = new Date();
		const minutes = minutesOf(typed.amount, typed.unit);
		const until =
			typed.mode === "date"
				? endAt(typed.date, typed.time, now)
				: minutes === undefined
					? undefined
					: endOf({ kind: "after", minutes }, now);
		setWrong(until === undefined);
		if (until === undefined) return;
		action.run(async (context) => {
			await snooze(until, context);
			close();
		});
	};
	return (
		<form className={dialog.form} noValidate onSubmit={submit}>
			<Modes
				label={t("schedule")}
				modes={[
					["date", t("dateAndTime")],
					["duration", t("duration")],
				]}
				onMode={(mode) => change({ mode })}
				value={typed.mode}
			/>
			<div className={dialog.fields}>
				{typed.mode === "date" ? (
					<>
						<label>
							{t("date")}
							<input
								data-thread-snooze-date=""
								min={dateOf(new Date())}
								onChange={(event) => change({ date: event.currentTarget.value })}
								type="date"
								value={typed.date}
							/>
						</label>
						<TimeField onTime={(time) => change({ time })} time={typed.time} />
					</>
				) : (
					<DurationFields amount={typed.amount} label={t("snoozeFor")} onChange={change} unit={typed.unit} />
				)}
			</div>
			<ErrorLine text={wrong ? t(typed.mode === "date" ? "badDate" : "badDuration") : action.error} />
			<div className={dialog.foot}>
				<Button className={dialog.lead} data-thread-snooze-edit="" hierarchy="tertiary" onClick={onOptions} type="button">
					<Icon name="settings" />
					{t("editOptions")}
				</Button>
				<Button hierarchy="secondary" onClick={close} type="button">
					{t("cancel")}
				</Button>
				<Button data-thread-snooze-go="" disabled={action.pending} type="submit">
					{t("snooze")}
				</Button>
			</div>
		</form>
	);
}

/** The times the menu offers, each to remove, and one to add. Every change is kept at once. */
function OptionsForm({ onBack }: { readonly onBack: () => void }) {
	const { t } = useMessages(messages);
	const [options, setOptions] = usePageSlot(SnoozeOptions);
	const [kind, setKind] = useState<Option["kind"]>("after");
	const [duration, setDuration] = useState<{ readonly amount: string; readonly unit: Unit }>({ amount: "30", unit: "minutes" });
	const [day, setDay] = useState<Day>("today");
	const [time, setTime] = useState("12:00");
	const [wrong, setWrong] = useState(false);
	const id = useId();
	const add = (event: FormEvent) => {
		event.preventDefault();
		const minutes = minutesOf(duration.amount, duration.unit);
		const option: Option | undefined =
			kind === "after" ? (minutes === undefined ? undefined : { kind, minutes }) : /^\d{2}:\d{2}$/.test(time) ? { kind, day, time } : undefined;
		setWrong(option === undefined);
		if (option === undefined) return;
		setOptions((before) => (before.some((other) => idOfOption(other) === idOfOption(option)) ? before : [...before, option]));
	};
	const nameOf = (option: Option) =>
		option.kind === "after" ? labelOf(t, option) : t("optionAt", t(option.day === "monday" ? "nextMonday" : option.day), option.time);
	return (
		<form className={dialog.form} noValidate onSubmit={add}>
			{options.length === 0 ? <p className={dialog.none}>{t("noOptions")}</p> : null}
			<ul className={dialog.options}>
				{options.map((option) => (
					<li data-thread-snooze-option={idOfOption(option)} key={idOfOption(option)}>
						<span>{nameOf(option)}</span>
						<IconButton
							aria-label={t("removeOption", nameOf(option))}
							density="compact"
							hierarchy="tertiary"
							onClick={() => setOptions((before) => before.filter((other) => idOfOption(other) !== idOfOption(option)))}
							type="button"
						>
							<CloseIcon />
						</IconButton>
					</li>
				))}
			</ul>
			<Modes
				label={t("schedule")}
				modes={[
					["after", t("addAfter")],
					["at", t("addAt")],
				]}
				onMode={(next) => {
					setKind(next);
					setWrong(false);
				}}
				value={kind}
			/>
			<div className={dialog.fields}>
				{kind === "after" ? (
					<DurationFields {...duration} label={t("duration")} onChange={(next) => setDuration((before) => ({ ...before, ...next }))} />
				) : (
					<>
						<label htmlFor={`${id}-day`}>
							{t("day")}
							<select id={`${id}-day`} onChange={(event) => setDay(event.currentTarget.value as Day)} value={day}>
								<option value="today">{t("today")}</option>
								<option value="tomorrow">{t("tomorrow")}</option>
								<option value="monday">{t("nextMonday")}</option>
							</select>
						</label>
						<TimeField onTime={setTime} time={time} />
					</>
				)}
			</div>
			<ErrorLine text={wrong ? t(kind === "after" ? "badDuration" : "badDate") : undefined} />
			<div className={dialog.foot}>
				<Button
					className={dialog.lead}
					data-thread-snooze-restore=""
					hierarchy="tertiary"
					onClick={() => setOptions(DEFAULTS)}
					type="button"
				>
					{t("restoreOptions")}
				</Button>
				<Button data-thread-snooze-back="" hierarchy="secondary" onClick={onBack} type="button">
					{t("back")}
				</Button>
				<Button data-thread-snooze-add="" type="submit">
					{t("addOption")}
				</Button>
			</div>
		</form>
	);
}

/** One of two ways to say a time. Pressing the chosen one again keeps it. */
function Modes<Mode extends string>({
	label,
	modes,
	value,
	onMode,
}: {
	readonly label: string;
	readonly modes: readonly (readonly [Mode, string])[];
	readonly value: Mode;
	readonly onMode: (mode: Mode) => void;
}) {
	return (
		<SegmentedControl.Root<Mode>
			aria-label={label}
			className={dialog.modes}
			onValueChange={([mode]) => {
				if (mode !== undefined) onMode(mode);
			}}
			value={[value]}
		>
			{modes.map(([mode, name]) => (
				<SegmentedControl.Item data-thread-snooze-mode={mode} key={mode} value={mode}>
					{name}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
	);
}

function TimeField({ time, onTime }: { readonly time: string; readonly onTime: (time: string) => void }) {
	const { t } = useMessages(messages);
	return (
		<label>
			{t("time")}
			<input data-thread-snooze-time="" onChange={(event) => onTime(event.currentTarget.value)} type="time" value={time} />
		</label>
	);
}

function DurationFields({
	amount,
	unit,
	label,
	onChange,
}: {
	readonly amount: string;
	readonly unit: Unit;
	readonly label: string;
	readonly onChange: (next: { readonly amount?: string; readonly unit?: Unit }) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<label>
				{label}
				<input
					data-thread-snooze-amount=""
					inputMode="decimal"
					onChange={(event) => onChange({ amount: event.currentTarget.value })}
					type="text"
					value={amount}
				/>
			</label>
			<label>
				{t("unit")}
				<select data-thread-snooze-unit="" onChange={(event) => onChange({ unit: event.currentTarget.value as Unit })} value={unit}>
					<option value="minutes">{t("minutes")}</option>
					<option value="hours">{t("hours")}</option>
					<option value="days">{t("days")}</option>
				</select>
			</label>
		</>
	);
}

/** How long a snooze still lasts ("3h"), or ∞ for one that ends by hand; its title says when it ends. */
export function TimeLeft({ until }: { readonly until: EpochMs }) {
	const { t, locale } = useMessages(messages);
	const told = useSyncExternalStore(minutes.subscribe, minutes.read, minutes.read);
	// A snooze may be newer than the time last told. Counted from that, "In 1 hour" would round up to two. Each later time
	// counts as it is told, also an earlier one: the device's clock may be put back.
	// biome-ignore lint/correctness/useExhaustiveDependencies: another end is another snooze.
	const first = useMemo(() => ({ told, now: Date.now() }), [until]);
	const now = told === first.told ? first.now : told;
	const forever = until === FOREVER;
	const words = forever ? t("wakesNever") : t("wakesAt", until);
	const { count, unit } = leftOf(until, now);
	return (
		<span className={styles.left} data-thread-left="">
			<Icon name="wake" />
			<span aria-hidden="true">
				{forever ? "∞" : new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(count)}
			</span>
			<span className={styles.said}>{words}</span>
		</span>
	);
}

/** The time, told again every half minute while a card shows how long is left. */
const minutes = (() => {
	const told = new Set<() => void>();
	let now = Date.now();
	let timer: ReturnType<typeof setInterval> | undefined;
	return {
		read: () => now,
		subscribe: (changed: () => void) => {
			told.add(changed);
			if (timer === undefined) {
				now = Date.now();
				timer = setInterval(() => {
					now = Date.now();
					for (const tell of told) tell();
				}, 30_000);
			}
			return () => {
				told.delete(changed);
				if (told.size > 0) return;
				clearInterval(timer);
				timer = undefined;
			};
		},
	};
})();
