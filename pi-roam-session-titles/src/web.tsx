import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { defineFacet, type MessageData, nul, type SessionId, Translations, union } from "@earendil-works/pi-roam/v1";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
	type Access,
	AutoAwesomeIcon,
	ErrorLine,
	messageOf,
	Popover,
	plugin,
	useAction,
	useHeld,
	useMessages,
	useMessageText,
	usePageSlot,
	usePopup,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import { SuggestTitle, TitleModel } from "./own.ts";
import { sessionTitles } from "./plugin.ts";
import styles from "./title.module.css";
import { defaultTitleModel } from "./title.ts";

const preference = plugin(sessionTitles.name).pageSlot<TitleModel | null>("model", {
	initial: null,
	stored: { version: 1, schema: union([TitleModel, nul()]) },
});
/** What a request uses: the picker, the chat and the conversation may all move on before it answers. */
type Sent = {
	readonly model: string;
	readonly provider: string;
	readonly modelName: string;
	readonly providerName: string;
	readonly lastMessageAt: number;
};
type Suggestion =
	| { readonly kind: "running"; readonly sent: Sent }
	| { readonly kind: "title"; readonly sent: Sent; readonly title: string; readonly previous: string }
	| { readonly kind: "failed"; readonly sent: Sent; readonly error: string | MessageData };
/** Each session's request and what it answered: a request goes on, and is paid for, while the panel is closed. */
const suggestions = plugin(sessionTitles.name).pageSlot<Suggestion | undefined>("suggestion", { initial: undefined });
const INFO = ["info", "activity"] as const;
const CHAT_MODEL = ["model"] as const;
const NO_STATE = [] as const;
const AUTO = "auto";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "footer", part: sessionTitles.id("title-button"), component: TitleButton });
});

function TitleButton({ where: { session } }: ComposerButtonProps) {
	return session === undefined ? null : <SessionTitleButton key={session} session={session} />;
}

function SessionTitleButton({ session }: { readonly session: SessionId }) {
	const workspace = useWorkspace(session, INFO);
	const popup = usePopup();
	const { t } = useMessages(messages);
	const label = t("generateTitle");
	const rename = workspace.kind === "ready" ? workspace.held.can.rename : undefined;
	if (!rename || workspace.kind !== "ready") return null;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<IconButton
						aria-label={label}
						className={styles.trigger}
						title={label}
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
						aria-label={label}
						className={styles.popup}
						onMouseDown={(event) => event.stopPropagation()}
					>
						{popup.open ? (
							<TitleForm
								session={session}
								current={workspace.held.data.info.name}
								lastMessageAt={workspace.held.data.activity.touchedAt}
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
	lastMessageAt,
	rename,
	close,
}: {
	readonly session: SessionId;
	readonly current: string;
	readonly lastMessageAt: number;
	readonly rename: Access<typeof import("@earendil-works/pi-roam/v1").Workspace, "rename">;
	readonly close: () => void;
}) {
	const [selected, setSelected] = usePageSlot(preference);
	const [suggestion, setSuggestion] = usePageSlot(suggestions, session);
	const { t } = useMessages(messages);
	const messageText = useMessageText();
	const generator = useHeld(SuggestTitle, { session }, NO_STATE);
	const modelList = useSessionModels(session, "own");
	const main = useMainConversation(session);
	const conversation = main.kind === "ready" ? main.main : undefined;
	const chat = useHeld(ConversationChoice, conversation && { session, conversation }, CHAT_MODEL);
	const generateAction = useAction(generator.kind === "ready" ? generator.held : undefined);
	const renameAction = useAction(rename);
	const generate = generator.kind === "ready" ? generator.held.can.configure?.generate : undefined;
	const rows = modelList.kind === "ready" ? modelList.rows : [];
	const choices = rows.flatMap((row) =>
		row.models.map(({ model, name }) => ({ provider: row.provider, model, name })),
	);
	const offered = (choice: TitleModel | null | undefined) =>
		choice && choices.find(({ provider, model }) => choice.provider === provider && choice.model === model);
	const pinned = offered(selected);
	// Not before the chat's provider is known: the default could still change to another provider under the person.
	const auto =
		chat.kind === "loading"
			? undefined
			: offered(defaultTitleModel(rows, chat.kind === "ready" ? chat.held.data.model?.provider : undefined));
	const model = selected === null ? auto : pinned;
	const destination = model && rows.find(({ provider }) => provider === model.provider);
	const loading = modelList.kind === "loading" || generator.kind === "loading" || chat.kind === "loading";
	const generating = suggestion?.kind === "running";
	const preview = suggestion?.kind === "title" ? suggestion : undefined;
	const busy = generating || renameAction.pending;
	const stale = preview !== undefined && preview.previous !== current;
	const outdated = preview !== undefined && preview.sent.lastMessageAt < lastMessageAt;
	const failed = suggestion?.kind === "failed" ? suggestion : undefined;
	const moved = preview && model && (preview.sent.provider !== model.provider || preview.sent.model !== model.model);
	const failure = failed ? failed.error : renameAction.error;
	const error = typeof failure === "object" ? messageText(failure) : failure;
	const keyOf = (choice: TitleModel) => JSON.stringify([choice.provider, choice.model]);
	// A failure the person has seen is over once they close the panel; a title stays to be applied later.
	useEffect(() => () => setSuggestion((last) => (last?.kind === "failed" ? undefined : last)), [setSuggestion]);
	const onGenerate = async () => {
		if (!generate || !model || !destination || busy) return;
		const sent = {
			model: model.model,
			provider: model.provider,
			modelName: model.name,
			providerName: destination.name,
			lastMessageAt,
		};
		setSuggestion({ kind: "running", sent });
		// Kept as a message, which the language chosen by the time it is read can still say.
		let refusal: MessageData | undefined;
		const result = await generateAction.run((ctx) =>
			generate({ provider: model.provider, model: model.model }, ctx).catch((error) => {
				refusal = messageOf(error);
				throw error;
			}),
		);
		if (result.kind === "done") setSuggestion({ kind: "title", sent, title: result.value, previous: current });
		if (result.kind === "failed") setSuggestion({ kind: "failed", sent, error: refusal ?? result.error });
	};
	const onApply = async () => {
		if (!preview || stale || busy) return;
		const result = await renameAction.run((ctx) => rename.setName({ name: preview.title }, ctx));
		if (result.kind !== "done") return;
		setSuggestion(undefined);
		close();
	};
	return (
		<div className={styles.content}>
			<strong>{t("generateTitle")}</strong>
			<Text>
				{suggestion?.kind === "running"
					? t("generatingWith", suggestion.sent.modelName, suggestion.sent.providerName)
					: preview
						? t("sentTo", preview.sent.modelName, preview.sent.providerName)
						: model && destination
							? t("sendsTo", model.name, destination.name)
							: t("sends")}
			</Text>
			<label className={styles.field}>
				<span>{t("titleModel")}</span>
				<select
					disabled={busy || modelList.kind !== "ready"}
					value={selected ? keyOf(selected) : AUTO}
					onChange={(event) => {
						const choice = choices.find((item) => keyOf(item) === event.currentTarget.value);
						setSelected(choice ? { provider: choice.provider, model: choice.model } : null);
						setSuggestion(undefined);
					}}
				>
					<option value={AUTO}>{auto ? t("latestLunaIs", auto.name) : t("latestLuna")}</option>
					{selected && !pinned ? (
						<option value={keyOf(selected)} disabled>
							{t("unavailableModel", selected.model)}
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
			{loading ? <Text role="status">{t("loading")}</Text> : null}
			{modelList.kind === "failed" ? <ErrorLine text={modelList.error} /> : null}
			{modelList.kind === "unavailable" ? <ErrorLine text={modelList.why} /> : null}
			{modelList.kind === "ready" && !loading && !model ? (
				<Text>{t(selected ? "savedUnavailable" : "noLuna")}</Text>
			) : null}
			{generator.kind !== "loading" && !generate ? <Text>{t("editorsOnly")}</Text> : null}
			{error ? <ErrorLine text={error} /> : null}
			{failed ? <Text>{t("lastAttempt", failed.sent.modelName, failed.sent.providerName)}</Text> : null}
			{preview ? (
				<output className={styles.preview}>
					<span>{t("suggested")}</span>
					<strong>{preview.title}</strong>
				</output>
			) : null}
			{stale ? <Text>{t("renamed")}</Text> : outdated ? <Text>{t("newerMessages")}</Text> : null}
			{moved && destination ? <Text>{t("regenerateSendsTo", model.name, destination.name)}</Text> : null}
			<div className={styles.actions}>
				<Button
					density="compact"
					hierarchy={preview && !outdated ? "secondary" : "primary"}
					disabled={!generate || !model || busy}
					pending={generating}
					onClick={() => void onGenerate()}
				>
					{t(generating ? "generating" : preview ? "regenerate" : "generate")}
				</Button>
				{preview ? (
					<Button
						density="compact"
						hierarchy={outdated ? "secondary" : "primary"}
						disabled={busy || stale || preview.title === current}
						pending={renameAction.pending}
						onClick={() => void onApply()}
					>
						{t("apply")}
					</Button>
				) : null}
			</div>
		</div>
	);
}
