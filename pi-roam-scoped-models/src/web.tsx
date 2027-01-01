// The page facet: the picker and the command menu's model pages in place of Pi Roam's own, and the picker's keys.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, command, componentOf } from "@earendil-works/pi-roam/v1/web";
import { ModelChoices, ModelCommands, ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import { messages } from "./messages.ts";
import { FavoriteFirstChoices } from "./web/choices.tsx";
import { FavoriteFirstCommands } from "./web/commands.tsx";
import { PICKER_COMMANDS } from "./web/keys.ts";
import { ScopedModelPicker } from "./web/picker.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(Components, [
		componentOf(ModelPicker, ScopedModelPicker, { replaces: true }),
		componentOf(ModelChoices, FavoriteFirstChoices, { replaces: true }),
		componentOf(ModelCommands, FavoriteFirstCommands, { replaces: true }),
	]);
	for (const each of PICKER_COMMANDS) command(self, each);
});
