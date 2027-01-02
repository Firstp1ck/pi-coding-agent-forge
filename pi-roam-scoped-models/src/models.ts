// The models as the picker lists them, the search over them, and the changes to the favorites. Pure.

import type { ModelInfo, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { Favorite } from "./own.ts";

/** A text as the search reads it: joined ("gpt52sol"), with the places its words start at. */
type Folded = { readonly joined: string; readonly starts: ReadonlySet<number> };

export type Listed = {
	readonly key: string;
	readonly provider: ProviderId;
	/** The provider's name here ("OpenAI Work"), which tells two sign-ins of one provider apart. */
	readonly providerLabel: string;
	readonly info: ModelInfo;
	readonly texts: readonly Folded[];
};

export type ProviderTab = {
	readonly provider: ProviderId;
	readonly label: string;
	/** The provider's own name ("OpenAI"). */
	readonly providerName: string;
	/** A mark of its own, where another tab has the same provider. */
	readonly badge: string | undefined;
	readonly models: readonly Listed[];
};

export const keyOf = ({ provider, model }: Favorite): string => `${provider}\n${model}`;

/** The providers that offer a model, nearest first (`rows` has the nearest last), each one's models by name. */
export function tabsOf(rows: readonly ProviderRows[]): readonly ProviderTab[] {
	const offering = rows.filter(({ models }) => models.length > 0);
	return offering
		.map(({ provider, name: label, providerName, models }) => ({
			provider,
			label,
			providerName,
			badge:
				offering.filter((other) => other.providerName === providerName).length > 1 ? initials(label) : undefined,
			models: models
				.map((info) => ({
					key: keyOf({ provider, model: info.model }),
					provider,
					providerLabel: label,
					info,
					texts: [info.name, info.model, label, providerName].map(fold),
				}))
				.sort((a, b) => a.info.name.localeCompare(b.info.name) || a.info.model.localeCompare(b.info.model)),
		}))
		.reverse();
}

function initials(label: string): string {
	const words = wordsOf(label);
	const letters = words.length > 1 ? words.slice(0, 2).map((word) => word.slice(0, 1)) : [words[0]?.slice(0, 2)];
	return letters.join("").toUpperCase();
}

const wordsOf = (text: string): readonly string[] =>
	text
		.normalize("NFKD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.match(/[\p{L}\p{N}]+/gu) ?? [];

function fold(text: string): Folded {
	const starts = new Set<number>();
	let joined = "";
	for (const word of wordsOf(text)) {
		starts.add(joined.length);
		joined += word;
	}
	return { joined, starts };
}

export const sameName = (a: string, b: string): boolean => fold(a).joined === fold(b).joined;

/** The favorites that are offered, in the person's order. */
export function favoritesIn(tabs: readonly ProviderTab[], favorites: readonly Favorite[]): readonly Listed[] {
	const offered = new Map(tabs.flatMap(({ models }) => models.map((model) => [model.key, model] as const)));
	return favorites.flatMap((favorite) => offered.get(keyOf(favorite)) ?? []);
}

/**
 * The models that match every word of `query`, best first; a favorite before its equals. Undefined without a word. A
 * provider named before a "/" leaves only its own models, and those whose id starts so ("openai/gpt-6.2" of OpenRouter).
 */
export function search(
	tabs: readonly ProviderTab[],
	query: string,
	favorites: ReadonlySet<string>,
): readonly Listed[] | undefined {
	const terms = query
		.split(/[\s/]+/)
		.map((term) => fold(term).joined)
		.filter((term) => term !== "");
	if (terms.length === 0) return undefined;
	const named = (prefix: string) =>
		tabs.filter(({ label, providerName }) => sameName(label, prefix) || sameName(providerName, prefix));
	// The longest one, as a name may have a "/" itself ("North / Team" beside "North"), also before its own "/" is typed.
	const prefix = [...beforeSlashes(query), ...(query.includes("/") ? [query] : [])].findLast(
		(each) => fold(each).joined !== "" && named(each).length > 0,
	);
	const own = prefix === undefined ? tabs : named(prefix);
	return tabs
		.flatMap((tab) =>
			own.includes(tab)
				? tab.models
				: tab.models.filter(({ info }) =>
						beforeSlashes(info.model).some((start) => prefix !== undefined && sameName(start, prefix)),
					),
		)
		.map((model) => {
			const score = terms.reduce(
				(sum, term) => sum + Math.min(...model.texts.map((text) => distance(term, text))),
				0,
			);
			return { model, score, rest: favorites.has(model.key) ? 0 : 1 };
		})
		.filter(({ score }) => score < Infinity)
		.sort((a, b) => a.score - b.score || a.rest - b.rest)
		.map(({ model }) => model);
}

const beforeSlashes = (text: string): readonly string[] =>
	[...text.matchAll(/\//g)].map(({ index }) => text.slice(0, index));

/** How far `text` is from `term`: 0 the same, Infinity no match. */
function distance(term: string, text: Folded): number {
	const whole = literal(term, text);
	if (whole < Infinity) return whole;
	// "codex52" for "gpt-5.2-codex": the letters and the version in any order.
	const pieces = term.match(/\p{N}+|\P{N}+/gu) ?? [];
	if (pieces.length > 1) return 5 + pieces.reduce((sum, piece) => sum + literal(piece, text), 0);
	return 10 + skipping(term, text);
}

function literal(term: string, { joined, starts }: Folded): number {
	if (joined === term) return 0;
	let best = Infinity;
	for (let at = joined.indexOf(term); at !== -1; at = joined.indexOf(term, at + 1)) {
		const place = at === 0 ? 1 : starts.has(at) ? 2 : 4;
		// "3b" is rather in "llama 3b" than over the end of "5.3 beta".
		const crossed = [...starts].filter((start) => start > at && start < at + term.length).length;
		best = Math.min(best, place + crossed / 4);
	}
	return best;
}

/** `term`'s letters in their order from a word's start, with others between: "snnt" for Sonnet. */
function skipping(term: string, { joined, starts }: Folded): number {
	// Two letters are in nearly every name, and a version's digits mean only themselves.
	if (term.length < 3 || /\p{N}/u.test(term)) return Infinity;
	let best = Infinity;
	for (const start of starts) {
		let at = start;
		if (joined[at] !== term[0]) continue;
		for (const letter of term.slice(1)) {
			at = joined.indexOf(letter, at + 1);
			if (at === -1) break;
		}
		if (at !== -1) best = Math.min(best, (at - start + 1 - term.length) / term.length);
	}
	return best > 3 ? Infinity : best;
}

/** `favorites` with `model` added at the end, or without it. */
export function toggled(favorites: readonly Favorite[], model: Favorite): readonly Favorite[] {
	const key = keyOf(model);
	const without = favorites.filter((each) => keyOf(each) !== key);
	return without.length < favorites.length ? without : [...favorites, model];
}

/** `favorites` with the one of `key` moved past its neighbor in `shown`; those not shown keep their places. */
export function moved(
	favorites: readonly Favorite[],
	key: string,
	by: 1 | -1,
	shown: readonly string[],
): readonly Favorite[] {
	const neighbor = shown[shown.indexOf(key) + by];
	const from = favorites.findIndex((each) => keyOf(each) === key);
	const to = favorites.findIndex((each) => keyOf(each) === neighbor);
	const model = favorites[from];
	if (!shown.includes(key) || model === undefined || to === -1) return favorites;
	const next = favorites.filter((_, at) => at !== from);
	next.splice(to, 0, model);
	return next;
}
