// "Open a surface": what the right panel shows while nothing is open in it, and a view to open from any "+", a phone's
// too. A row opens its view and closes this one;
// a row that can't says why. While it shows, a row's letter opens it wherever the focus is but in a text field.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { NO_TIME } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	ErrorLine,
	ExpandMoreIcon,
	FolderIcon,
	ForumIcon,
	LinkIcon,
	PublicIcon,
	SmartToyIcon,
	TerminalIcon,
	useAction,
	useHeld,
	useHost,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import { FilesPane } from "@earendil-works/pi-roam/v1/web/files";
import { isTextField } from "@earendil-works/pi-roam/v1/web/kit";
import { usePaneShown } from "@earendil-works/pi-roam/v1/web/layout";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { SubagentPane } from "@earendil-works/pi-roam/v1/web/subagents";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { type SidePartProps, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { type ReactNode, useEffect, useEffectEvent, useRef } from "react";
import { messages } from "../messages.ts";
import { SideChats } from "../side-chats.ts";
import { approve } from "./approved.ts";
import { BrowserPane } from "./browser.tsx";
import { useFacts } from "./facts.ts";
import { ChangesIcon, PullRequestIcon } from "./icons.tsx";
import { isLoopback } from "./local-url.ts";
import styles from "./overview.module.css";
import { LAUNCHER, useArea } from "./panels.ts";
import { Menu, MenuItem } from "./ui.tsx";

type Choice = { readonly key: string; readonly label: string; readonly open: () => void };

type Surface = {
	readonly id: string;
	readonly key: string;
	readonly icon: ReactNode;
	readonly label: string;
	/** Why it can't be opened now; `undefined`: it can. */
	readonly why: string | undefined;
	readonly open: () => void;
	/** More to choose from, behind a chevron. */
	readonly choices?: readonly Choice[];
};

const READ = ["subagents", "conversations"] as const;
const NO_READ = [] as const;
const WANTS = { pullRequest: true } as const;

/** Where a plain letter belongs to what has the focus, or something lies over the page. */
const KEEPS_KEYS = '[role="tree"], [role="listbox"], [role="grid"], [role="application"], canvas, iframe';
const OVER = '[role="dialog"], [role="alertdialog"], [role="menu"], [data-overview-menu], [data-overview-items]';

export function Surfaces({ session, conversation }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const { surfaces, error, pending, area } = useSurfaces(session, conversation);
	const list = useRef<HTMLDivElement>(null);
	const shown = usePaneShown();

	// Opened by the panel's button or its key, it takes the focus unless the person is writing.
	useEffect(() => {
		if (!isTextField(document.activeElement)) list.current?.focus({ preventScroll: true });
	}, []);

	const pressed = useEffectEvent((event: KeyboardEvent) => {
		if (!shown || pending || event.defaultPrevented || event.isComposing || event.repeat) return;
		if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
		const at = event.composedPath()[0];
		if (at instanceof Element && (isTextField(at) || at.closest(KEEPS_KEYS) !== null || !isOurs(at))) return;
		const surface = surfaces.find((each) => each.why === undefined && each.key === event.key.toUpperCase());
		if (surface === undefined || document.querySelector(OVER) !== null) return;
		event.preventDefault();
		surface.open();
	});
	useEffect(() => {
		const listen = (event: KeyboardEvent) => pressed(event);
		window.addEventListener("keydown", listen);
		return () => window.removeEventListener("keydown", listen);
	}, []);

	/** A page may show several sessions: a letter pressed in another one's area is not for this launcher. */
	const isOurs = (at: Element) =>
		area?.current?.contains(at) === true ||
		(at.closest("[data-pane-layout]") === null && document.querySelectorAll("[data-overview-surfaces]").length === 1);
	const step = (by: 1 | -1) => {
		const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-surface]") ?? [])];
		const at = rows.indexOf(document.activeElement as HTMLElement);
		rows[at === -1 ? (by === 1 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length]?.focus();
	};
	return (
		<div className={styles.launcher}>
			{/* biome-ignore lint/a11y/useSemanticElements: a list of actions with keys of its own, no form's fieldset. */}
			<div
				aria-label={t("openSurface")}
				className={styles.launcherList}
				data-overview-surfaces=""
				onKeyDown={(event) => {
					if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
					event.preventDefault();
					step(event.key === "ArrowDown" ? 1 : -1);
				}}
				ref={list}
				role="group"
				tabIndex={-1}
			>
				<h3 className={styles.launcherTitle}>{t("openSurface")}</h3>
				{surfaces.map((surface) => (
					<div className={styles.surface} key={surface.id}>
						<button
							aria-disabled={surface.why === undefined && !pending ? undefined : true}
							aria-keyshortcuts={surface.key}
							className={styles.surfaceOpen}
							data-surface={surface.id}
							onClick={() => {
								if (surface.why === undefined && !pending) surface.open();
							}}
							title={surface.why}
							type="button"
						>
							<span className={styles.icon}>{surface.icon}</span>
							<span className={styles.label}>{surface.label}</span>
							{/* The tooltip, for who comes by key: it is the button's description already. */}
							{surface.why === undefined ? null : (
								<span aria-hidden="true" className={styles.why}>
									{surface.why}
								</span>
							)}
							<kbd className={styles.key}>{surface.key}</kbd>
						</button>
						{surface.why !== undefined || (surface.choices?.length ?? 0) === 0 ? null : (
							<Menu
								className={styles.surfaceMore}
								label={t("choicesOf", surface.label)}
								trigger={<ExpandMoreIcon />}
							>
								{(close) =>
									surface.choices?.map((choice) => (
										<MenuItem
											key={choice.key}
											onPress={() => {
												close();
												choice.open();
											}}
										>
											{choice.label}
										</MenuItem>
									))
								}
							</Menu>
						)}
					</div>
				))}
				{error === undefined ? null : <ErrorLine text={error} />}
			</div>
		</div>
	);
}

function useSurfaces(session: SessionId, conversation: ConversationKey) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const tabs = useSessionTabs();
	const controls = useArea(side?.area)?.controls;
	const host = useHost();
	const shown = usePaneShown();
	const here = useRef(false);
	useEffect(() => {
		here.current = shown;
		return () => {
			here.current = false;
		};
	}, [shown]);
	/** Without a pane grid (a phone) nothing else closes the tab, and only once it is left: closing it is a move too. */
	const picked = useRef<typeof tabs>(undefined);
	useEffect(() => () => picked.current?.close([LAUNCHER]), []);
	const agent = useSessionAgent(session, READ);
	const hold = useHeld(SideChats, { session }, NO_READ);
	const can = hold.kind === "ready" ? hold.held.can : undefined;
	const opener = can?.send === undefined ? undefined : can.configure;
	const action = useAction(opener);
	const { nowhere, git, pullRequest, servers, error } = useFacts(session, conversation, WANTS);
	const pr = pullRequest?.kind === "found" ? pullRequest.pr : undefined;
	const noPr = nowhere
		? t("noLocation")
		: pullRequest?.kind === "unavailable"
			? pullRequest.why
			: pullRequest?.kind === "none"
				? t("pullRequestNone")
				: (error ?? t("loading"));

	const data = agent.kind === "ready" ? agent.held.data : undefined;
	const subagents = [...(data?.subagents.rows ?? [])].sort((a, b) => b.lastActivityAt - a.lastActivityAt);
	const things = tabs?.things.kind === "ready" ? tabs.things.rows : [];
	const started = data?.conversations.rows.some(
		(row) => row.conversation === conversation && row.lastActivityAt !== NO_TIME,
	);

	const leaving = (open: () => void) => () => {
		if (controls === undefined) picked.current = tabs;
		else controls.leaveLauncher();
		open();
	};
	const openThing = (thing: (typeof things)[number]) => leaving(() => side?.open(thing.thing));
	const openSubagent = (row: (typeof subagents)[number]) => leaving(() => side?.open(SubagentPane, row.conversation));
	const sideChat = () =>
		void action.run(async (ctx) => {
			const made = await opener!.open({ conversation, name: t("sideChat") }, ctx);
			// Hidden, closed or covered meanwhile, the panel stays so: the chat is listed with the subagents.
			if (!here.current) return;
			leaving(() => side?.open(SubagentPane, made.conversation))();
		});

	const surfaces: readonly Surface[] = [
		{
			id: "browser",
			key: "B",
			icon: <PublicIcon />,
			label: t("browser"),
			why: isLoopback(window.location.hostname) ? undefined : t("browserRemote"),
			open: leaving(() => side?.open(BrowserPane)),
			choices: servers.map((server) => ({
				key: String(server.port),
				label: `:${server.port} ${server.command}`,
				open: leaving(() => side?.open(BrowserPane, approve(host, `http://localhost:${server.port}/`))),
			})),
		},
		{
			id: "terminal",
			key: "T",
			icon: <TerminalIcon />,
			label: t("terminal"),
			why: undefined,
			open: leaving(() => side?.open(TerminalsPane)),
		},
		{
			id: "files",
			key: "F",
			icon: <FolderIcon />,
			label: t("files"),
			why: undefined,
			open: leaving(() => side?.open(FilesPane)),
		},
		{
			id: "diff",
			key: "D",
			icon: <ChangesIcon />,
			label: t("changes"),
			why: nowhere ? t("noLocation") : git === false ? t("diffNoGit") : undefined,
			open: leaving(() => side?.open(ChangesPaneToken, conversation)),
		},
		{
			id: "pullRequest",
			key: "P",
			icon: <PullRequestIcon />,
			label: t("pullRequest"),
			why: pr === undefined ? noPr : undefined,
			// GitHub lets no other page show it: a tab of the browser's own.
			open: () => window.open(pr!.url, "_blank", "noreferrer"),
		},
		{
			id: "linked",
			key: "L",
			icon: <LinkIcon />,
			label: t("linkedItems"),
			why: things.length === 0 ? t("linkedNone") : undefined,
			open: () => openThing(things[0]!)(),
			choices:
				things.length < 2
					? []
					: things.map((each) => ({ key: each.thing, label: each.name, open: openThing(each) })),
		},
		{
			id: "subagents",
			key: "A",
			icon: <SmartToyIcon />,
			label: t("subagents"),
			why: subagents.length === 0 ? t("subagentsNone") : undefined,
			open: () => openSubagent(subagents[0]!)(),
			choices:
				subagents.length < 2
					? []
					: subagents.map((row) => ({ key: row.conversation, label: row.name, open: openSubagent(row) })),
		},
		{
			id: "sideChat",
			key: "S",
			icon: <ForumIcon />,
			label: t("sideChat"),
			why: started !== true ? t("sideChatFirst") : opener === undefined ? t("sideChatNeeds") : undefined,
			open: sideChat,
		},
	];
	return { surfaces, error: action.error, pending: action.pending, area: tabs?.area };
}
