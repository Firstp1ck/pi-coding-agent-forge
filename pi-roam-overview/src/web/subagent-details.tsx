// What hovering or focusing a subagent's row tells: its whole name, the model it uses and how its run goes.

import { type EpochMs, NO_TIME, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { useMessages, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { messages } from "../messages.ts";
import styles from "./overview.module.css";

/** As the subagents' bar reads it: busy, or idle before its worker first reported it (starting). */
export const isRunning = (row: SubagentRow) =>
	row.run.kind === "busy" || (row.run.kind === "idle" && row.lastActivityAt === NO_TIME);

export const stateOf = (row: SubagentRow) => (isRunning(row) ? "running" : row.run.kind === "failed" ? "failed" : "ok");

/** Reasons whose detail is another code or a bare count, which says nothing to a person. */
const WORDLESS: readonly string[] = ["orphaned", "turn_limit"];

/** Pi Roam 1.10 exports no words for a failure, so only its own text is shown. */
const failureOf = ({ run }: SubagentRow) =>
	run.kind === "failed" && !WORDLESS.includes(run.reason) ? run.detail || undefined : undefined;

/** Mounted only while the tooltip shows, so a resting card reads and ticks nothing for it. */
export function SubagentDetails({ session, row }: { readonly session: SessionId; readonly row: SubagentRow }) {
	const { t } = useMessages(messages);
	const { run } = row;
	const state = stateOf(row);
	const words = {
		running: t("subagentRunning"),
		failed: failureOf(row) ?? t("subagentFailed"),
		ok: t("subagentDone"),
	};
	return (
		<div className={styles.subagent} data-overview-subagent={row.conversation}>
			<div className={styles.subagentName} dir="auto">
				{row.name}
			</div>
			{row.model === null ? null : <Model choice={row.model} session={session} />}
			<div className={styles.subagentLine} data-state={state}>
				<span className={styles.icon}>
					{state === "running" ? <WorkingMark working /> : <span className={styles.dot} data-state={state} />}
				</span>
				<span className={styles.subagentFact}>{run.kind === "stopped" ? t("subagentStopped") : words[state]}</span>
				{run.kind === "busy" && run.work !== undefined ? (
					<Elapsed from={run.work.startedAt} />
				) : (
					<TimeAgo at={row.lastActivityAt} className={styles.subagentTime} />
				)}
			</div>
		</div>
	);
}

function Model({ session, choice }: { readonly session: SessionId; readonly choice: ModelChoice }) {
	const models = useSessionModels(session, "own");
	const provider = useTargetNames({ things: [choice.provider] }).things.get(choice.provider);
	const offered =
		models.kind === "ready"
			? models.rows
					.find((row) => row.provider === choice.provider)
					?.models.find((info) => info.model === choice.model)
			: undefined;
	const thinks = choice.thinking !== "off" && offered?.reasoning !== false;
	return (
		<div className={styles.subagentLine}>
			<span className={styles.icon}>
				{provider === undefined ? null : <ProviderMark kind={provider.kind} name={provider.name} size="0.875rem" />}
			</span>
			<span className={styles.subagentFact}>
				{offered?.name ?? choice.model}
				{!thinks ? null : (
					<>
						{" · "}
						<span className={styles.thinking}>{choice.thinking}</span>
					</>
				)}
			</span>
		</div>
	);
}

/** Hidden from screen readers, which would read the tooltip again each second. */
function Elapsed({ from }: { readonly from: EpochMs }) {
	const { t } = useMessages(messages);
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	// The worker's clock may be ahead of the page's.
	const seconds = Math.max(0, Math.floor((now - from) / 1000));
	return (
		<span aria-hidden="true" className={styles.subagentTime}>
			{t("elapsed", seconds)}
		</span>
	);
}
