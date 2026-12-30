import { method, obj, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { sessionTitles } from "./plugin.ts";

export const TITLE_LIMIT = 100;
export const TitleModel = obj({ provider: ProviderId, model: ModelId });
export type TitleModel = import("@earendil-works/pi-roam/v1").Static<typeof TitleModel>;

/** A suggestion a person asked for. Applying one is a separate Workspace.Rename operation by the person. */
export const SuggestTitle = sessionTitles.remote("suggest", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { generate: method(TitleModel, str({ min: 1, max: TITLE_LIMIT })) },
	ticks: { configure: { gives: ["generate"] } },
});
