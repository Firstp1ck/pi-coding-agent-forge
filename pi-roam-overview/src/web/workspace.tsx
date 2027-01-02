// The card's first blocks: the machine, the checkout or worktree, "Open in <editor>" and the project scripts.

import type { TerminalId } from "@earendil-works/pi-roam/v1/terminals";
import {
	AddIcon,
	CloseSmallIcon,
	ComputerIcon,
	EditIcon,
	ExpandMoreIcon,
	FolderIcon,
	OpenInNewIcon,
	StopCircleIcon,
	TerminalIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TerminalsPane } from "@earendil-works/pi-roam/v1/web/terminals";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import type { Run, Script } from "../contract.ts";
import { messages } from "../messages.ts";
import { useCard, useLoaded } from "./context.ts";
import styles from "./overview.module.css";
import { InlineForm, Menu, MenuItem, Row, SplitRow } from "./ui.tsx";
import { formKey, tellWorktree, useSentWorktree } from "./worktree-form.ts";

export function Environment() {
	const { machineName, location, snapshot } = useCard();
	return (
		<Row icon={<ComputerIcon />} label={`${machineName} · ${location.folder}`} muted>
			{snapshot.hostname || machineName}
		</Row>
	);
}

export function Workspace() {
	const card = useCard();
	const { snapshot, overview, location, act, move, working, pending, of } = card;
	const { t } = useMessages(messages);
	const [adding, setAdding] = useState(false);
	const key = formKey(card);
	const sent = useSentWorktree(key);
	const making = sent?.making === true;
	const { git } = snapshot;
	const current = git?.worktrees.find((tree) => tree.current);
	const name = current === undefined ? baseName(location.folder) : current.main ? t("checkout") : current.name;
	if (git === null || move === undefined)
		return (
			<Row icon={<FolderIcon />} label={location.folder} muted>
				{name}
			</Row>
		);
	return (
		<>
			<SplitRow
				icon={<FolderIcon />}
				label={`${t("worktree")}: ${name} (${current?.path ?? location.folder})`}
				menu={(close) => (
					<>
						<div className={styles.menuTitle}>{t("worktrees")}</div>
						{git.worktrees.map((tree) => (
							<MenuItem
								checked={tree.current}
								// A start screen keeps the folder picked last; a session would be moved on from it.
								disabled={working || (making && of.kind === "session")}
								hint={tree.branch}
								key={tree.path}
								onPress={() => {
									close();
									if (!tree.current) void act(async (ctx) => move(tree.path, ctx));
								}}
							>
								{tree.main ? t("checkout") : tree.name}
							</MenuItem>
						))}
						<MenuItem
							disabled={working || making || git.head === ""}
							onPress={() => {
								close();
								setAdding(true);
							}}
						>
							{t("newWorktree")}…
						</MenuItem>
					</>
				)}
				menuLabel={t("worktrees")}
			>
				{name}
			</SplitRow>
			{adding || sent !== undefined ? (
				<InlineForm
					cancel={t("cancel")}
					fields={[{ name: "branch", label: t("branchName"), value: sent?.branch ?? "", required: true }]}
					onCancel={() => {
						setAdding(false);
						tellWorktree(key, undefined);
					}}
					onSubmit={({ branch = "" }) => {
						void act(async (ctx) => {
							tellWorktree(key, { branch, making: true });
							let made: { readonly folder: string };
							try {
								made = await overview.addWorktree({ at: location, branch: branch.trim() }, ctx);
							} catch (error) {
								tellWorktree(key, { branch, making: false });
								throw error;
							}
							// The form goes with the move, not before: one opened in between would go with it too.
							try {
								await move(made.folder, ctx);
							} finally {
								setAdding(false);
								tellWorktree(key, undefined);
							}
						});
					}}
					pending={pending}
					submit={t(making ? "creatingWorktree" : "createWorktree")}
				/>
			) : null}
		</>
	);
}

const baseName = (path: string) => path.split(/[/\\]/).filter(Boolean).at(-1) ?? path;

const EDITOR_KEY = "firstpick.overview.editor";

export function OpenIn() {
	const { snapshot, overview, location, act } = useCard();
	const { t } = useMessages(messages);
	const [preferred, setPreferred] = useState(() => localStorage.getItem(EDITOR_KEY));
	const editor = snapshot.editors.find((each) => each.id === preferred) ?? snapshot.editors[0];
	if (editor === undefined) return null;
	const open = (id: string) => act((ctx) => overview.openIn({ at: location, editor: id }, ctx));
	return (
		<SplitRow
			icon={<OpenInNewIcon />}
			menu={(close) =>
				snapshot.editors.map((each) => (
					<MenuItem
						checked={each.id === editor.id}
						key={each.id}
						onPress={() => {
							close();
							localStorage.setItem(EDITOR_KEY, each.id);
							setPreferred(each.id);
							void open(each.id);
						}}
					>
						{each.label}
					</MenuItem>
				))
			}
			menuLabel={t("chooseEditor")}
			onPress={() => void open(editor.id)}
		>
			{t("openIn", editor.label)}
		</SplitRow>
	);
}

export function Scripts() {
	const { snapshot, overview, location, act, notice, pending } = useCard();
	const { t } = useMessages(messages);
	const [editing, setEditing] = useState<Pick<Script, "id" | "name" | "command">>();
	const { scripts, runs, platform } = snapshot;
	const side = useSessionSide();
	if (platform === "windows") return null;
	const run = async ({ name, command }: Script) => {
		let terminal: TerminalId | undefined;
		const ran = await act(async (ctx) => {
			terminal = (await overview.runScript({ at: location, name, command }, ctx)).terminal;
		});
		if (!ran || terminal === undefined) return;
		if (side === undefined) notice(t("inTerminal", name));
		else side.open(TerminalsPane, terminal);
	};
	const save = ({ id, name, command }: Pick<Script, "id" | "name" | "command">) =>
		act((ctx) => overview.saveScript({ at: location, id, name, command }, ctx));
	const saved = scripts.filter((script) => script.source === "saved");
	const offered = scripts.filter((script) => script.source !== "saved");
	const add = () => setEditing({ id: "", name: "", command: "" });
	const list = (close: () => void) => (
		<>
			{saved.map((script) => (
				<div className={styles.menuLine} key={script.id}>
					<MenuItem
						onPress={() => {
							close();
							void run(script);
						}}
					>
						<span title={script.command}>{script.name}</span>
					</MenuItem>
					<button
						aria-label={`${t("edit")} ${script.name}`}
						className={styles.small}
						onClick={() => {
							close();
							setEditing(script);
						}}
						type="button"
					>
						<EditIcon />
					</button>
					<button
						aria-label={`${t("remove")} ${script.name}`}
						className={styles.small}
						onClick={() => void act((ctx) => overview.removeScript({ at: location, id: script.id }, ctx))}
						type="button"
					>
						<CloseSmallIcon />
					</button>
				</div>
			))}
			{["t3.json", "package.json"].map((source) => {
				const mine = offered.filter((script) => script.source === source);
				if (mine.length === 0) return null;
				return (
					<div key={source}>
						<div className={styles.menuTitle}>{t("imported", source)}</div>
						{mine.map((script) => (
							<div className={styles.menuLine} key={script.name}>
								<MenuItem
									onPress={() => {
										close();
										void run(script);
									}}
								>
									<span title={script.command}>{script.name}</span>
								</MenuItem>
								<button
									aria-label={`${t("save")} ${script.name}`}
									className={styles.small}
									onClick={() => void save(script)}
									title={t("save")}
									type="button"
								>
									<AddIcon />
								</button>
							</div>
						))}
					</div>
				);
			})}
			<MenuItem
				onPress={() => {
					close();
					add();
				}}
			>
				{t("addScript")}
			</MenuItem>
		</>
	);
	const primary = saved[0];
	return (
		<>
			{primary !== undefined ? (
				<SplitRow
					icon={<TerminalIcon />}
					label={primary.command}
					menu={list}
					menuLabel={t("scripts")}
					onPress={() => void run(primary)}
				>
					{t("run", primary.name)}
				</SplitRow>
			) : offered.length > 0 ? (
				<div className={styles.split}>
					<Row icon={<AddIcon />} onPress={add}>
						{t("addScript")}
					</Row>
					<Menu className={styles.splitMore} label={t("scripts")} trigger={<ExpandMoreIcon />}>
						{list}
					</Menu>
				</div>
			) : (
				<Row icon={<AddIcon />} onPress={add}>
					{t("addScript")}
				</Row>
			)}
			{editing === undefined ? null : (
				<InlineForm
					cancel={t("cancel")}
					fields={[
						{ name: "name", label: t("scriptName"), value: editing.name, required: true },
						{ name: "command", label: t("scriptCommand"), value: editing.command, required: true },
					]}
					key={editing.id}
					onCancel={() => setEditing(undefined)}
					pending={pending}
					onSubmit={({ name = "", command = "" }) => {
						void save({ id: editing.id, name: name.trim(), command }).then((ok) => {
							if (ok) setEditing(undefined);
						});
					}}
					submit={t("save")}
				/>
			)}
			{runs.slice(0, 5).map((each) => (
				<ScriptRun key={each.run} run={each} />
			))}
		</>
	);
}

/** A script that runs or ran in the background, where no terminal was to be had. */
function ScriptRun({ run }: { readonly run: Run }) {
	const { overview, location, act, generation } = useCard();
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const action = useAction();
	const log = useLoaded(
		action,
		open ? run.run : undefined,
		(ctx) => overview.runLog({ at: location, run: run.run }, ctx),
		run.running ? 2000 : 60_000,
		`${generation}:${run.running}`,
	);
	return (
		<div className={styles.run} data-overview-run="">
			<div className={styles.runHead}>
				<span className={styles.dot} data-state={run.running ? "running" : run.exit === 0 ? "ok" : "failed"} />
				<span className={styles.label} title={run.command}>
					{run.name}
				</span>
				<span className={styles.hint}>{run.running ? t("running") : t("exited", run.exit)}</span>
				<button aria-expanded={open} className={styles.quiet} onClick={() => setOpen(!open)} type="button">
					{t("log")}
				</button>
				{run.running ? (
					<button
						aria-label={`${t("stop")} ${run.name}`}
						className={styles.small}
						onClick={() => void act((ctx) => overview.stopRun({ at: location, run: run.run }, ctx))}
						title={t("stop")}
						type="button"
					>
						<StopCircleIcon />
					</button>
				) : (
					<button
						aria-label={`${t("remove")} ${run.name}`}
						className={styles.small}
						onClick={() => void act((ctx) => overview.forgetRun({ at: location, run: run.run }, ctx))}
						title={t("remove")}
						type="button"
					>
						<CloseSmallIcon />
					</button>
				)}
			</div>
			{open ? <pre className={styles.log}>{log.error ?? (log.value?.output || t("emptyLog"))}</pre> : null}
		</div>
	);
}
