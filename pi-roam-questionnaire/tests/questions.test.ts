// The questions and answers as data: what is refused, how picking and typing work together, what the agent gets.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import {
	Answer,
	answeredWith,
	answersOf,
	areAnswers,
	draftOf,
	EMPTY,
	LIMITS,
	pick,
	problemOf,
	type Question,
	Questions,
	wordsOf,
	write,
	wrongQuestions,
} from "../src/questions.ts";

const single: Question = {
	id: "db",
	prompt: "Which database?",
	type: "single",
	options: [
		{ id: "sqlite", label: "SQLite", recommended: true },
		{ id: "pg", label: "PostgreSQL" },
	],
};
const multi: Question = { ...single, id: "checks", type: "multi", minSelections: 1, maxSelections: 2 };

describe("questions", () => {
	it("are taken as the schema and the rules say, else refused with what is wrong", () => {
		assert.equal(checkValue(Questions, [single, multi]), undefined);
		assert.equal(wrongQuestions([single, multi]), undefined);
		assert.notEqual(checkValue(Questions, []), undefined);
		assert.notEqual(checkValue(Questions, [{ ...single, options: [] }]), undefined);
		assert.match(wrongQuestions([single, single])!, /two questions have the id "db"/);
		assert.match(wrongQuestions([{ ...single, options: [single.options[0]!, single.options[0]!] }])!, /two options/);
		assert.match(wrongQuestions([{ ...single, minSelections: 1 }])!, /is single/);
		assert.match(wrongQuestions([{ ...multi, minSelections: 3 }])!, /at least 3 .* at most 2/);
		assert.match(wrongQuestions([{ ...multi, allowOther: false, minSelections: 3, maxSelections: 9 }])!, /at most 2/);
	});
});

describe("a draft", () => {
	it("of a single question holds one option or one's own words, never both", () => {
		const picked = pick(single, pick(single, EMPTY, "pg"), "sqlite");
		assert.deepEqual(picked, { selected: ["sqlite"], other: "" });
		const typed = write(single, picked, "DuckDB");
		assert.deepEqual(typed, { selected: [], other: "DuckDB" });
		assert.deepEqual(pick(single, typed, "pg"), { selected: ["pg"], other: "" });
		assert.deepEqual(write(single, picked, "  "), { selected: ["sqlite"], other: "  " }, "blanks replace nothing");
		assert.equal(problemOf(single, EMPTY)?.kind, "few");
		assert.equal(problemOf(single, typed), undefined);
	});

	it("is found by any id, also one every object has, and a question may take no choice at all", () => {
		for (const id of ["constructor", "__proto__", "toString"]) {
			assert.deepEqual(draftOf({}, id), EMPTY);
			const odd = { ...single, id };
			assert.equal(checkValue(Questions, [odd]), undefined);
			const drafts = { ...{}, [id]: pick(odd, EMPTY, "pg") };
			assert.deepEqual(draftOf({ ...drafts }, id).selected, ["pg"]);
			assert.ok(areAnswers([odd], answersOf([odd], drafts)));
		}
		const none = { ...multi, minSelections: 0, maxSelections: 0 };
		assert.equal(checkValue(Questions, [none]), undefined);
		assert.equal(wrongQuestions([none]), undefined);
		assert.ok(areAnswers([none], answersOf([none], {})));
	});

	it("of a multi question counts one's own words as a choice, within its bounds", () => {
		const both = pick(multi, pick(multi, EMPTY, "pg"), "sqlite");
		assert.equal(problemOf(multi, both), undefined);
		assert.deepEqual(problemOf(multi, write(multi, both, "mine")), { kind: "many", bound: 2 });
		assert.deepEqual(pick(multi, both, "pg").selected, ["sqlite"]);
		assert.equal(problemOf({ ...multi, minSelections: undefined } as unknown as Question, EMPTY), undefined);
		assert.equal(problemOf(single, write(single, EMPTY, "x".repeat(4_001)))?.kind, "long");
	});
});

describe("one's own words", () => {
	it("are too long for the page and the server exactly where the schema refuses them, an emoji one character", () => {
		for (const character of ["a", "語", "🧪"])
			for (const [fits, length] of [
				[true, LIMITS.other],
				[false, LIMITS.other + 1],
			] as const) {
				const drafts = { db: write(single, EMPTY, character.repeat(length)) };
				const answers = answersOf([single], drafts);
				const saying = `${length} times ${character}`;
				assert.equal(problemOf(single, drafts.db) === undefined, fits, saying);
				assert.equal(checkValue(Answer, answers[0]) === undefined, fits, saying);
				assert.equal(areAnswers([single], answers), fits, saying);
			}
	});
});

describe("answers", () => {
	const drafts = { db: write(single, EMPTY, " DuckDB "), checks: { selected: ["pg", "sqlite"], other: "" } };
	const answers = answersOf([single, multi], drafts);

	it("follow the questions' order and fit them", () => {
		assert.deepEqual(answers, [
			{ question: "db", selected: [], other: "DuckDB" },
			{ question: "checks", selected: ["sqlite", "pg"] },
		]);
		assert.ok(areAnswers([single, multi], answers));
		assert.deepEqual(wordsOf(multi, answers[1]!), ["SQLite", "PostgreSQL"]);
	});

	it("are refused when they don't: missing, in another order, unknown or doubled options, words not allowed", () => {
		const no = (questions: Question[], given: typeof answers) => assert.ok(!areAnswers(questions, given), JSON.stringify(given));
		no([single, multi], answers.slice(0, 1));
		no([multi, single], answers);
		no([single], [{ question: "db", selected: ["mysql"] }]);
		no([single], [{ question: "db", selected: ["pg", "sqlite"] }]);
		no([multi], [{ question: "checks", selected: ["pg", "pg"] }]);
		no([{ ...single, allowOther: false }], [{ question: "db", selected: [], other: "DuckDB" }]);
		no([single], [{ question: "db", selected: ["pg"], other: "  " }]);
	});

	it("reach the agent with the labels beside the ids", () => {
		assert.deepEqual(answeredWith([single, multi], answers), {
			status: "answered",
			answers: [
				{ question: "db", selected: [], other: "DuckDB" },
				{ question: "checks", selected: [{ id: "sqlite", label: "SQLite" }, { id: "pg", label: "PostgreSQL" }] },
			],
		});
	});
});
