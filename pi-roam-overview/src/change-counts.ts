import type { CHANGE_KINDS, ChangeBreakdown, Totals } from "./contract.ts";

type Kind = (typeof CHANGE_KINDS)[number];

const GENERATED_DIR = /^(?:dist|build|out|coverage|node_modules|vendor|generated|__generated__|\.next|\.nuxt)$/;
const LOCKFILE =
	/^(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|cargo\.lock|gemfile\.lock|pipfile\.lock|poetry\.lock|uv\.lock|flake\.lock|go\.sum)$/;
const TEST_DIR = /^(?:tests?|__tests__|__snapshots__|specs?|e2e)$/;
const DOC_DIR = /^(?:docs?|documentation)$/;
const BUILD_INPUT = /^(?:cmakelists|requirements(?:[-_.].+)?|constraints(?:[-_.].+)?)\.txt$/;

function kindOf(path: string): Kind {
	const parts = path.toLowerCase().split("/");
	const name = parts.pop() ?? "";
	if (
		parts.some((part) => GENERATED_DIR.test(part)) ||
		LOCKFILE.test(name) ||
		/\.(?:generated|gen|min|pb)\.|\.map$|_pb2\.py$/.test(name)
	)
		return "generated";
	if (parts.some((part) => TEST_DIR.test(part)) || /(?:[._-](?:test|spec)\.[^.]+$|^test_.+\.py$|\.snap$)/.test(name))
		return "tests";
	if (
		parts.some((part) => DOC_DIR.test(part)) ||
		/\.(?:md|mdx|markdown|rst|adoc)$|^(?:readme|changelog|license|licence|notice|copying)(?:\.|$)/.test(name) ||
		(name.endsWith(".txt") && !BUILD_INPUT.test(name))
	)
		return "docs";
	return "code";
}

/** Aggregate complete `--numstat -z` records only. A rename uses its destination; binaries count only as files. */
export function changesOf(...streams: string[]): { totals: Totals; breakdown: ChangeBreakdown } {
	const totals = { files: 0, additions: 0, deletions: 0 };
	const breakdown = {
		code: { additions: 0, deletions: 0 },
		tests: { additions: 0, deletions: 0 },
		generated: { additions: 0, deletions: 0 },
		docs: { additions: 0, deletions: 0 },
	};
	for (const stream of streams) {
		const records = stream.split("\0");
		const end = records.length - 1; // The bounded shell output may end halfway through the last record.
		for (let index = 0; index < end; index++) {
			const stat = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(records[index] ?? "");
			if (stat === null) continue;
			let path = stat[3] ?? "";
			if (path === "") {
				index += 2; // A rename/copy has an empty path followed by the old and new paths.
				if (index >= end) break;
				path = records[index] ?? "";
			}
			const additions = Number(stat[1]) || 0;
			const deletions = Number(stat[2]) || 0;
			const category = breakdown[kindOf(path)];
			category.additions += additions;
			category.deletions += deletions;
			totals.files++;
			totals.additions += additions;
			totals.deletions += deletions;
		}
	}
	return { totals, breakdown };
}
