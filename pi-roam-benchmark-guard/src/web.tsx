import { CopyButton, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	NotAvailable,
	RowList,
	RowNote,
	type ThingSettingsProps,
	TerminalIcon,
	thingPage,
	useMessages,
	useNames,
	useWorkspace,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { FocusEvent } from "react";
import { GuardKind } from "./contract.ts";
import { messages } from "./messages.ts";

type GuardProps = ThingSettingsProps<typeof GuardKind, readonly ["enabled"]>;

const INFO = ["info"] as const;

function GuardSettings({ workspace }: GuardProps) {
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" gap="xSmall">
			<Text>{t("active")}</Text>
			<ShownId workspace={workspace} />
		</Stack>
	);
}

/** Without clipboard access the button can't copy: Tab reaches the ID and selects it, for the browser's own copy. */
const READ_ONLY_FIELD = {
	role: "textbox",
	"aria-readonly": true,
	tabIndex: 0,
	onFocus: (event: FocusEvent<HTMLElement>) => getSelection()?.selectAllChildren(event.currentTarget),
} as const;

/** The ID of the place these settings are shown at. Only a session's can be copied: the reviewer profile takes no other. */
function ShownId({ workspace }: Pick<GuardProps, "workspace">) {
	const { t } = useMessages(messages);
	const names = useNames();
	const hold = useWorkspace(workspace, INFO);
	if (hold.kind === "loading") return null;
	if (hold.kind === "unavailable") return <NotAvailable />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const { kind, name } = hold.held.data.info;
	const session = kind === SessionWorkspace.name;
	return (
		<div>
			<RowList>
				<ValueRow
					label={t(session ? "sessionId" : "placeId")}
					description={
						<InlineCode
							variant="plain"
							style={{ display: "inline-block", userSelect: "text", overflowWrap: "anywhere" }}
							{...(session ? { ...READ_ONLY_FIELD, "aria-label": t("sessionId") } : {})}
						>
							{workspace}
						</InlineCode>
					}
					control={
						session ? (
							<CopyButton
								aria-label={t("copy")}
								copiedLabel={t("copied")}
								errorLabel={t("notCopied")}
								// A row cuts off what reaches past its control, a focus ring too.
								style={{ outlineOffset: "calc(-1 * var(--semantic-dimension-border-width-focus-halo))" }}
								value={workspace}
							/>
						) : undefined
					}
				/>
			</RowList>
			<RowNote>{session ? t("sessionNote") : t("placeNote", names.place(kind, name))}</RowNote>
		</div>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, GuardKind, {
		title: messages.message("title"),
		icon: TerminalIcon,
		views: [],
		configuration: true,
		settings: { component: GuardSettings, read: ["enabled"] },
	});
	self.contribute(Translations, messages.translations);
});
