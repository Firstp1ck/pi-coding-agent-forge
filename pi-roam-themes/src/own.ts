// What the facets share: `Mine`, which a person's pages read and change their look and their own themes through.

import { arr, method, obj, PersonId, Server, str } from "@earendil-works/pi-roam/v1";
import { LookPart, LookValue } from "./look.ts";
import { themesPlugin } from "./plugin.ts";
import { Theme } from "./theme.ts";

/** A person's own themes, at most. */
export const MOST_THEMES = 60;

/** The signed-in person's look and own themes. Every change is made to what is stored at that moment. */
export const Mine = themesPlugin.remote("mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { look: LookValue, own: arr(Theme) },
	methods: {
		change: method(LookPart),
		/** Adds themes, or changes those whose ids are there, and with them the look. */
		keep: method(obj({ themes: arr(Theme, { min: 1, max: MOST_THEMES }), look: LookPart })),
		/** Deletes a theme; a mode that had it gets Pi Roam's own colors. */
		remove: method(obj({ id: str({ min: 1, max: 80 }) })),
	},
});
