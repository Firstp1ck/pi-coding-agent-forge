// The card: what it holds for its conversation or its start screen, then the blocks in the person's order, with the menu
// that shows and hides them.

import type { Context, FolderPath, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { LocationChoice, LocationChoiceOrNull } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, type Held, NotAvailable, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMachines } from "@earendil-works/pi-roam/v1/web/environments";
import { useConversationLocation, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type ComponentType,
	type ReactNode,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Overview } from "../contract.ts";
import { messages } from "../messages.ts";
import { useBasePicks } from "./compare.tsx";
import { composeIn } from "./composer.ts";
import { type Card, CardContext, type Of, useLoaded } from "./context.ts";
import { BranchBlock, Changes, GitActions, Repositories } from "./git.tsx";
import styles from "./overview.module.css";
import { ITEMS, type Item, isShown, moved, orderOf, resetPrefs, setPrefs, usePrefs } from "./prefs.ts";
import { ContextWindow, Lineage, MachineLoad, Servers, UsageLimits } from "./session.tsx";
import { MenuItem, Row } from "./ui.tsx";
import { Environment, OpenIn, Scripts, Workspace } from "./workspace.tsx";
import { formKey, useSentWorktree } from "./worktree-form.ts";

const NO_READ = [] as const;

export type CardProps = { readonly session: SessionId; readonly conversation: ConversationKey };

export function OverviewCard({ session, conversation }: CardProps) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	const hold = useHeld(Overview, { workspace: session }, NO_READ);
	if (where.kind === "unavailable" || hold.kind === "unavailable") return <NotAvailable />;
	if (where.kind === "failed") return <ErrorLine text={where.error} />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (where.kind === "loading" || hold.kind === "loading") return <p className={styles.note}>{t("loading")}</p>;
	if (where.chosen === null) return <p className={styles.note}>{t("noLocation")}</p>;
	// Keyed by the place: nothing one folder showed leaks into another.
	return (
		<InSession
			conversation={where.key}
			held={hold.held}
			key={`${where.key}\n${where.chosen.machine}\n${where.chosen.folder}`}
			location={where.chosen}
			session={session}
		/>
	);
}

type Place = { readonly location: Location; readonly held: Held<typeof Overview> };

const RUNS = ["conversations"] as const;

function InSession({ session, conversation, location, held }: CardProps & Place) {
	const agent = useSessionAgent(session, RUNS);
	const working =
		agent.kind === "ready" &&
		agent.held.data.conversations.rows.some((row) => row.conversation === conversation && row.run.kind === "busy");
	const of = useMemo<Of>(() => ({ kind: "session", session, conversation }), [session, conversation]);
	const moveLocation = agent.kind === "ready" ? agent.held.can.configure?.moveLocation : undefined;
	const { machine } = location;
	const move = useMemo<Card["move"]>(
		() => moveLocation && ((folder, ctx) => moveLocation({ conversation, location: { machine, folder } }, ctx)),
		[moveLocation, conversation, machine],
	);
	return <Loaded held={held} location={location} move={move} of={of} working={working} workspace={session} />;
}

export type StartCardProps = {
	/** The place the session will be made in. */
	readonly workspace: WorkspaceId;
	/** Where it will work (`null`: a scratch folder on this device), and how another folder is picked. */
	readonly value: LocationChoiceOrNull;
	readonly onChange: (choice: LocationChoice) => void;
	readonly model: ModelChoice | undefined;
};

/** The card of a start screen: the folder picked there, before there is a session. */
export function StartCard({ workspace, value, onChange, model }: StartCardProps) {
	const { t } = useMessages(messages);
	const hold = useHeld(Overview, { workspace }, NO_READ);
	const of = useMemo<Of>(() => ({ kind: "start", model }), [model]);
	const location = value?.kind === "folder" ? value.location : undefined;
	const machine = location?.machine;
	const place = location && `${workspace}\n${location.machine}\n${location.folder}`;
	// What the start screen shows now: a worktree that took a while to make must not undo a later choice.
	const shown = useRef<string>(undefined);
	useLayoutEffect(() => {
		shown.current = place;
		return () => {
			shown.current = undefined;
		};
	}, [place]);
	const move = useMemo<Card["move"]>(
		() =>
			machine &&
			// Git's own spelling of a folder it just listed or made.
			((folder) => {
				if (shown.current === place)
					onChange({ kind: "folder", location: { machine, folder: folder as FolderPath } });
			}),
		[machine, place, onChange],
	);
	if (location === undefined) return <p className={styles.note}>{t("scratch")}</p>;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind === "loading") return <p className={styles.note}>{t("loading")}</p>;
	return (
		<Loaded
			held={hold.held}
			key={place}
			location={location}
			move={move}
			of={of}
			working={false}
			workspace={workspace}
		/>
	);
}

function Loaded({
	of,
	workspace,
	location,
	held,
	move,
	working,
}: Place & Pick<Card, "of" | "workspace" | "move" | "working">) {
	const { t } = useMessages(messages);
	const overview = held.plain;
	const action = useAction(held);
	const machines = useMachines(workspace);
	const machineName =
		(machines.kind === "ready" ? machines.rows.find((row) => row.machine === location.machine)?.name : undefined) ??
		t("machine");
	const [actions, setActions] = useState(0);
	const [said, setSaid] = useState<string>();
	const generation = `${working}:${actions}:${useBasePicks()}`;
	// While a script runs, its end is looked for often.
	const [running, setRunning] = useState(false);
	const snapshot = useLoaded(
		action,
		"snapshot",
		(ctx) => overview.snapshot({ at: location }, ctx),
		running ? 2000 : working ? 8000 : 20_000,
		generation,
	);
	const [failure, setFailure] = useState<string>();
	const { overlap } = action;
	// Actions overlap: one is out until the last has ended.
	const [out, setOut] = useState(0);
	const pending = (useSentWorktree(formKey({ of, workspace }))?.making ?? false) || out > 0;
	const act = useCallback(
		async (call: (ctx: Context) => Promise<unknown>) => {
			setFailure(undefined);
			setSaid(undefined);
			setOut((count) => count + 1);
			const result = await overlap(call);
			setOut((count) => count - 1);
			setActions((count) => count + 1);
			if (result.kind === "failed") setFailure(result.error);
			return result.kind === "done";
		},
		[overlap],
	);
	const notice = useCallback((text: string) => setSaid(text), []);
	const warn = useCallback((text: string) => setFailure(text), []);
	const value = snapshot.value;
	const runs = value?.runs.some((run) => run.running) === true;
	if (runs !== running) setRunning(runs);
	const card = useMemo<Card | undefined>(
		() =>
			value === undefined
				? undefined
				: {
						of,
						workspace,
						location,
						machineName,
						overview,
						snapshot: value,
						working,
						move,
						act,
						pending,
						notice,
						warn,
						compose: (text) => composeIn(of.kind === "session" ? { workspace, ...of } : { workspace }, text),
						generation,
					},
		[of, workspace, location, machineName, overview, value, working, move, act, pending, notice, warn, generation],
	);
	if (card === undefined)
		return snapshot.error === undefined ? (
			<p className={styles.note}>{t("loading")}</p>
		) : (
			<div className={styles.note}>
				<ErrorLine text={snapshot.error} />
				<button className={styles.quiet} onClick={snapshot.reload} type="button">
					{t("retry")}
				</button>
			</div>
		);
	return (
		<CardContext value={card}>
			<Blocks />
			<div className={styles.foot}>
				{pending ? <p className={styles.note}>{t("loading")}</p> : null}
				{said === undefined ? null : <output className={styles.note}>{said}</output>}
				{(failure ?? snapshot.error) === undefined ? null : (
					<div className={styles.note}>
						<ErrorLine text={failure ?? snapshot.error} />
					</div>
				)}
			</div>
		</CardContext>
	);
}

const BLOCK: Record<Exclude<Item, "changes">, ComponentType> = {
	environment: Environment,
	workspace: Workspace,
	openIn: OpenIn,
	scripts: Scripts,
	branch: BranchBlock,
	git: GitActions,
	repositories: Repositories,
	servers: Servers,
	lineage: Lineage,
	usage: UsageLimits,
	context: ContextWindow,
	load: MachineLoad,
};

/** Neighbors of one group share a section; every other block is a section of its own. */
const GROUP: Partial<Record<Item, string>> = {
	environment: "workspace",
	workspace: "workspace",
	openIn: "workspace",
	scripts: "workspace",
	branch: "vcs",
	git: "vcs",
};

const LABEL = {
	environment: "itemEnvironment",
	workspace: "itemWorkspace",
	openIn: "itemOpenIn",
	scripts: "itemScripts",
	branch: "itemBranch",
	git: "itemGit",
	changes: "itemChanges",
	repositories: "itemRepositories",
	servers: "itemServers",
	lineage: "itemLineage",
	usage: "itemUsage",
	context: "itemContext",
	load: "itemLoad",
} as const satisfies Record<Item, string>;

function Blocks() {
	const { t } = useMessages(messages);
	const prefs = usePrefs();
	const [menu, setMenu] = useState<{ x: number; y: number }>();
	const [dragged, setDragged] = useState<Item>();
	const blocks = useRef<HTMLDivElement>(null);
	/** The block moved by keyboard: in another section it is mounted anew, and its grip takes the focus again. */
	const movedByKey = useRef<Item>(undefined);
	useLayoutEffect(() => {
		if (movedByKey.current === undefined) return;
		blocks.current?.querySelector<HTMLElement>(`[data-overview-block="${movedByKey.current}"] > button`)?.focus();
		movedByKey.current = undefined;
	});
	const order = orderOf(prefs);
	const shown = order.filter(
		(item) => isShown(prefs, item) || (item === "git" && isShown(prefs, "changes")),
	) as (keyof typeof BLOCK)[];
	const sections: (keyof typeof BLOCK)[][] = [];
	for (const item of shown) {
		const last = sections.at(-1);
		if (last !== undefined && GROUP[item] !== undefined && GROUP[last[0]!] === GROUP[item]) last.push(item);
		else sections.push([item]);
	}
	const move = (item: Item, to: number) => setPrefs({ order: moved(order, item, to) });
	const block = (item: keyof typeof BLOCK): ReactNode => {
		const Block = BLOCK[item];
		return (
			// biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the grip moves blocks by keyboard too.
			<div
				className={styles.block}
				data-drop={dragged !== undefined && dragged !== item ? "" : undefined}
				data-overview-block={item}
				key={item}
				onDragOver={(event) => {
					if (dragged !== undefined) event.preventDefault();
				}}
				onDrop={(event) => {
					event.preventDefault();
					if (dragged !== undefined) move(dragged, order.indexOf(item));
					setDragged(undefined);
				}}
			>
				<button
					aria-label={t("move", t(LABEL[item]))}
					className={styles.grip}
					draggable
					onDragEnd={() => setDragged(undefined)}
					onDragStart={(event) => {
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData("text/plain", item);
						setDragged(item);
					}}
					onKeyDown={(event) => {
						if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
						event.preventDefault();
						const at = shown.indexOf(item) + (event.key === "ArrowUp" ? -1 : 1);
						const other = shown[at];
						if (other === undefined) return;
						movedByKey.current = item;
						move(item, order.indexOf(other));
					}}
					type="button"
				>
					⠿
				</button>
				{item === "git" ? (
					<>
						{isShown(prefs, "git") ? <Block /> : null}
						{isShown(prefs, "changes") ? <Changes /> : null}
					</>
				) : (
					<Block />
				)}
			</div>
		);
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the context menu is also reached by the button below.
		<div
			onContextMenu={(event) => {
				if ((event.target as Element).closest("input, textarea, a, pre")) return;
				event.preventDefault();
				const box = event.currentTarget.getBoundingClientRect();
				setMenu({ x: event.clientX - box.left, y: event.clientY - box.top });
			}}
			className={styles.blocks}
			ref={blocks}
		>
			{sections.map((section) => (
				<section className={styles.section} key={section[0]}>
					{section.map(block)}
				</section>
			))}
			{shown.length === 0 ? (
				<section className={styles.section}>
					<Row onPress={() => setMenu({ x: 8, y: 8 })}>{t("choose")}</Row>
				</section>
			) : null}
			{menu === undefined ? null : <ItemsMenu at={menu} onClose={() => setMenu(undefined)} />}
		</div>
	);
}

function ItemsMenu({ at, onClose }: { readonly at: { x: number; y: number }; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const prefs = usePrefs();
	useEffect(() => {
		const close = (event: Event) => {
			if (
				event instanceof KeyboardEvent
					? event.key !== "Escape"
					: (event.target as Element).closest("[data-overview-items]")
			)
				return;
			onClose();
		};
		document.addEventListener("pointerdown", close);
		document.addEventListener("keydown", close);
		return () => {
			document.removeEventListener("pointerdown", close);
			document.removeEventListener("keydown", close);
		};
	}, [onClose]);
	return (
		<div
			className={styles.items}
			data-overview-items=""
			style={{ insetBlockStart: at.y, insetInlineStart: Math.min(at.x, 80) }}
		>
			<div className={styles.menuTitle}>{t("show")}</div>
			{ITEMS.map((item) => (
				<MenuItem
					checked={isShown(prefs, item)}
					key={item}
					onPress={() => setPrefs({ shown: { ...prefs.shown, [item]: !isShown(prefs, item) } })}
				>
					{t(LABEL[item])}
				</MenuItem>
			))}
			<MenuItem onPress={resetPrefs}>{t("reset")}</MenuItem>
		</div>
	);
}
