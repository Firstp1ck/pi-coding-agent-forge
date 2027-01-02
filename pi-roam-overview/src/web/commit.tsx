import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useRef, useState } from "react";
import { type CommitModel, latestLuna } from "../commit-draft.ts";
import type { Committed } from "../contract.ts";
import { messages } from "../messages.ts";
import { useCard } from "./context.ts";
import styles from "./overview.module.css";
import { setPrefs, usePrefs } from "./prefs.ts";

const AUTO = "auto";
/** What to say of a commit that was made while its push was not, or may not have been. */
const UNPUSHED = {
	behind: "pushBehind",
	unfetched: "pushUnfetched",
	failed: "commitSavedPushFailed",
	stopped: "commitSavedNotPushed",
	unconfirmed: "commitSavedPushUnconfirmed",
} as const satisfies Record<NonNullable<Committed["unpushed"]>, string>;
const keyOf = (choice: CommitModel) => JSON.stringify([choice.provider, choice.model]);

export function CommitForm({ push, close }: { readonly push: boolean; readonly close: () => void }) {
	const { of, snapshot, overview, location, act, pending, warn } = useCard();
	const { t } = useMessages(messages);
	const { commitModel } = usePrefs();
	// The session's worker asks the model: before there is a session, the person writes the message.
	const drafts = of.kind === "session";
	const models = useSessionModels(drafts ? of.session : undefined, "own");
	const submitting = useRef(false);
	const [generating, setGenerating] = useState(false);
	const [message, setMessage] = useState("");
	const [expected] = useState(() => ({ branch: snapshot.git?.branch ?? "", head: snapshot.git?.head ?? "" }));
	const rows = models.kind === "ready" ? models.rows : [];
	const choices = rows.flatMap(({ provider, models }) => models.map(({ model, name }) => ({ provider, model, name })));
	const auto = latestLuna(rows);
	const autoName = auto && choices.find((each) => keyOf(each) === keyOf(auto))?.name;
	const chosen = commitModel === null ? auto : choices.find((each) => keyOf(each) === keyOf(commitModel));
	const current = snapshot.git;
	const stale = current?.branch !== expected.branch || current?.head !== expected.head;
	const dirty = (current?.dirty.files ?? 0) > 0;
	const canPush = current?.hasRemote && current.branch !== "" && current.behind === 0;
	const blank = message.trim() === "";
	const unavailable = pending || stale || !dirty || (push && !canPush) || (blank && !chosen);
	const verb = t(push ? "commitPush" : "commit");
	const submit = async () => {
		if (unavailable || submitting.current) return;
		submitting.current = true;
		try {
			let unpushed: Committed["unpushed"];
			const ok = await act(async (ctx) => {
				let text = message;
				if (blank && chosen) {
					setGenerating(true);
					const model = { provider: chosen.provider, model: chosen.model };
					text = await overview.draftCommit({ at: location, model, expected }, ctx);
					ctx.abortSignal?.throwIfAborted();
					// Keep the result as a typed message if Git fails, so retrying won't call the model again.
					setMessage(text);
					setGenerating(false);
				}
				unpushed = (await overview.commit({ at: location, message: text, push, expected }, ctx)).unpushed;
			});
			if (!ok) return;
			close();
			if (unpushed !== undefined) warn(t(UNPUSHED[unpushed], true));
		} finally {
			submitting.current = false;
			setGenerating(false);
		}
	};
	return (
		<form
			aria-label={verb}
			className={styles.form}
			onSubmit={(event) => {
				event.preventDefault();
				void submit();
			}}
		>
			{drafts ? (
				<label className={styles.commitField}>
					<span>{t("commitModel")}</span>
					<select
						disabled={pending || models.kind !== "ready"}
						onChange={(event) => {
							const choice = choices.find((each) => keyOf(each) === event.target.value);
							setPrefs({ commitModel: choice ? { provider: choice.provider, model: choice.model } : null });
						}}
						value={commitModel ? keyOf(commitModel) : AUTO}
					>
						<option value={AUTO}>{autoName ? t("commitAutoModel", autoName) : t("commitDefaultModel")}</option>
						{commitModel && !chosen ? (
							<option disabled value={keyOf(commitModel)}>
								{commitModel.model}
							</option>
						) : null}
						{rows.map((row) => (
							<optgroup key={row.provider} label={row.name}>
								{row.models.map(({ model, name }) => {
									const key = keyOf({ provider: row.provider, model });
									return (
										<option key={key} value={key}>
											{name}
										</option>
									);
								})}
							</optgroup>
						))}
					</select>
				</label>
			) : (
				<p className={styles.commitHint}>{t("commitNoSession")}</p>
			)}
			{models.kind === "ready" && !chosen ? (
				<p className={styles.commitHint}>{t(commitModel ? "commitModelUnavailable" : "commitNoLuna")}</p>
			) : null}
			<label className={styles.commitField}>
				<span>{t("commitMessage")}</span>
				<textarea
					disabled={pending}
					maxLength={20_000}
					onChange={(event) => setMessage(event.target.value)}
					placeholder={chosen ? t("commitBlank") : undefined}
					rows={3}
					title={blank && chosen ? t("commitBlankSharing") : undefined}
					value={message}
				/>
			</label>
			{stale && !pending ? <output className={styles.commitHint}>{t("commitBaseChanged")}</output> : null}
			<div className={styles.formActions}>
				<button className={styles.quiet} disabled={pending} onClick={close} type="button">
					{t("cancel")}
				</button>
				<button className={styles.primary} disabled={unavailable} type="submit">
					<span aria-live="polite">{generating ? t("commitGenerating") : verb}</span>
				</button>
			</div>
		</form>
	);
}
