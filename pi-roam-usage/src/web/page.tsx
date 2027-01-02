// The page, a modal route over whatever shows: its bar (which machines, which programs, of which time, what of it) and
// the view below. On a phone it takes the whole window.

import { Button, IconButton, Modal, SegmentedControl } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	CheckIcon,
	CloseIcon,
	ErrorLine,
	ExpandMoreIcon,
	Menu,
	NotAvailable,
	plugin,
	RefreshIcon,
	usePageSlot,
	usePopup,
	useThings,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { CommandScopeProvider, type ModalRouteProps, useOverlayCommandScope } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { RANGES, SOURCES, type Source } from "../own.ts";
import { HistoryView } from "./history.tsx";
import { LimitsView } from "./limits.tsx";
import { type Trouble, useHistories, useLimits } from "./read.ts";
import { TABS, type UsageRoute } from "./route.ts";
import { summaryOf } from "./summary.ts";
import styles from "./usage.module.css";
import { NAMES, useWords, type Words } from "./words.ts";

const INFO = ["info"] as const;
const ALL = "all";

/**
 * The machines chosen: `""` this device, `all`, or one by its id. This device first, as asking another connects to it.
 */
const Chosen = plugin("firstpick.usage").pageSlot<string>("machines", {
	initial: "",
	stored: { version: 1, parse: (value) => (typeof value === "string" ? value : undefined) },
});

export function UsageModal({ route, close }: ModalRouteProps<UsageRoute>) {
	const scope = useOverlayCommandScope();
	const title = useRef<HTMLHeadingElement>(null);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const words = useWords();
	const { t } = words;
	return (
		<Modal.Root onOpenChange={(open) => (open ? undefined : close())} open>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
				<Modal.Viewport className={styles.viewport}>
					<Modal.Popup className={styles.modal} data-usage="" initialFocus={title} ref={scope.ref}>
						<CommandScopeProvider scope={scope}>
							{pi.kind === "ready" && pi.held.data.info.present ? (
								<Shown
									pi={pi.held.data.info.workspace}
									route={route}
									title={<Title at={title} words={words} />}
									words={words}
								/>
							) : (
								<>
									<header className={styles.header}>
										<Title at={title} words={words} />
										<Close label={t("close")} />
									</header>
									<div className={styles.body}>
										{pi.kind === "loading" ? null : pi.kind === "failed" ? (
											<ErrorLine text={pi.error} />
										) : (
											<NotAvailable />
										)}
									</div>
								</>
							)}
						</CommandScopeProvider>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

function Title({ at, words }: { readonly at: React.Ref<HTMLHeadingElement>; readonly words: Words }) {
	return (
		<Modal.Title className={styles.title} ref={at} tabIndex={-1}>
			{words.t("title")}
		</Modal.Title>
	);
}

function Close({ label }: { readonly label: string }) {
	return (
		<Modal.Close render={<IconButton aria-label={label} data-usage-close="" hierarchy="tertiary" />}>
			<CloseIcon />
		</Modal.Close>
	);
}

function Shown({
	pi,
	route,
	title,
	words,
}: {
	readonly pi: WorkspaceId;
	readonly route: ViewRoute<UsageRoute>;
	readonly title: ReactNode;
	readonly words: Words;
}) {
	const { t } = words;
	const { tab, range } = route.value;
	const [chosen, choose] = usePageSlot(Chosen);
	const [only, setOnly] = useState<Source>();
	const listed = useMachines(pi);
	const devices = useThings(pi, { kind: ThisDevice });
	const own = devices.kind === "ready" ? devices.rows[0]?.thing : undefined;
	const usable = useMemo(
		() => (listed.kind === "ready" ? listed.rows.filter(({ access }) => access === "use") : []),
		[listed],
	);
	const one =
		usable.find(({ machine }) => machine === chosen) ?? usable.find(({ machine }) => machine === own) ?? usable[0];
	const all = chosen === ALL && usable.length > 1;
	const settled = listed.kind === "ready" && devices.kind !== "loading";
	const joined = !settled ? "" : (all ? usable.map(({ machine }) => machine) : one ? [one.machine] : []).join("\n");
	const machines = useMemo(() => (joined === "" ? [] : (joined.split("\n") as MachineId[])), [joined]);
	const nameOf = (machine: MachineId) => usable.find((row) => row.machine === machine)?.name ?? "";

	const history = useHistories(machines, tab === "limits" ? undefined : range);
	const limits = useLimits(pi, machines, tab === "limits");
	const summary = useMemo(() => summaryOf([...history.reports.values()], only), [history.reports, only]);
	const reading = tab !== "limits" && machines.length > 0 ? history.reading : undefined;
	// Numbers of another choice keep their place, unseen, until those of this one are there.
	const stale = tab !== "limits" && history.reports.size > 0 && history.stale;
	return (
		<>
			<header className={styles.header}>
				<div className={styles.crumbs}>
					{title}
					<Choice
						all={usable.length > 1 ? t("allEnvironments") : undefined}
						chosen={all ? undefined : one?.machine}
						label={t("environments")}
						onChoose={(machine) => choose(machine ?? ALL)}
						options={usable.map(({ machine, name }) => ({ value: machine, name }))}
					/>
					<Choice
						all={t("allProviders")}
						chosen={only}
						label={t("providers")}
						onChoose={setOnly}
						options={SOURCES.map((source) => ({ value: source, name: NAMES[source] }))}
					/>
				</div>
				<div className={styles.controls}>
					{tab === "limits" ? null : (
						<SegmentedControl.Root
							aria-label={t("range")}
							density="compact"
							onValueChange={([value]) => {
								if (value !== undefined) route.replace({ tab, range: value });
							}}
							value={[range]}
						>
							{RANGES.map((each) => (
								<SegmentedControl.Item key={each} value={each}>
									{t(each)}
								</SegmentedControl.Item>
							))}
						</SegmentedControl.Root>
					)}
					<SegmentedControl.Root
						aria-label={t("view")}
						density="compact"
						onValueChange={([value]) => {
							if (value !== undefined) route.replace({ tab: value, range });
						}}
						value={[tab]}
					>
						{TABS.map((each) => (
							<SegmentedControl.Item key={each} value={each}>
								{t(each)}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
				</div>
				<div className={styles.ends}>
					<IconButton
						aria-label={t("refresh")}
						data-usage-refresh=""
						disabled={reading !== undefined}
						hierarchy="tertiary"
						onClick={tab === "limits" ? limits.refresh : history.refresh}
					>
						<RefreshIcon />
					</IconButton>
					<Close label={t("close")} />
				</div>
			</header>
			<div aria-busy={reading !== undefined} className={styles.body} data-usage-view={tab}>
				<div className={styles.column} data-stale={stale ? "" : undefined}>
					{listed.kind === "failed" ? <ErrorLine text={listed.error} /> : null}
					{listed.kind === "unavailable" ? <NotAvailable /> : null}
					{settled && machines.length === 0 && (tab !== "limits" || !limits.hasPlans) ? (
						<p className={styles.note}>{t("noEnvironment")}</p>
					) : null}
					{tab === "limits" ? (
						machines.length === 0 && !limits.hasPlans ? null : (
							<LimitsView limits={limits} nameOf={all ? nameOf : undefined} only={only} words={words} />
						)
					) : (
						<>
							{reading === undefined ? null : (
								<Reading first={history.reports.size === 0 || stale} {...reading} words={words} />
							)}
							{machines.map((machine) => {
								const trouble = history.troubles.get(machine);
								const again = history.reports.size > 0 && history.missing.includes(machine);
								if (trouble === undefined && !again) return null;
								const line = trouble === undefined ? t("reading") : said(trouble, words);
								return (
									<div className={styles.note} data-usage-trouble="" key={machine} role="alert">
										<span>{all ? t("at", nameOf(machine), line) : line}</span>
										<Button density="compact" disabled={again} hierarchy="tertiary" onClick={history.refresh}>
											{t("retry")}
										</Button>
									</div>
								);
							})}
							{history.reports.size === 0 ? null : (
								<>
									<HistoryView of={tab} range={history.of ?? range} summary={summary} words={words} />
									<Notes summary={summary} words={words} />
								</>
							)}
						</>
					)}
				</div>
			</div>
		</>
	);
}

function said(trouble: Trouble, { t }: Words): string {
	return trouble === "node" ? t("noNode") : trouble === "failed" ? t("readFailed") : trouble.words || t("unreachable");
}

/** What the numbers leave out. */
function Notes({ summary, words }: { readonly summary: ReturnType<typeof summaryOf>; readonly words: Words }) {
	const { t } = words;
	return (
		<>
			{!summary.priced ? <p className={styles.note}>{t("noPrices")}</p> : null}
			{summary.priced && summary.unpriced > 0 ? (
				<p className={styles.note}>{t("unpriced", words.tokens(summary.unpriced))}</p>
			) : null}
			{summary.failed.map(({ source, files }) => (
				<p className={styles.note} key={source}>
					{t("failedFiles", files, NAMES[source])}
				</p>
			))}
		</>
	);
}

/** From this many bytes on, how far it is says something. */
const LONG = 200_000_000;

function Reading({
	done,
	total,
	first,
	words,
}: {
	readonly done: number;
	readonly total: number;
	readonly first: boolean;
	readonly words: Words;
}) {
	const { t, gigabytes } = words;
	// A short one is over before it could be read.
	if (total < LONG && !first) return null;
	const label = total < LONG ? t("reading") : t("readingOf", gigabytes(done), gigabytes(total));
	return (
		<div className={styles.reading} data-usage-reading="">
			<output>{label}</output>
			<div
				aria-label={t("reading")}
				aria-valuemax={total || 1}
				aria-valuemin={0}
				aria-valuenow={done}
				className={styles.progress}
				role="progressbar"
			>
				<i style={{ inlineSize: `${total === 0 ? 0 : (done / total) * 100}%` }} />
			</div>
			{first && total >= LONG ? <p className={styles.quiet}>{t("firstRead")}</p> : null}
		</div>
	);
}

/** A crumb with a menu: all, or one of the options. */
function Choice<T extends string>({
	label,
	all,
	options,
	chosen,
	onChoose,
}: {
	readonly label: string;
	/** Left out: there is nothing to choose from. */
	readonly all: string | undefined;
	readonly options: readonly { readonly value: T; readonly name: string }[];
	readonly chosen: T | undefined;
	readonly onChoose: (value: T | undefined) => void;
}) {
	const popup = usePopup();
	const name = options.find(({ value }) => value === chosen)?.name ?? all;
	if (name === undefined) return null;
	if (all === undefined)
		return (
			<span className={styles.crumb}>
				<span className={styles.crumbName}>{name}</span>
			</span>
		);
	const row = (value: T | undefined, words: string) => (
		<Menu.Item
			endAdornment={value === chosen ? <CheckIcon /> : null}
			key={value ?? ""}
			onClick={() => onChoose(value)}
		>
			{words}
		</Menu.Item>
	);
	return (
		<span className={styles.crumb}>
			<Menu.Root popup={popup}>
				<Menu.Trigger aria-label={`${label}: ${name}`} className={styles.choice}>
					<span className={styles.crumbName}>{name}</span>
					<ExpandMoreIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="start" className={styles.over} sideOffset={4}>
						<Menu.Popup>
							{row(undefined, all)}
							{options.map((option) => row(option.value, option.name))}
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</span>
	);
}
