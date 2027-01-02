// Questions and answers as data: their schemas, what makes a set of questions valid, a reader's draft of an answer, and
// what the agent gets back. Pure: the worker, the server, the page and the tests use it.

import { arr, bool, described, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";

/** The bounds, those of the Pi questionnaire package this format comes from. Of text in characters, as `isLonger` counts them. */
export const LIMITS = { questions: 20, options: 50, id: 128, label: 200, prompt: 2_000, description: 500, other: 4_000 } as const;

/** Whether `text` has more than `max` characters, counted as the schemas do: Unicode code points. */
export const isLonger = (text: string, max: number): boolean => text.length > max && Array.from(text).length > max;

const Id = str({ min: 1, max: LIMITS.id });

export const Option = obj({
	id: described(Id, "Unique within the question; answers name it."),
	label: str({ min: 1, max: LIMITS.label }),
	description: opt(described(str({ max: LIMITS.description }), "What choosing it means, when the label doesn't say.")),
	recommended: opt(described(bool(), "Marks the option you recommend; don't write it into the label.")),
});
export type Option = Static<typeof Option>;

export const Question = obj({
	id: described(Id, "Unique within the call; answers name it."),
	label: opt(described(str({ max: LIMITS.label }), "A word or two over the question, such as `Database`.")),
	prompt: described(str({ min: 1, max: LIMITS.prompt }), "The question, one clear sentence."),
	type: described(oneOf("single", "multi"), "`single`: one answer. `multi`: several."),
	options: arr(Option, { min: 1, max: LIMITS.options }),
	allowOther: opt(described(bool(), "Whether the person may type an answer of their own; true when left out.")),
	minSelections: opt(described(int({ min: 0, max: LIMITS.options + 1 }), "`multi` only; 0 when left out.")),
	maxSelections: opt(described(int({ min: 0, max: LIMITS.options + 1 }), "`multi` only; no bound when left out.")),
});
export type Question = Static<typeof Question>;

export const Questions = arr(Question, { min: 1, max: LIMITS.questions });

/** One question's answer: the options picked, by id, and the person's own words. */
export const Answer = obj({
	question: Id,
	selected: arr(Id, { max: LIMITS.options }),
	other: opt(str({ min: 1, max: LIMITS.other })),
});
export type Answer = Static<typeof Answer>;

export const Answers = arr(Answer, { min: 1, max: LIMITS.questions });

export const allowsOther = (question: Question) => question.allowOther !== false;

/** How many choices a question takes; one's own words count as one. */
export function bounds(question: Question): { readonly min: number; readonly max: number } {
	const all = question.options.length + (allowsOther(question) ? 1 : 0);
	return question.type === "single"
		? { min: 1, max: 1 }
		: { min: question.minSelections ?? 0, max: Math.min(question.maxSelections ?? all, all) };
}

/** Why `questions` can't be asked, for the agent to correct; none when they can. */
export function wrongQuestions(questions: readonly Question[]): string | undefined {
	const twice = (ids: readonly string[]) => ids.find((id, index) => ids.indexOf(id) !== index);
	const question = twice(questions.map(({ id }) => id));
	if (question !== undefined) return `two questions have the id "${question}"`;
	for (const each of questions) {
		const option = twice(each.options.map(({ id }) => id));
		if (option !== undefined) return `question "${each.id}" has two options with the id "${option}"`;
		if (each.type === "single" && (each.minSelections !== undefined || each.maxSelections !== undefined))
			return `question "${each.id}" is single: leave out minSelections and maxSelections`;
		const { min, max } = bounds(each);
		if (min > max) return `question "${each.id}" asks for at least ${min} choices but takes at most ${max}`;
	}
	return undefined;
}

/** What a person has picked and typed so far for one question. */
export type Draft = { readonly selected: readonly string[]; readonly other: string };

export const EMPTY: Draft = { selected: [], other: "" };

/** The draft of question `id`: an id is any text, also a name every object has (`constructor`). */
export const draftOf = (drafts: Readonly<Record<string, Draft>>, id: string): Draft =>
	Object.hasOwn(drafts, id) ? drafts[id]! : EMPTY;

/** `draft` with option `id` picked, or taken back in a `multi` question. */
export function pick(question: Question, draft: Draft, id: string): Draft {
	// One answer: the option takes the place of one's own words too.
	if (question.type === "single") return { selected: [id], other: "" };
	const selected = draft.selected.includes(id) ? draft.selected.filter((one) => one !== id) : [...draft.selected, id];
	return { ...draft, selected };
}

/** `draft` with one's own words `other`: the one answer of a `single` question, one more of a `multi` one. */
export function write(question: Question, draft: Draft, other: string): Draft {
	return { selected: question.type === "single" && other.trim() !== "" ? [] : draft.selected, other };
}

/** What keeps `draft` from being an answer: too few choices, too many, or too long words. */
export type Problem = { readonly kind: "few" | "many" | "long"; readonly bound: number };

export function problemOf(question: Question, { selected, other }: Draft): Problem | undefined {
	const words = other.trim();
	const { min, max } = bounds(question);
	const count = selected.length + (words === "" ? 0 : 1);
	if (isLonger(words, LIMITS.other)) return { kind: "long", bound: LIMITS.other };
	if (count < min) return { kind: "few", bound: min };
	return count > max ? { kind: "many", bound: max } : undefined;
}

/** The answers `drafts` make, one per question, the options in the question's order. */
export function answersOf(questions: readonly Question[], drafts: Readonly<Record<string, Draft>>): Answer[] {
	return questions.map(({ id, options }) => {
		const { selected, other } = draftOf(drafts, id);
		const words = other.trim();
		return {
			question: id,
			selected: options.map((option) => option.id).filter((option) => selected.includes(option)),
			...(words === "" ? {} : { other: words }),
		};
	});
}

/** Whether `answers` answer `questions`: each once and in order, with options it has and as many as it takes. */
export function areAnswers(questions: readonly Question[], answers: readonly Answer[]): boolean {
	return (
		answers.length === questions.length &&
		questions.every((question, index) => {
			const { question: id, selected, other } = answers[index]!;
			return (
				id === question.id &&
				new Set(selected).size === selected.length &&
				selected.every((option) => question.options.some((one) => one.id === option)) &&
				(other === undefined || (allowsOther(question) && other.trim() !== "")) &&
				problemOf(question, { selected, other: other ?? "" }) === undefined
			);
		})
	);
}

/** One answer in words: the labels of the options picked, then one's own words. */
export function wordsOf(question: Question, { selected, other }: Answer): string[] {
	const labels = question.options.filter(({ id }) => selected.includes(id)).map(({ label }) => label);
	return other === undefined ? labels : [...labels, other];
}

/** What the agent gets: the answers with the labels picked beside their ids, or why there are none. */
export const Outcome = obj({
	status: oneOf("answered", "declined", "expired", "closed"),
	answers: opt(
		arr(obj({ question: str(), selected: arr(obj({ id: str(), label: str() })), other: opt(str()) })),
	),
	note: opt(str()),
});
export type Outcome = Static<typeof Outcome>;

export function answeredWith(questions: readonly Question[], answers: readonly Answer[]): Outcome {
	return {
		status: "answered",
		answers: questions.map((question, index) => {
			const { selected, other } = answers[index]!;
			return {
				question: question.id,
				selected: question.options.filter(({ id }) => selected.includes(id)).map(({ id, label }) => ({ id, label })),
				...(other === undefined ? {} : { other }),
			};
		}),
	};
}

const NOTES = {
	declined: "The person dismissed the questions. Don't guess their answers: ask in plain text how to go on.",
	expired: "Nobody answered in time. Don't guess the answers.",
	closed: "The questions were closed without an answer. Don't guess the answers.",
} as const;

export const unanswered = (status: keyof typeof NOTES): Outcome => ({ status, note: NOTES[status] });
