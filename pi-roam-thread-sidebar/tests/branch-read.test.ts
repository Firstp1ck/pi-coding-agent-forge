// What a card may show of a branch read (`branch-read.ts`): only a finished read of the very scope it stands in.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { branchIn, readBranch, type StackAnswer } from "../src/branch-read.ts";

const on = (branch: string): StackAnswer => ({ kind: "done", value: { kind: "repository", stack: { branch } } });

/** A read whose answer the test gives when it likes, and what it told. */
function started() {
	const { promise, resolve, reject } = Promise.withResolvers<StackAnswer>();
	const told: (string | undefined)[] = [];
	const end = readBranch(
		() => promise,
		(branch) => told.push(branch),
	);
	return { resolve, reject, told, end, settled: () => promise.then(() => {}, () => {}) };
}

describe("a branch read", () => {
	it("tells the branch of a repository", async () => {
		const read = started();
		read.resolve(on("main"));
		await read.settled();
		assert.deepEqual(read.told, ["main"]);
	});

	it("tells no branch for a refusal, a broken call, no repository and a detached head", async () => {
		const answers: readonly StackAnswer[] = [{ kind: "failed" }, { kind: "done", value: { kind: "none" } }, on("")];
		for (const answer of answers) {
			const read = started();
			read.resolve(answer);
			await read.settled();
			assert.deepEqual(read.told, [undefined]);
		}
		const broken = started();
		broken.reject(new Error("the connection closed"));
		await broken.settled();
		assert.deepEqual(broken.told, [undefined]);
	});

	it("drops an answer that comes after it ended, so an older read never covers a newer one", async () => {
		const [older, newer] = [started(), started()];
		older.end();
		newer.resolve(on("feature/new"));
		await newer.settled();
		older.resolve(on("main"));
		await older.settled();
		assert.deepEqual([older.told, newer.told], [[], ["feature/new"]]);
	});
});

describe("what shows", () => {
	it("is what was read in this very scope, nothing in an equal, another or no scope", () => {
		const [first, second] = [
			{ session: "a", folder: "/repo" },
			{ session: "b", folder: "/repo" },
		];
		const read = { scope: first, branch: "main" };
		assert.equal(branchIn(read, first), "main");
		assert.equal(branchIn(read, second), undefined, "another session in the same folder");
		assert.equal(branchIn(read, { ...first }), undefined, "the same place held anew");
		assert.equal(branchIn(read, undefined), undefined, "the hold or the location is gone");
		assert.equal(branchIn(undefined, first), undefined);
	});
});
