import { Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type ThingSettingsProps, TerminalIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { GuardKind } from "./contract.ts";
import { messages } from "./messages.ts";

function GuardSettings({ workspace }: ThingSettingsProps<typeof GuardKind, readonly ["enabled"]>) {
	const { t } = useMessages(messages);
	return (
		<Stack gap="xSmall">
			<Text>{t("active")}</Text>
			<Text style={{userSelect: "text", overflowWrap: "anywhere"}}>{t("place")} {workspace}</Text>
		</Stack>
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
