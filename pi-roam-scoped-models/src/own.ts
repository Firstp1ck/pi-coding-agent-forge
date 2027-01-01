// What the facets share: a person's favorite models, and the models Pi in the terminal is scoped to.

import { arr, method, obj, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { scopedModelsPlugin } from "./plugin.ts";

/** Favorites a person can have. */
export const MOST_FAVORITES = 200;

export const Favorite = obj({ provider: ProviderId, model: ModelId });
export type Favorite = Static<typeof Favorite>;

/** In the person's order. One whose provider isn't offered in a place stays here and isn't shown there. */
export const Favorites = scopedModelsPlugin.preference<Favorite[]>("favorites", {
	version: 1,
	schema: arr(Favorite, { max: MOST_FAVORITES }),
	default: [],
});

/** `enabledModels` of Pi's own settings file, for an owner: it is a file of the account the server runs as. */
export const TerminalScope = scopedModelsPlugin.remote("terminal-scope", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { read: method(obj({}), arr(str())) },
});
