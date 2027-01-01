// The reasoning levels of a model as the picker shows them. Pure.

import { THINKING_LEVELS, type ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import type { ModelInfo } from "@earendil-works/pi-roam/v1/providers";

/** The level Pi Roam gives a model that is picked where none was chosen. */
export const DEFAULT_LEVEL: ThinkingLevel = "medium";

/** The levels to choose from; all of them for a model that isn't offered, as nothing says which it has. */
export const levelsOf = (model: ModelInfo | undefined): readonly ThinkingLevel[] =>
	model === undefined ? THINKING_LEVELS : model.reasoning ? model.thinkingLevels : [];

/** The level a choice of `level` runs at, by Pi's rule: itself, else the next higher the model has, else its highest. */
export function levelRunAt(level: ThinkingLevel, model: ModelInfo | undefined): ThinkingLevel {
	const levels = model === undefined ? THINKING_LEVELS : model.thinkingLevels;
	const asked = THINKING_LEVELS.indexOf(level);
	return levels.find((each) => THINKING_LEVELS.indexOf(each) >= asked) ?? levels.at(-1) ?? "off";
}
