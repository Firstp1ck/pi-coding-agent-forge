// Pi's `enabledModels` ("openai/gpt-6.2-sol", "anthropic/*", "anthropic/claude-opus-5-5:high") as models of this Pi.
// Pure.

import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { BUILT_IN_PROVIDERS } from "@earendil-works/pi-roam/v1/providers";
import { type ProviderTab, sameName } from "./models.ts";
import { type Favorite, MOST_FAVORITES } from "./own.ts";

/** What of `patterns` is offered in `tabs`, in the patterns' order, each model once. */
export function scopedTo(patterns: readonly string[], tabs: readonly ProviderTab[]): readonly Favorite[] {
	const found = new Map<string, Favorite>();
	for (const pattern of patterns) {
		const takes = matcherOf(withoutLevel(pattern));
		for (const { provider, label, providerName, models } of tabs)
			for (const { key, info } of models)
				if (!found.has(key) && takes([label, providerName], info.model))
					found.set(key, { provider, model: info.model });
	}
	return [...found.values()].slice(0, MOST_FAVORITES);
}

/** A model's id may have a colon of its own ("qwen2.5-coder:7b"). */
function withoutLevel(pattern: string): string {
	const at = pattern.lastIndexOf(":");
	return THINKING_LEVELS.some((level) => level === pattern.slice(at + 1)) ? pattern.slice(0, at) : pattern;
}

function matcherOf(pattern: string): (providers: readonly string[], model: string) => boolean {
	const model = globOf(pattern);
	const slash = pattern.indexOf("/");
	if (slash === -1) return (_providers, id) => model.test(id);
	const asked = pattern.slice(0, slash);
	const name = BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === asked)?.name ?? asked;
	const rest = globOf(pattern.slice(slash + 1));
	return (providers, id) => (asked === "*" || providers.some((each) => sameName(each, name))) && rest.test(id);
}

function globOf(pattern: string): RegExp {
	const source = pattern
		.replace(/[.+^${}()|[\]\\]/g, "\\$&")
		.replace(/\*+/g, ".*")
		.replace(/\?/g, ".");
	return new RegExp(`^${source}$`, "i");
}
