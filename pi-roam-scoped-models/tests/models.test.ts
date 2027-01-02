// The listing, the search and the changes to the favorites.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { levelRunAt, levelsOf } from "../src/levels.ts";
import { favoritesIn, keyOf, moved, search, tabsOf, toggled } from "../src/models.ts";
import type { Favorite } from "../src/own.ts";
import { scopedTo } from "../src/terminal-scope.ts";

const model = (id: string, name = id, levels: readonly string[] = ["off", "low", "medium", "high"]) =>
	({ model: id, name, reasoning: levels.length > 0, thinkingLevels: levels }) as unknown as ModelInfo;
const provider = (id: string, name: string, providerName: string, models: readonly ModelInfo[]) =>
	({ provider: id, name, providerName, models }) as unknown as ProviderRows;
const fav = (id: string, of: string) => ({ provider: id, model: of }) as unknown as Favorite;

const ROWS = [
	provider("router", "OpenRouter", "OpenRouter", [
		model("openai/gpt-6.2-sol", "OpenAI: GPT-6.2 Sol"),
		model("~z-ai/glm-flash-latest", "Z.ai: GLM Flash Latest"),
		model("meta/llama-3b", "Llama 3B"),
		model("x/model-5.3-beta", "Model 5.3 Beta"),
	]),
	provider("empty", "Groq", "Groq", []),
	provider("local", "LM Studio", "LM Studio", [model("qwen4-35b-a3b"), model("qwen2.5-coder:7b")]),
	provider("claude", "Anthropic", "Anthropic", [
		model("claude-sonnet-5", "Claude Sonnet 5"),
		model("claude-opus-5-5", "Claude Opus 5.5"),
		model("claude-opus-5", "Claude Opus 5"),
	]),
	provider("work", "OpenAI Work", "OpenAI", [model("gpt-6.2-sol", "GPT-6.2 Sol")]),
	provider("own", "OpenAI", "OpenAI", [
		model("gpt-6.2-sol", "GPT-6.2 Sol"),
		model("gpt-6-sol", "GPT-6 Sol"),
		model("gpt-5.2-codex", "GPT-5.2 Codex"),
	]),
];
const TABS = tabsOf(ROWS);
const names = (query: string, favorites: readonly Favorite[] = []) =>
	search(TABS, query, new Set(favorites.map(keyOf)))?.map(({ provider: of, info }) => `${of}:${info.name}`);

test("lists the providers that offer a model, nearest first, and marks two sign-ins of one provider", () => {
	assert.deepEqual(
		TABS.map(({ label, badge }) => [label, badge]),
		[
			["OpenAI", "OP"],
			["OpenAI Work", "OW"],
			["Anthropic", undefined],
			["LM Studio", undefined],
			["OpenRouter", undefined],
		],
	);
	assert.deepEqual(
		TABS[2]?.models.map(({ info }) => info.name),
		["Claude Opus 5", "Claude Opus 5.5", "Claude Sonnet 5"],
	);
});

test("finds a version without its dot, skipped letters, either order, and a provider with a model", () => {
	assert.deepEqual(names("gpt62"), ["own:GPT-6.2 Sol", "work:GPT-6.2 Sol", "router:OpenAI: GPT-6.2 Sol"]);
	assert.deepEqual(names("opus55"), ["claude:Claude Opus 5.5"]);
	assert.deepEqual(names("snnt"), ["claude:Claude Sonnet 5"]);
	assert.deepEqual(names("codex52"), ["own:GPT-5.2 Codex"]);
	assert.deepEqual(names("openrouter/gpt62"), ["router:OpenAI: GPT-6.2 Sol"]);
	assert.equal(names("3b")?.[0], "router:Llama 3B");
	assert.deepEqual(names("zzz"), []);
	assert.equal(names("  / "), undefined);
});

test("keeps to the provider named before a slash, and to ids that start so", () => {
	const tabs = tabsOf([
		...ROWS,
		provider("mirror", "other-local", "other-local", [model("other-local-gpt", "OpenRouter GPT Mirror")]),
	]);
	const found = (query: string) => search(tabs, query, new Set())?.map(({ provider: of }) => of);
	assert.deepEqual(found("openrouter/gpt"), ["router"]);
	assert.deepEqual(found("Open Router/gpt"), ["router"]);
	assert.deepEqual(found("openrouter/gpt mirror"), []);
	assert.deepEqual(found("openrouter gpt mirror"), ["mirror"]);
	assert.equal(found("openrouter/")?.length, 4);
	assert.deepEqual(found("openai/gpt-6.2-sol"), ["own", "work", "router"]);
	assert.deepEqual(found("openai work/gpt62"), ["work"]);
	const nested = tabsOf([
		provider("north", "North", "North", [model("north-team-sonnet", "Team Sonnet Backup")]),
		provider("team", "North / Team", "North / Team", [model("primary-sonnet", "Primary Sonnet")]),
	]);
	const under = (query: string) => search(nested, query, new Set())?.map(({ info }) => info.model);
	assert.deepEqual(under("North / Team/sonnet"), ["primary-sonnet"]);
	assert.deepEqual(under("north/team/sonnet"), ["primary-sonnet"]);
	assert.deepEqual(under("North / Team"), ["primary-sonnet"]);
	assert.deepEqual(under("north/sonnet"), ["north-team-sonnet"]);
	// No provider has this name, so it is a part of the id.
	assert.deepEqual(found("z-ai/glm"), ["router"]);
});

test("puts a favorite before its equals, not before a better match", () => {
	assert.equal(names("gpt62", [fav("work", "gpt-6.2-sol")])?.[0], "work:GPT-6.2 Sol");
	assert.equal(names("gpt62", [fav("router", "openai/gpt-6.2-sol")])?.[0], "own:GPT-6.2 Sol");
});

test("keeps favorites in the person's order, and those not offered here", () => {
	const favorites = [fav("own", "gpt-6-sol"), fav("gone", "x"), fav("claude", "claude-opus-5-5")];
	assert.deepEqual(
		favoritesIn(TABS, favorites).map(({ info }) => info.name),
		["GPT-6 Sol", "Claude Opus 5.5"],
	);
	assert.deepEqual(toggled(favorites, fav("own", "gpt-6-sol")), favorites.slice(1));
	assert.deepEqual(toggled(favorites, fav("local", "a")), [...favorites, fav("local", "a")]);
	const shown = favoritesIn(TABS, favorites).map(({ key }) => key);
	const [first, last] = shown as [string, string];
	const down = [fav("gone", "x"), fav("claude", "claude-opus-5-5"), fav("own", "gpt-6-sol")];
	assert.deepEqual(moved(favorites, first, 1, shown), down);
	assert.deepEqual(moved(down, first, -1, [last, first]), [
		fav("gone", "x"),
		fav("own", "gpt-6-sol"),
		fav("claude", "claude-opus-5-5"),
	]);
	assert.equal(moved(favorites, first, -1, shown), favorites);
	assert.equal(moved(favorites, last, 1, shown), favorites);
	assert.equal(moved(favorites, "unknown", 1, shown), favorites);
});

test("reads the terminal's scope: ids, a level, patterns, and names of compatible endpoints", () => {
	const scope = (...patterns: string[]) =>
		scopedTo(patterns, TABS).map(({ provider: of, model: id }) => `${of}:${id}`);
	assert.deepEqual(scope("anthropic/claude-opus-5-5:high", "openai/gpt-6.2-sol", "nowhere/x"), [
		"claude:claude-opus-5-5",
		"own:gpt-6.2-sol",
		"work:gpt-6.2-sol",
	]);
	assert.deepEqual(scope("openrouter/~z-ai/glm-flash-latest"), ["router:~z-ai/glm-flash-latest"]);
	assert.deepEqual(scope("lmstudio/qwen2.5-coder:7b"), ["local:qwen2.5-coder:7b"]);
	assert.deepEqual(scope("anthropic/*opus*"), ["claude:claude-opus-5", "claude:claude-opus-5-5"]);
	assert.deepEqual(scope("claude-sonnet-5", "claude-sonnet-?"), ["claude:claude-sonnet-5"]);
});

test("shows the level a choice runs at", () => {
	const some = model("a", "A", ["low", "high"]);
	assert.equal(levelRunAt("medium", some), "high");
	assert.equal(levelRunAt("max", some), "high");
	assert.equal(levelRunAt("max", undefined), "max");
	assert.deepEqual(levelsOf(model("b", "B", [])), []);
	// Nothing says which levels a model that isn't offered has, and none can be set for it.
	assert.deepEqual(levelsOf(undefined), []);
});
