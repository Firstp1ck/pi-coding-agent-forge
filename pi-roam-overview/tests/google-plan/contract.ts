// A model provider for the tests that says it is a Google AI plan (`Ultra`) or Gemini by key (`Key`): a real one needs a
// sign-in at Google. `origin` is where its requests go.

import { editor, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";

const testPlugin = plugin("overview-test.google-plan");
export const planPlugin = testPlugin;

const kind = <const N extends string>(name: N) =>
	testPlugin.thing(name, {
		implements: ModelProvider,
		version: 1,
		make: { atLeast: editor, for: "people" },
		ticks: {},
		input: obj({ origin: str() }),
	});
export const Ultra = kind("ultra");
export const Key = kind("key");

export const TOKEN = "made-up-plan-token";

export const MODEL = {
	id: "gemini-test" as ModelId,
	name: "Gemini Test",
	api: "google-interactions",
	provider: "google-ai-ultra" as ProviderTypeId,
	baseUrl: "http://127.0.0.1:9",
	reasoning: false,
	input: ["text" as const],
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
	maxTokens: 16_384,
};
