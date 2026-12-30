// What tokens cost: LiteLLM's public price list, cut down to what is used of it, and a model's rates in it. Pure.

import { PROMPT_STEPS, SPEEDS } from "./own.ts";

export const PRICE_LIST = "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json";

/** A model's numbers of the list by their names there, and `fast`: what its fast mode multiplies them by. */
type Entry = Readonly<Record<string, number>>;
export type Prices = ReadonlyMap<string, Entry>;

const USED =
	/^(?:input_cost_per_token|output_cost_per_token|cache_read_input_token_cost|cache_creation_input_token_cost(?:_above_1hr)?)(?:_above_\d+k_tokens)?(?:_priority|_ultrafast)?$/;
/** The makers' own names in the list: their price goes before a reseller's of the same model. */
const MAKERS = ["openai", "anthropic", "gemini", "xai", "deepseek", "moonshot", "zai", "minimax", "mistral", "meta"];

const record = (value: unknown): Record<string, unknown> =>
	typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** The list as it is kept: a tenth of its size. Throws for a text that is no price list. */
export function cutDown(text: string): string {
	const kept: Record<string, Record<string, number>> = {};
	for (const [name, value] of Object.entries(record(JSON.parse(text)))) {
		const entry = record(value);
		if (typeof entry.input_cost_per_token !== "number" || typeof entry.output_cost_per_token !== "number") continue;
		const numbers = Object.entries(entry).filter(
			(each): each is [string, number] => typeof each[1] === "number" && each[1] >= 0 && USED.test(each[0]),
		);
		const { fast } = record(entry.provider_specific_entry);
		if (typeof fast === "number" && fast > 0) numbers.push(["fast", fast]);
		kept[name.toLowerCase()] = Object.fromEntries(numbers);
	}
	if (Object.keys(kept).length === 0) throw new Error("no price list");
	return JSON.stringify(kept);
}

export function pricesOf(kept: string): Prices {
	const list = Object.entries(JSON.parse(kept) as Record<string, Entry>);
	const prices = new Map(list);
	const bare = (name: string) => name.slice(name.lastIndexOf("/") + 1);
	for (const maker of MAKERS)
		for (const [name, entry] of list)
			if (name.startsWith(`${maker}/`) && !prices.has(bare(name))) prices.set(bare(name), entry);
	// A model only resellers list counts if they all ask the same.
	const resold = new Map<string, Entry | null>();
	for (const [name, entry] of list) {
		const model = bare(name);
		if (prices.has(model)) continue;
		const other = resold.get(model);
		const same =
			other === undefined ||
			(other !== null &&
				other.input_cost_per_token === entry.input_cost_per_token &&
				other.output_cost_per_token === entry.output_cost_per_token);
		resold.set(model, same ? (other ?? entry) : null);
	}
	for (const [model, entry] of resold) if (entry !== null) prices.set(model, entry);
	return prices;
}

/** How hard a model thinks, which some programs say in its name: the price is the model's. */
const EFFORT = /-(?:minimal|extra-low|low|medium|high|xhigh|thinking|tiered)$/;

function entryOf(prices: Prices, model: string): Entry | undefined {
	const name = model.toLowerCase().replace(/\[.*$/, "");
	const bare = name.slice(name.lastIndexOf("/") + 1);
	for (const each of [name, bare, bare.replace(EFFORT, "")]) {
		const entry = prices.get(each);
		if (entry !== undefined) return entry;
	}
	return undefined;
}

/** Dollars per token. `cacheRead` is `undefined` where the list has no price of its own for it. */
export type Rates = {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number | undefined;
	readonly cacheWrite: number;
	readonly cacheWrite1h: number;
};

/** The rates of `model` for prompts over `step` of `PROMPT_STEPS`, at `speed` (`SPEEDS`); none: not in the list. */
export function ratesOf(prices: Prices, model: string, step = 0, speed = 0): Rates | undefined {
	const entry = entryOf(prices, model);
	if (entry === undefined) return undefined;
	const input = entry.input_cost_per_token!;
	const base: Rates = {
		input,
		output: entry.output_cost_per_token!,
		cacheRead: entry.cache_read_input_token_cost,
		cacheWrite: entry.cache_creation_input_token_cost ?? input,
		cacheWrite1h: entry.cache_creation_input_token_cost_above_1hr ?? entry.cache_creation_input_token_cost ?? input,
	};
	const passed = PROMPT_STEPS.slice(0, step).findLast(
		(each) => entry[`input_cost_per_token_above_${each / 1000}k_tokens`] !== undefined,
	);
	const long = passed === undefined ? "" : `_above_${passed / 1000}k_tokens`;
	const standard = long === "" ? base : varied(entry, base, long);
	if (SPEEDS[speed] === "fast")
		return entry.fast === undefined ? varied(entry, standard, `${long}_priority`) : times(standard, entry.fast);
	return SPEEDS[speed] === "ultrafast" ? varied(entry, standard, `${long}_ultrafast`) : standard;
}

/** The rates the list gives under `suffix`; what it leaves out changes as the input's does. */
function varied(entry: Entry, base: Rates, suffix: string): Rates {
	const input = entry[`input_cost_per_token${suffix}`];
	if (input === undefined) return base;
	const by = base.input > 0 ? input / base.input : 1;
	const cacheWrite = entry[`cache_creation_input_token_cost${suffix}`] ?? base.cacheWrite * by;
	return {
		input,
		output: entry[`output_cost_per_token${suffix}`] ?? base.output,
		cacheRead:
			entry[`cache_read_input_token_cost${suffix}`] ??
			(base.cacheRead === undefined ? undefined : base.cacheRead * by),
		cacheWrite,
		cacheWrite1h: entry[`cache_creation_input_token_cost_above_1hr${suffix}`] ?? base.cacheWrite1h * by,
	};
}

function times(rates: Rates, by: number): Rates {
	return {
		input: rates.input * by,
		output: rates.output * by,
		cacheRead: rates.cacheRead === undefined ? undefined : rates.cacheRead * by,
		cacheWrite: rates.cacheWrite * by,
		cacheWrite1h: rates.cacheWrite1h * by,
	};
}
