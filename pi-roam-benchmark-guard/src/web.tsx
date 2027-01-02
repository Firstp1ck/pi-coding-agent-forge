import { InlineCode, Stack, Text } from "@earendil-works/elanor-react";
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

/** The ID of the place these settings are shown at. */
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
						<InlineCode variant="plain" style={{ userSelect: "text", overflowWrap: "anywhere" }}>
							{workspace}
						</InlineCode>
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
