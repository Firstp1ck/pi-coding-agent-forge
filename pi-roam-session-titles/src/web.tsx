import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { defineFacet, nul, type SessionId, union } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	AutoAwesomeIcon,
	ErrorLine,
	Popover,
	plugin,
	useAction,
	useHeld,
	usePageSlot,
	usePopup,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { SuggestTitle, TitleModel } from "./own.ts";
import { sessionTitles } from "./plugin.ts";
import styles from "./title.module.css";
import { defaultTitleModel } from "./title.ts";

const preference = plugin(sessionTitles.name).pageSlot<TitleModel | null>("model", {
	initial: null,
	stored: { version: 1, schema: union([TitleModel, nul()]) },
});
const INFO = ["info"] as const;
const NO_STATE = [] as const;
const AUTO = "auto";
const LABEL = "Generate session title";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "footer", part: sessionTitles.id("title-button"), component: TitleButton });
});

function TitleButton({ where: { session } }: ComposerButtonProps) {
	return session === undefined ? null : <SessionTitleButton key={session} session={session} />;
}

function SessionTitleButton({ session }: { readonly session: SessionId }) {
	const workspace = useWorkspace(session, INFO);
	const popup = usePopup();
	const rename = workspace.kind === "ready" ? workspace.held.can.rename : undefined;
	if (!rename || workspace.kind !== "ready") return null;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<IconButton
						aria-label={LABEL}
						className={styles.trigger}
						title={LABEL}
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<AutoAwesomeIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={6}>
					{/* Keep the composer's mouse-down handler from preventing focus inside the portal. */}
					<Popover.Popup
						aria-label={LABEL}
						className={styles.popup}
						onMouseDown={(event) => event.stopPropagation()}
					>
						{popup.open ? (
							<TitleForm
								session={session}
								current={workspace.held.data.info.name}
								rename={rename}
								close={() => popup.onOpenChange(false)}
							/>
						) : null}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function TitleForm({
	session,
	current,
	rename,
	close,
}: {
	readonly session: SessionId;
	readonly current: string;
	readonly rename: Access<typeof import("@earendil-works/pi-roam/v1").Workspace, "rename">;
	readonly close: () => void;
}) {
	const [selected, setSelected] = usePageSlot(preference);
	const [preview, setPreview] = useState<{ title: string; previous: string }>();
	const generator = useHeld(SuggestTitle, { session }, NO_STATE);
	const modelList = useSessionModels(session, "own");
	const generateAction = useAction(generator.kind === "ready" ? generator.held : undefined);
	const renameAction = useAction(rename);
	const generate = generator.kind === "ready" ? generator.held.can.configure?.generate : undefined;
	const rows = modelList.kind === "ready" ? modelList.rows : [];
	const choices = rows.flatMap((row) =>
		row.models.map(({ model, name }) => ({ provider: row.provider, model, name })),
	);
	const pinned =
		selected && choices.find(({ provider, model }) => selected.provider === provider && selected.model === model);
	const auto = defaultTitleModel(rows);
	const autoName =
		auto && choices.find(({ provider, model }) => auto.provider === provider && auto.model === model)?.name;
	const model = selected === null ? auto : pinned;
	const busy = generateAction.pending || renameAction.pending;
	const stale = preview !== undefined && preview.previous !== current;
	const error = generateAction.error ?? renameAction.error;
	const keyOf = (choice: TitleModel) => JSON.stringify([choice.provider, choice.model]);
	const onGenerate = async () => {
		if (!generate || !model || busy) return;
		setPreview(undefined);
		const result = await generateAction.run((ctx) => generate({ provider: model.provider, model: model.model }, ctx));
		if (result.kind === "done") setPreview({ title: result.value, previous: current });
	};
	const onApply = async () => {
		if (!preview || stale || busy) return;
		const result = await renameAction.run((ctx) => rename.setName({ name: preview.title }, ctx));
		if (result.kind === "done") close();
	};
	return (
		<div className={styles.content}>
			<strong>{LABEL}</strong>
			<Text>
				Send text from across the main conversation to the selected model. Long conversations are shortened. Review
				the title before applying it.
			</Text>
			<label className={styles.field}>
				<span>Title model</span>
				<select
					disabled={busy || modelList.kind !== "ready"}
					value={selected ? keyOf(selected) : AUTO}
					onChange={(event) => {
						const choice = choices.find((item) => keyOf(item) === event.currentTarget.value);
						setSelected(choice ? { provider: choice.provider, model: choice.model } : null);
						setPreview(undefined);
					}}
				>
					<option value={AUTO}>{autoName ? `Latest GPT Luna · ${autoName}` : "Latest GPT Luna"}</option>
					{selected && !pinned ? (
						<option value={keyOf(selected)} disabled>
							{selected.model} (unavailable)
						</option>
					) : null}
					{rows.map((row) => (
						<optgroup key={row.provider} label={row.name}>
							{row.models.map(({ model, name }) => (
								<option key={model} value={keyOf({ provider: row.provider, model })}>
									{name}
								</option>
							))}
						</optgroup>
					))}
				</select>
			</label>
			{modelList.kind === "loading" || generator.kind === "loading" ? (
				<Text role="status">Loading title models…</Text>
			) : null}
			{modelList.kind === "failed" ? <ErrorLine text={modelList.error} /> : null}
			{modelList.kind === "unavailable" ? <ErrorLine text={modelList.why} /> : null}
			{modelList.kind === "ready" && !model ? (
				<Text>
					{selected
						? "Your saved model is unavailable here. Choose another title model."
						: "No GPT Luna is available here. Choose a title model."}
				</Text>
			) : null}
			{generator.kind !== "loading" && !generate ? <Text>Only session editors can generate titles.</Text> : null}
			{error ? <ErrorLine text={error} /> : null}
			{preview ? (
				<output className={styles.preview}>
					<span>Suggested title</span>
					<strong>{preview.title}</strong>
				</output>
			) : null}
			{stale ? (
				<Text>The session was renamed while you were reviewing. Generate a fresh suggestion to continue.</Text>
			) : null}
			<div className={styles.actions}>
				<Button
					density="compact"
					hierarchy={preview ? "secondary" : "primary"}
					disabled={!generate || !model || busy}
					pending={generateAction.pending}
					onClick={() => void onGenerate()}
				>
					{generateAction.pending ? "Generating…" : preview ? "Regenerate" : "Generate"}
				</Button>
				{preview ? (
					<Button
						density="compact"
						disabled={busy || stale || preview.title === current}
						pending={renameAction.pending}
						onClick={() => void onApply()}
					>
						Apply title
					</Button>
				) : null}
			</div>
		</div>
	);
}
