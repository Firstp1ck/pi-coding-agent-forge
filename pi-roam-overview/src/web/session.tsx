// The session's own blocks: dev servers, lineage, usage limits, the context window and the machine's load.

import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	AutoAwesomeIcon,
	ChevronRightIcon,
	DockToRightIcon,
	ExpandMoreIcon,
	PublicIcon,
	SmartToyIcon,
	StopCircleIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { SubagentPane } from "@earendil-works/pi-roam/v1/web/subagents";
import { useOpenConversation, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { runningWindows } from "@firstpick/pi-utils/usage-limits/windows";
import { useState } from "react";
import type { CommitModel } from "../commit-draft.ts";
import type { Usage, UsageProvider, UsageWindow } from "../contract.ts";
import { messages } from "../messages.ts";
import { type Loaded, type Of, useCard, useLoaded } from "./context.ts";
import styles from "./overview.module.css";
import { setPrefs, usePrefs } from "./prefs.ts";
import { isRunning, SubagentDetails, stateOf } from "./subagent-details.tsx";
import { useContextTokens } from "./tokens.ts";
import { Gauge, Meter, Row, type Tone } from "./ui.tsx";

export function Servers() {
	const { snapshot, overview, location, act, generation } = useCard();
	const { t } = useMessages(messages);
	const action = useAction();
	const found = useLoaded(
		action,
		snapshot.platform === "posix" ? `${location.machine}\n${location.folder}` : undefined,
		(ctx) => overview.servers({ at: location }, ctx),
		// A script just started may be about to listen.
		snapshot.runs.some((run) => run.running) ? 3000 : 10_000,
		generation,
	);
	const servers = found.value ?? [];
	if (servers.length === 0) return null;
	// The port answers on the machine: a page opened on it can follow it there.
	const local = snapshot.thisDevice && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
	return (
		<>
			<div className={styles.heading}>{t("servers")}</div>
			{servers.map((server) => (
				<div className={styles.split} key={server.port}>
					<Row
						icon={<PublicIcon />}
						label={local ? t("openServer", server.port) : `${server.command}\n${t("remoteServer")}`}
						onPress={
							local ? () => window.open(`http://localhost:${server.port}`, "_blank", "noreferrer") : undefined
						}
					>
						:{server.port} <span className={styles.versus}>{server.command}</span>
					</Row>
					<button
						aria-label={t("stopServer", server.port)}
						className={styles.splitMore}
						onClick={() => void act((ctx) => overview.stopServer({ at: location, pid: server.pid }, ctx))}
						title={t("stopServer", server.port)}
						type="button"
					>
						<StopCircleIcon />
					</button>
				</div>
			))}
		</>
	);
}

const SUBAGENTS = ["subagents", "archivedSubagents"] as const;

type InSession = Extract<Of, { kind: "session" }>;

export function Lineage() {
	const { of } = useCard();
	return of.kind === "session" ? <Subagents {...of} /> : null;
}

function Subagents({ session }: InSession) {
	const { t } = useMessages(messages);
	const agent = useSessionAgent(session, SUBAGENTS);
	const open = useOpenConversation();
	const side = useSessionSide();
	const [expanded, setExpanded] = useState(false);
	if (agent.kind !== "ready") return null;
	const { subagents, archivedSubagents } = agent.held.data;
	const all = [...subagents.rows, ...archivedSubagents.rows].sort((a, b) => b.lastActivityAt - a.lastActivityAt);
	if (all.length === 0) return null;
	const running = all.filter(isRunning);
	const previous = all.filter((row) => !isRunning(row));
	const latest = running[0] ?? all[0];
	const line = (row: SubagentRow) => (
		<Row
			icon={<span className={styles.dot} data-state={stateOf(row)} />}
			key={row.conversation}
			onPress={open === undefined ? undefined : () => open(row.conversation)}
			tooltip={<SubagentDetails row={row} session={session} />}
			tooltipSide="inline-start"
			trailing={
				<span className={styles.hint}>
					{isRunning(row) ? t("running") : row.run.kind === "failed" ? t("failedRun") : null}
					{row.forked ? ` ${t("fork")}` : null}
				</span>
			}
		>
			{row.name}
		</Row>
	);
	return (
		<>
			<div className={styles.heading}>
				<span>{running.length > 0 ? t("lineageRunning", running.length) : t("lineage")}</span>
				{side === undefined || latest === undefined ? null : (
					<button
						aria-label={t("openPanel")}
						className={styles.small}
						onClick={() => side.open(SubagentPane, latest.conversation)}
						title={t("openPanel")}
						type="button"
					>
						<DockToRightIcon />
					</button>
				)}
			</div>
			{running.map(line)}
			{previous.length === 0 ? null : (
				<Row
					icon={<SmartToyIcon />}
					onPress={() => setExpanded(!expanded)}
					trailing={
						<span className={styles.count}>
							{previous.length}
							{expanded ? <ExpandMoreIcon /> : <ChevronRightIcon />}
						</span>
					}
				>
					{t("previousAgents")}
				</Row>
			)}
			{expanded ? <div className={styles.list}>{previous.map(line)}</div> : null}
		</>
	);
}

const CHOICE = ["settings", "model"] as const;

/** What Pi Roam names the provider of a Google AI plan's models. Gemini models by key have no limits to show. */
const GOOGLE_PLAN_NAME = "Google AI Ultra plan";

/** The conversation's model, and its context window and plan once the session's models are read. */
function useModel({ session, conversation }: InSession) {
	const agent = useSessionAgent(session, CHOICE);
	const models = useSessionModels(session, "own");
	const choice =
		agent.kind === "ready"
			? (agent.held.data.settings.rows.find((row) => row.conversation === conversation)?.model ??
				agent.held.data.model)
			: null;
	const offered = models.kind === "ready" ? models.rows.find((row) => row.provider === choice?.provider) : undefined;
	const window = offered?.models.find((info) => info.model === choice?.model)?.contextWindow;
	const plan: CommitModel | undefined =
		choice && offered?.providerName === GOOGLE_PLAN_NAME
			? { provider: choice.provider, model: choice.model as ModelId }
			: undefined;
	return { model: choice?.model, window, plan };
}

export function providerOf(model: string | undefined): UsageProvider | undefined {
	if (model === undefined) return undefined;
	if (/claude/i.test(model)) return "claude";
	return /gpt|codex|^o\d/i.test(model) ? "codex" : undefined;
}

export function UsageLimits() {
	const { of } = useCard();
	return of.kind === "session" ? <SessionUsage {...of} /> : <ModelUsage model={of.model?.model} />;
}

function SessionUsage(of: InSession) {
	const { model, plan } = useModel(of);
	// One plan whatever its model: another one is no other usage.
	if (plan !== undefined) return <ProviderUsage key={plan.provider} plan={plan} provider="google" />;
	return <ModelUsage model={model} />;
}

function ModelUsage({ model }: { readonly model: string | undefined }) {
	const provider = providerOf(model);
	return provider === undefined ? null : <ProviderUsage key={provider} provider={provider} />;
}

/** How often the limits are looked at, and how often while that fails and the next try is near, in ms. */
const USAGE_EVERY = 60_000;
const USAGE_RETRY = 15_000;
/** From what age on the card tells from when its numbers are. */
const USAGE_OLD = 15 * 60_000;

/** Each one's name, and the program whose sign-in on the machine is used. */
const NAMES = {
	claude: { name: "Claude", program: "Claude Code" },
	codex: { name: "Codex", program: "Codex" },
	google: { name: "Google AI", program: undefined },
} as const satisfies Record<UsageProvider, { name: string; program: string | undefined }>;

function ProviderUsage({ provider, plan }: { readonly provider: UsageProvider; readonly plan?: CommitModel }) {
	const { overview, location, act, generation } = useCard();
	const { t } = useMessages(messages);
	const action = useAction();
	const { foldedUsage } = usePrefs();
	const [every, setEvery] = useState(USAGE_EVERY);
	const [answers, setAnswers] = useState(0);
	const { name, program } = NAMES[provider];
	const whose = plan === undefined ? { provider } : { provider, model: plan };
	const read = useLoaded(
		action,
		// The numbers go at once when the person stops it, whatever the next read brings.
		`${location.machine}\n${plan?.provider ?? provider}\n${answers}`,
		(ctx) => overview.usage({ at: location, ...whose }, ctx),
		every,
		generation,
	);
	const allow = async (on: boolean) => {
		if (await act((ctx) => overview.allowUsage({ at: location, ...whose, on }, ctx))) setAnswers((now) => now + 1);
	};
	const value = read.value;
	// While a read fails the server decides when it asks again, so looking more often costs its provider nothing.
	const next = value === undefined || value.kind === "off" || read.error !== undefined ? undefined : value.next;
	const failing = value?.kind === "unavailable" || failureOf(read) !== undefined;
	const near = next === undefined || next - Date.now() < USAGE_EVERY;
	const wanted = failing && near ? USAGE_RETRY : USAGE_EVERY;
	if (every !== wanted) setEvery(wanted);
	if (value === undefined) return null;
	if (value.kind === "off")
		return (
			<div className={styles.usageAsk}>
				<Row icon={<AutoAwesomeIcon />} muted>
					{name}
				</Row>
				<p>
					{program === undefined ? t("usageAskPlan") : `${t("usageAsk", program)} ${t("usageRenews", program)}`}
				</p>
				<button className={styles.quiet} onClick={() => void allow(true)} type="button">
					{t("allow")}
				</button>
			</div>
		);
	const failure = failureOf(read);
	const ready = value.kind === "ready" ? value : undefined;
	const windows =
		ready === undefined
			? []
			: failure === undefined
				? ready.windows
				: runningWindows(ready.windows, ready.at, Date.now());
	const why = value.kind === "unavailable" ? value.why : failure;
	const again = next === undefined ? "" : ` ${t("usageNext", momentOf(next))}`;
	const shown = ready !== undefined && windows.length > 0 ? ready : undefined;
	const note =
		why === undefined ? undefined : shown ? `${t("usageAsOf", momentOf(shown.at), why)}${again}` : `${why}.${again}`;
	const from = shown && Date.now() - shown.at >= USAGE_OLD ? momentOf(shown.at) : undefined;
	return (
		<>
			<button
				aria-expanded={!foldedUsage}
				className={styles.row}
				onClick={() => setPrefs({ foldedUsage: !foldedUsage })}
				title={note}
				type="button"
			>
				<span className={styles.icon} data-brand={provider}>
					<AutoAwesomeIcon />
				</span>
				<span className={styles.label}>{name}</span>
				{foldedUsage || from !== undefined ? (
					<span className={styles.hint}>
						{[foldedUsage ? windows.map((each) => `${leftOf(each)}%`).join("  ") : "", from ?? ""]
							.filter((each) => each !== "")
							.join(" · ")}
					</span>
				) : null}
				<ExpandMoreIcon className={styles.chevron} />
			</button>
			{foldedUsage || windows.length === 0 ? null : (
				<div className={styles.meters}>
					{windows.map((each) => (
						<Window key={each.id} window={each} />
					))}
				</div>
			)}
			{foldedUsage || why === undefined || shown ? null : (
				<p className={styles.note}>{next === undefined ? why : `${t("usageAway")}${again}`}</p>
			)}
			{foldedUsage ? null : (
				<button className={styles.tiny} onClick={() => void allow(false)} type="button">
					{t(program === undefined ? "usageOffPlan" : "usageOff")}
				</button>
			)}
		</>
	);
}

/** Why the last read brought no new numbers: the server's word, or that the server or the machine wasn't reached. */
const failureOf = ({ value, error }: Loaded<Usage>) => error ?? (value?.kind === "ready" ? value.failed : undefined);

/** A time, with its day unless that is today. */
function momentOf(at: number): string {
	const today = new Date(at).toDateString() === new Date().toDateString();
	return new Intl.DateTimeFormat(undefined, {
		...(today ? {} : { weekday: "short" }),
		hour: "2-digit",
		minute: "2-digit",
	}).format(at);
}

const leftOf = (window: UsageWindow) => Math.round(Math.max(0, Math.min(100, 100 - window.used)));

/** How much of a window's time is left (0 to 100), none without its end and length. */
export function timeLeft(window: Pick<UsageWindow, "resetsAt" | "seconds">, now: number): number | undefined {
	if (window.resetsAt <= now || window.seconds <= 0) return undefined;
	return Math.min(100, Math.round((window.resetsAt - now) / (window.seconds * 10)));
}

export function toneOf(left: number, pace: number | undefined): Tone {
	if (left <= 10) return "negative";
	// Spending faster than the window passes would run out before it ends.
	return left <= 20 || (pace !== undefined && left < pace - 10) ? "warning" : undefined;
}

function Window({ window }: { readonly window: UsageWindow }) {
	const { t } = useMessages(messages);
	const left = leftOf(window);
	const pace = timeLeft(window, Date.now());
	const resets =
		window.resetsAt > 0
			? t(
					"resets",
					new Intl.DateTimeFormat(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(
						window.resetsAt,
					),
				)
			: "";
	return (
		<Meter
			label={window.label}
			percent={left}
			tick={pace}
			title={`${t("left", left)}. ${resets}`}
			tone={toneOf(left, pace)}
			value={`${left}%`}
			wide={window.kind === "model"}
		/>
	);
}

/** Durable's default room kept for the answer: compaction comes when less is left. */
const RESERVE = 16_384;

export function ContextWindow() {
	const { of } = useCard();
	return of.kind === "session" ? <Tokens {...of} /> : null;
}

function Tokens(of: InSession) {
	const { t } = useMessages(messages);
	const { window } = useModel(of);
	const used = useContextTokens(of.session, of.conversation);
	if (used === undefined) return null;
	const share = window === undefined ? undefined : Math.min(100, (used / window) * 100);
	const threshold = window === undefined ? undefined : Math.max(0, window - RESERVE);
	return (
		<Gauge
			label={t("context")}
			percent={share}
			{...(window === undefined || threshold === undefined ? {} : { tick: (threshold / window) * 100 })}
			title={
				window === undefined || threshold === undefined
					? tokens(used)
					: `${t("contextDetail", used.toLocaleString(), window.toLocaleString())}. ${t("compactsAt", tokens(threshold))}`
			}
			tone={share === undefined || share < 80 ? undefined : share < 90 ? "warning" : "negative"}
			value={window === undefined ? tokens(used) : `${tokens(used)} / ${tokens(window)}`}
		/>
	);
}

export function tokens(count: number): string {
	if (count >= 1_000_000) return `${+(count / 1_000_000).toFixed(1)}m`;
	return count >= 1000 ? `${Math.round(count / 1000)}k` : String(count);
}

const bytes = (count: number) => `${(count / 1024 ** 3).toFixed(count < 10 * 1024 ** 3 ? 1 : 0)} GB`;

export function MachineLoad() {
	const { overview, location } = useCard();
	const { t } = useMessages(messages);
	const action = useAction();
	const read = useLoaded(action, location.machine, (ctx) => overview.load({ at: location }, ctx), 5000);
	const load = read.value;
	if (load?.kind !== "ready") return null;
	const gauge = (label: string, percent: number, value: string) => (
		<Gauge
			label={label}
			percent={percent}
			tone={percent >= 95 ? "negative" : percent >= 85 ? "warning" : undefined}
			value={value}
		/>
	);
	return (
		<>
			{gauge(t("cpu"), load.cpu, `${load.cpu}%`)}
			{gauge(
				t("memory"),
				(100 * load.memoryUsed) / load.memoryTotal,
				`${bytes(load.memoryUsed)} / ${bytes(load.memoryTotal)}`,
			)}
			{gauge(
				t("disk"),
				(100 * load.diskUsed) / load.diskTotal,
				`${bytes(load.diskUsed)} / ${bytes(load.diskTotal)}`,
			)}
		</>
	);
}
