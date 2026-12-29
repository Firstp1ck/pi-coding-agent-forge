import { method, obj, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { overviewPlugin } from "./plugin.ts";

export const CommitModel = obj({ provider: ProviderId, model: ModelId });
export type CommitModel = Static<typeof CommitModel>;
export const COMMIT_CONTEXT_LIMIT = 16_000;
export const COMMIT_MESSAGE_LIMIT = 2_000;

/** Only the Overview server calls this, after checking the person and reading Git on their machine. */
export const CommitDraft = overviewPlugin.remote("commit-draft", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		generate: method(
			obj({ model: CommitModel, changes: str({ min: 1, max: COMMIT_CONTEXT_LIMIT }) }),
			str({ min: 1, max: COMMIT_MESSAGE_LIMIT }),
		),
	},
});

const LUNA = /^gpt-(\d+(?:\.\d+)*)-luna$/i;

type ModelChoices = { readonly provider: ProviderId; readonly models: readonly { readonly model: ModelId }[] };

export function latestLuna(rows: readonly ModelChoices[]): CommitModel | undefined {
	let best: { choice: CommitModel; version: number[] } | undefined;
	for (const { provider, models } of rows) {
		for (const { model } of models) {
			const version = LUNA.exec(model)?.[1]?.split(".").map(Number);
			if (version === undefined) continue;
			const previous = best?.version ?? [];
			let order = 0;
			for (let i = 0; i < Math.max(version.length, previous.length) && order === 0; i++) {
				order = (version[i] ?? 0) - (previous[i] ?? 0);
			}
			if (best === undefined || order > 0) best = { choice: { provider, model }, version };
		}
	}
	return best?.choice;
}
