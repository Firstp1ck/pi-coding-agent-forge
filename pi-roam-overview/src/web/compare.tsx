// The picker of what the Changes pane compares with, in place of the base's name in that pane's head. The pane has no
// part to add there. It draws the picker of its conversation (`ConversationPicker`) right above its review, so that one
// is replaced by itself with this beside it, which knows the conversation and finds the head next to it. The Files pane
// draws the same picker and has no such head: nothing shows there.

import type { FacetHost, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import {
	createPortal,
	ErrorLine,
	ExpandMoreIcon,
	type Held,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { ConversationPicker, useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Overview } from "../contract.ts";
import { messages } from "../messages.ts";
import { contributeAround } from "./around.ts";
import { useLoaded } from "./context.ts";
import styles from "./overview.module.css";
import { Menu, MenuItem } from "./ui.tsx";

let picks = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/** Changes with every pick on this page: the card's line counts are against the picked branch too. */
export const useBasePicks = () => useSyncExternalStore(subscribe, () => picks);

export function contributeComparePicker(host: FacetHost<PiRoamPrincipal>): void {
	contributeAround(host, "compare-picker", ConversationPicker, (BuiltIn) => (props) => (
		<>
			<BuiltIn {...props} />
			<InHead conversation={props.value} session={props.session} />
		</>
	));
}

/** The head of the review beside `marker`, and the base's name as it says it (`""`: it found none). */
function headOf(marker: Element | null) {
	const pane = marker?.parentElement?.querySelector<HTMLElement>(":scope > [data-vcs-pane]");
	const branch = pane?.querySelector<HTMLElement>("[data-vcs-branch]");
	if (!pane || !branch) return undefined;
	return { pane, branch, base: branch.querySelector<HTMLElement>(":scope > span + span")?.title ?? "" };
}

function InHead({ session, conversation }: { readonly session: SessionId; readonly conversation: ConversationKey }) {
	const marker = useRef<HTMLTemplateElement>(null);
	const [branch, setBranch] = useState<HTMLElement>();
	const [base, setBase] = useState("");
	const [checkedOut, setCheckedOut] = useState("");
	/** The base just picked: once the pane shows it, the branch's changes come forward, which are what it changes. */
	const awaited = useRef<string>(undefined);
	const look = useCallback(() => {
		const head = headOf(marker.current);
		setBranch(head?.branch);
		setBase(head?.base ?? "");
		setCheckedOut(head?.branch.firstElementChild?.textContent ?? "");
		if (head === undefined || awaited.current !== head.base) return;
		awaited.current = undefined;
		const scope = head.pane.querySelector<HTMLElement>('[data-vcs-scope="branch"]');
		if (scope?.getAttribute("aria-pressed") === "false") scope.click();
	}, []);
	useEffect(() => {
		const around = marker.current?.parentElement;
		if (!around) return;
		look();
		const observer = new MutationObserver(look);
		observer.observe(around, { childList: true, subtree: true, attributes: true, attributeFilter: ["title"] });
		return () => observer.disconnect();
	}, [look]);
	const onPicked = (name: string) => {
		awaited.current = name;
		picks++;
		for (const listener of listeners) listener();
		look();
		headOf(marker.current)?.pane.querySelector<HTMLElement>("[data-vcs-refresh]")?.click();
	};
	return (
		<>
			<template ref={marker} />
			{branch === undefined
				? null
				: createPortal(
						<Picker
							base={base}
							checkedOut={checkedOut}
							conversation={conversation}
							onPicked={onPicked}
							session={session}
						/>,
						branch,
					)}
		</>
	);
}

const NO_READ = [] as const;

function Picker({
	session,
	conversation,
	base,
	checkedOut,
	onPicked,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly checkedOut: string;
	readonly base: string;
	readonly onPicked: (name: string) => void;
}) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	const hold = useHeld(Overview, { workspace: session }, NO_READ);
	// The pane's own words stay until this can act.
	if (hold.kind !== "ready" || where.kind !== "ready" || where.chosen === null) return null;
	const { chosen } = where;
	return (
		<Menu
			className={styles.base}
			label={t("compareWith")}
			trigger={
				<>
					<span className={styles.baseName}>→ {base === "" ? t("chooseBase") : base}</span>
					<ExpandMoreIcon />
				</>
			}
		>
			{(close) => (
				<Bases
					again={`${checkedOut}\n${base}`}
					close={close}
					held={hold.held}
					location={chosen}
					onPicked={onPicked}
				/>
			)}
		</Menu>
	);
}

/** More than this many branches are found by typing. */
const LISTED = 200;

function Bases({
	again,
	held,
	location,
	close,
	onPicked,
}: {
	/** What the pane's head says: an open menu, or one opened again before it was gone, reads anew when that changes. */
	readonly again: string;
	readonly held: Held<typeof Overview>;
	readonly location: Location;
	readonly close: () => void;
	readonly onPicked: (name: string) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [query, setQuery] = useState("");
	const { value, error } = useLoaded(action, "bases", (ctx) => held.plain.bases({ at: location }, ctx), 60_000, again);
	const pick = async (ref: string, name: string) => {
		const result = await action.run((ctx) => held.plain.setBase({ at: location, ref }, ctx));
		if (result.kind !== "done") return;
		close();
		onPicked(name);
	};
	const failure = action.error ?? error;
	if (value === undefined)
		return failure === undefined ? (
			<div className={styles.menuNote}>{t("loading")}</div>
		) : (
			<div className={styles.menuNote}>
				<ErrorLine text={failure} />
			</div>
		);
	if (value.branch === "") return <div className={styles.menuNote}>{t("compareDetached")}</div>;
	const found = value.refs.filter((each) => each.name.toLowerCase().includes(query.trim().toLowerCase()));
	return (
		<>
			<input
				aria-label={t("findBase")}
				className={styles.search}
				data-overview-find-base=""
				onChange={(event) => setQuery(event.target.value)}
				placeholder={t("findBase")}
				value={query}
			/>
			{failure === undefined ? null : (
				<div className={styles.menuNote}>
					<ErrorLine text={failure} />
				</div>
			)}
			<div className={styles.menuList}>
				{query.trim() === "" ? (
					<MenuItem
						checked={value.picked === ""}
						disabled={action.pending}
						hint={value.automatic}
						onPress={() => void pick("", value.automatic)}
					>
						{t("automaticBase")}
					</MenuItem>
				) : null}
				{found.slice(0, LISTED).map((each) => (
					<MenuItem
						checked={each.ref === value.picked}
						disabled={action.pending}
						hint={each.remote ? t("remoteBranch") : undefined}
						key={each.ref}
						onPress={() => void pick(each.ref, each.name)}
					>
						<span title={each.name}>{each.name}</span>
					</MenuItem>
				))}
				{found.length === 0 ? <div className={styles.menuNote}>{t("noBranchFound")}</div> : null}
			</div>
		</>
	);
}
