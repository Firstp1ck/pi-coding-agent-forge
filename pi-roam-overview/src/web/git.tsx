// The version control blocks: the branch with its picker, the pull request with what to do about it, the git actions,
// the changes (opening the Changes pane) and the other repositories.

import {
	CallSplitIcon,
	CheckIcon,
	DescriptionIcon,
	ErrorIcon,
	FolderIcon,
	MoveUpIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useState } from "react";
import { CHANGE_KINDS, type ChangeBreakdown, type PullRequest, type Totals } from "../contract.ts";
import { messages } from "../messages.ts";
import { CommitForm } from "./commit.tsx";
import { useCard, useLoaded } from "./context.ts";
import styles from "./overview.module.css";
import { Diff, InlineForm, MenuItem, Row, SplitRow } from "./ui.tsx";

export function BranchBlock() {
	const { snapshot, overview, location, act, working } = useCard();
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const { git } = snapshot;
	if (git === null) return null;
	const found = git.branches.filter((branch) => branch.name.toLowerCase().includes(query.toLowerCase()));
	const fresh = query.trim();
	const name = git.branch === "" ? t("detached", git.head) : git.branch;
	return (
		<>
			<SplitRow
				icon={<CallSplitIcon />}
				label={`${t("findBranch")}: ${name}`}
				menu={(close) => (
					<>
						<input
							aria-label={t("findBranch")}
							className={styles.search}
							onChange={(event) => setQuery(event.target.value)}
							placeholder={t("findBranch")}
							value={query}
						/>
						{working ? <div className={styles.menuNote}>{t("busyBranch")}</div> : null}
						<div className={styles.menuList}>
							{found.map((branch) => (
								<MenuItem
									checked={branch.current}
									hint={branch.remote ? t("remoteBranch") : undefined}
									key={branch.name}
									onPress={() => {
										close();
										setQuery("");
										if (branch.current) return;
										void act((ctx) =>
											overview.checkout({ at: location, branch: branch.name, remote: branch.remote }, ctx),
										);
									}}
								>
									{branch.name}
								</MenuItem>
							))}
							{fresh !== "" && !git.branches.some((branch) => branch.name === fresh) ? (
								<MenuItem
									onPress={() => {
										close();
										setQuery("");
										void act((ctx) => overview.createBranch({ at: location, branch: fresh }, ctx));
									}}
								>
									{t("createBranch", fresh)}
								</MenuItem>
							) : null}
						</div>
					</>
				)}
				menuLabel={t("findBranch")}
			>
				{name}
			</SplitRow>
			{git.hasRemote && git.branch !== "" ? <PullRequestRow key={git.branch} /> : null}
		</>
	);
}

/** The pull request of the branch checked out, read every minute. */
export function usePullRequest() {
	const { snapshot, overview, location, generation } = useCard();
	const action = useAction();
	const git = snapshot.git;
	return useLoaded(
		action,
		git?.hasRemote && git.branch !== "" ? `${location.machine}\n${location.folder}\n${git.branch}` : undefined,
		(ctx) => overview.pullRequest({ at: location }, ctx),
		60_000,
		generation,
	);
}

function PullRequestRow() {
	const { overview, location, act, compose, notice, pending } = useCard();
	const { t } = useMessages(messages);
	const read = usePullRequest();
	const [merging, setMerging] = useState(false);
	const value = read.value;
	if (value === undefined || value.kind === "none") return null;
	if (value.kind === "unavailable")
		return (
			<Row icon={<CallSplitIcon />} label={value.why} muted>
				{t("pullRequest")}: {value.why}
			</Row>
		);
	const { pr } = value;
	const handOver = (text: string) => notice(compose(text) ? t("addedToComposer") : t("noComposer"));
	const action = actionOf(pr);
	const press = {
		resolve: () => handOver(t("resolvePrompt", pr.number, pr.url, pr.head, pr.base)),
		fix: () => handOver(t("fixPrompt", pr.number, pr.url, pr.checks.failing.join(", "))),
		ready: () => void act((ctx) => overview.markReady({ at: location, number: pr.number }, ctx)),
		merge: () => setMerging(true),
	};
	return (
		<div className={styles.pr} data-overview-pr={pr.number}>
			<a className={styles.prLink} href={pr.url} rel="noreferrer" target="_blank">
				<span className={styles.icon} data-state={pr.draft ? "draft" : pr.state}>
					<CallSplitIcon />
				</span>
				<span className={styles.prTitle}>{pr.title}</span>
			</a>
			<div className={styles.prMeta}>
				<span>#{pr.number}</span>
				{pr.draft ? <span>{t("draft")}</span> : null}
				{pr.state === "merged" ? <span>{t("merged")}</span> : null}
				{pr.state === "closed" ? <span>{t("closed")}</span> : null}
				{pr.state === "open" ? <Checks pr={pr} /> : null}
				{pr.conflicting && pr.state === "open" ? <span className={styles.bad}>{t("conflicts")}</span> : null}
				{action === undefined ? null : (
					<button
						className={styles.prAction}
						data-bad={action === "fix" || action === "resolve" ? "" : undefined}
						disabled={pending}
						onClick={press[action]}
						type="button"
					>
						{t(action)}
					</button>
				)}
			</div>
			{merging ? (
				<div className={styles.form}>
					<span>{t("mergeHow", pr.number, pr.base)}</span>
					<div className={styles.formActions}>
						<button className={styles.quiet} onClick={() => setMerging(false)} type="button">
							{t("cancel")}
						</button>
						{(["merge", "rebase", "squash"] as const).map((how) => (
							<button
								className={how === "squash" ? styles.primary : styles.quiet}
								key={how}
								onClick={() => {
									setMerging(false);
									void act((ctx) => overview.merge({ at: location, number: pr.number, how }, ctx));
								}}
								type="button"
							>
								{how === "merge" ? t("mergeCommit") : t(how)}
							</button>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}

/** The one thing to do about an open pull request. */
export function actionOf(pr: PullRequest): "resolve" | "ready" | "fix" | "merge" | undefined {
	if (pr.state !== "open") return undefined;
	if (pr.conflicting) return "resolve";
	if (pr.checks.failed > 0) return "fix";
	if (pr.draft) return "ready";
	return pr.checks.pending === 0 ? "merge" : undefined;
}

function Checks({ pr }: { readonly pr: PullRequest }) {
	const { t } = useMessages(messages);
	const { failed, pending, passed, failing } = pr.checks;
	if (failed > 0)
		return (
			<span className={styles.bad} title={failing.join("\n")}>
				<ErrorIcon /> {t("checksFailed", failed)}
			</span>
		);
	if (pending > 0) return <span className={styles.waiting}>○ {t("checksPending", pending)}</span>;
	if (passed === 0) return null;
	return (
		<span className={styles.good}>
			<CheckIcon /> {t("checksPassed", passed)}
		</span>
	);
}

type Do = "commit" | "commitPush" | "push" | "pull" | "createPr";

export function GitActions() {
	const { snapshot, overview, location, act, pending } = useCard();
	const { t } = useMessages(messages);
	const pr = usePullRequest().value;
	const [form, setForm] = useState<"commit" | "commitPush" | "createPr">();
	const [draft, setDraft] = useState(false);
	const { git } = snapshot;
	if (git === null)
		return (
			<Row icon={<CallSplitIcon />} onPress={() => void act((ctx) => overview.init({ at: location }, ctx))}>
				{t("initGit")}
			</Row>
		);
	const dirty = git.dirty.files > 0;
	const onBranch = git.branch !== "";
	const unpublished = git.upstream === "";
	const can: Record<Do, boolean> = {
		commit: dirty,
		commitPush: dirty && git.hasRemote && onBranch && git.behind === 0,
		push: git.hasRemote && onBranch && git.head !== "" && (unpublished || git.ahead > 0) && git.behind === 0,
		pull: !unpublished && git.behind > 0,
		createPr:
			git.hasRemote && onBranch && pr?.kind === "none" && !dirty && `origin/${git.branch}` !== git.defaultBranch,
	};
	const next: Do | undefined = (["pull", "commitPush", "commit", "push", "createPr"] as const).find(
		(each) => can[each],
	);
	const label: Record<Do, string> = {
		commit: t("commit"),
		commitPush: t("commitPush"),
		push: git.ahead > 0 ? t("pushCount", git.ahead) : t("push"),
		pull: git.behind > 0 ? t("pullCount", git.behind) : t("pull"),
		createPr: t("createPr"),
	};
	const start = (what: Do) => {
		if (what === "push") void act((ctx) => overview.push({ at: location }, ctx));
		else if (what === "pull") void act((ctx) => overview.pull({ at: location }, ctx));
		else setForm(what);
	};
	return (
		<>
			<SplitRow
				icon={next === "push" || next === "pull" ? <MoveUpIcon /> : <CallSplitIcon />}
				label={next === undefined ? t("nothingToDo") : label[next]}
				menu={(close) =>
					(["commitPush", "commit", "push", "pull", "createPr"] as const).map((each) => (
						<MenuItem
							disabled={!can[each] || pending}
							key={each}
							onPress={() => {
								close();
								start(each);
							}}
						>
							{label[each]}
						</MenuItem>
					))
				}
				menuLabel={t("moreActions")}
				muted={next === undefined}
				onPress={() => {
					if (next !== undefined && !pending) start(next);
				}}
			>
				{next === undefined ? t("nothingToDo") : label[next]}
			</SplitRow>
			{form === "commit" || form === "commitPush" ? (
				<CommitForm close={() => setForm(undefined)} key={form} push={form === "commitPush"} />
			) : null}
			{form === "createPr" ? (
				<InlineForm
					cancel={t("cancel")}
					extra={
						<label className={styles.option}>
							<input checked={draft} onChange={(event) => setDraft(event.target.checked)} type="checkbox" />
							{t("draftPr")}
						</label>
					}
					fields={[{ name: "title", label: t("prTitle") }]}
					onCancel={() => setForm(undefined)}
					onSubmit={({ title = "" }) => {
						setForm(undefined);
						void act((ctx) => overview.createPr({ at: location, title: title.trim(), draft }, ctx));
					}}
					submit={t("createPr")}
				/>
			) : null}
		</>
	);
}

export function Changes() {
	const { snapshot, of } = useCard();
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const { git } = snapshot;
	if (git === null) return null;
	const { name, totals, breakdown } = git.base;
	return (
		<Row
			icon={<DescriptionIcon />}
			onPress={
				side === undefined || of.kind === "start" ? undefined : () => side.open(ChangesPaneToken, of.conversation)
			}
			tooltip={breakdown === undefined ? undefined : <ChangeLines breakdown={breakdown} totals={totals} />}
			trailing={<Diff additions={totals.additions} deletions={totals.deletions} />}
		>
			{t("changes")}
			{name === "" ? null : <span className={styles.versus}> {t("versus", name)}</span>}
		</Row>
	);
}

function ChangeLines({ breakdown, totals }: { readonly breakdown: ChangeBreakdown; readonly totals: Totals }) {
	const { t } = useMessages(messages);
	const labels = {
		code: t("changeCode"),
		tests: t("changeTests"),
		generated: t("changeGenerated"),
		docs: t("changeDocs"),
	};
	return (
		<div className={styles.changeLines} data-overview-change-lines="">
			{CHANGE_KINDS.map((kind) => (
				<div className={styles.changeLine} key={kind}>
					<span>{labels[kind]}</span>
					<Diff {...breakdown[kind]} />
				</div>
			))}
			<div className={styles.changeLine} data-total="">
				<span>{t("changeTotal")}</span>
				<Diff additions={totals.additions} deletions={totals.deletions} />
			</div>
		</div>
	);
}

export function Repositories() {
	const { snapshot } = useCard();
	const { t } = useMessages(messages);
	if (snapshot.repositories.length === 0) return null;
	return (
		<>
			<div className={styles.heading}>{t("repositories")}</div>
			{snapshot.repositories.map((repository) => (
				<Row
					icon={<FolderIcon />}
					key={repository.path}
					label={`${repository.path} · ${repository.branch}`}
					trailing={<Diff additions={repository.totals.additions} deletions={repository.totals.deletions} />}
				>
					{repository.name}
					<span className={styles.versus}> {repository.branch}</span>
				</Row>
			))}
		</>
	);
}
