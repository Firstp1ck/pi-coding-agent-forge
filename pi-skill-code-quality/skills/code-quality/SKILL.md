---
name: code-quality
description: Review code quality, clean up or refactor code without changing its behavior, remove duplication, or plan a code migration. Includes an optional scanner that measures a change before and after cleanup. For dedicated quality work; routine edits follow the project's normal rules.
license: MIT
compatibility: Guidance needs only access to the code. The optional scanner needs Node.js, and Git for comparisons (Linux, macOS, and Windows; optional structural analyzers verify an explicit trusted executable and exact version cross-platform, plus a pinned SHA-256 on Windows x64).
---

# Code quality

The result is code that is easier to change and still does the same thing, or a short list of findings that would make it so. A smaller diff, fewer lines or a better metric is not the goal.

First settle which job this is:

| Request | You deliver | You may edit |
| --- | --- | --- |
| Review, audit, "what do you think of" | Findings with evidence | No, and no formatter that rewrites files |
| Clean up, simplify, refactor | The change, plus proof that behavior held | The named code and its tests |
| Plan a refactor or migration | Steps with a check for each | No |

For an edit job, ask before you change a public interface, add a dependency or clean up code outside the request. Make other improvements directly instead of listing them.

## Find problems worth fixing

A finding needs a cost you can point to: a bug it allows, a policy that must be edited in several places, or a caller that must know internal order. Name the file and line, that cost, and the smallest fix. Without such a cost, leave the code alone. "The code is fine as it is" is a valid result.

These usually look like cleanup and are not:

- **Similar code with different owners.** Two validators that match today may follow different rules tomorrow. Merge them only when they must always change together.
- **A guard that seems redundant.** Before you remove a check, wrapper, retry or odd branch, find out who relies on it: callers, `git log -S`, tests. If you cannot tell, keep it and say so.
- **An error path that got shorter.** Compare what callers see on failure before and after: error type, message, return value, cleanup and partial writes.
- **Splitting by size.** Split a function because it has two jobs, not because it is long.

## Change it safely

1. Look at staged, unstaged and untracked work first. In a dirty tree, `HEAD` is not your starting point, so a diff against it credits you with someone else's edits. Note what was already there.
2. Run the relevant tests before you edit. Record failures that already exist.
3. If nothing protects the behavior you are about to move, write a test for the current behavior first, including one failure case.
4. Keep structural changes apart from behavior changes. If you find a bug during a refactor, report it or fix it as its own step. Do not fix it silently.
5. Rerun the same checks and read the final diff. To undo a failed step, reverse only your own edits. Never reset or restore files that hold the user's work.

Do not weaken a test or regenerate a snapshot to get a pass. If expected output changed, behavior changed.

Example of a useful close:

> Merged the three copies of the retry delay in `client.ts`, `upload.ts` and `sync.ts` into `retryDelay()`. `poll.ts` looks the same but has no upper limit on purpose (commit 4f1c2aa), so I left it. The 41 client and sync tests passed before and after. Not run: the upload integration tests, which need a bucket.
> Found while reading: `sync.ts:88` retries on 401. I did not change it.

## Measure only when it answers a question

The scanner helps when a change spans several modules and you need to separate the size of the feature from the effect of the cleanup. Skip it for a small edit.

Run it from the target repository, with this skill's directory as `<skill-dir>`. `--out` must be a new file outside every scope (for example under a scratch directory `<temp-dir>`):

```bash
node <skill-dir>/scripts/scan.mjs snapshot --scope src --include-untracked --format json --out <temp-dir>/s0.json
node <skill-dir>/scripts/scan.mjs compare --before <temp-dir>/s0.json --after <temp-dir>/s2.json
node <skill-dir>/scripts/scan.mjs scan --base HEAD --scope src --include-untracked
```

- Take S0 before your first edit, S1 when the work is complete and S2 after cleanup, always with the same options. If you have no S0, say that. You cannot rebuild it from `HEAD` in a dirty tree.
- Scopes are relative to the repository root, even from a subdirectory. A wrong path gives `Capture coverage: complete` with 0 physical lines, so check that number first.
- Without `--include-untracked`, new files are missing from the numbers.
- Exit 0 means a report was written, not that the code is good. Exit 2 means there is no report.
- Expected metrics reported as `partial` or `unavailable` (because an analyzer failed, timed out, or was skipped) are never a clean result. Note separately that complexity, analyzer-defined SLOC, and erosion are not implemented by this scanner (always reported unavailable), and raw line counts are not a substitute for them.

An increase is a place to look, not a defect.

## Read more when needed

- [Refactors and migrations](references/refactoring.md): before a refactor in several steps, a cutover, or any change to stored data. A Git revert does not undo written data.
- [Tests](references/testing.md): before you write or delete tests.
- [Measurements](references/measurement-guide.md): when a scanner report is partial or snapshots do not match.
- [Language examples](references/language-checks.md): only when the user wants a lint or compiler profile for Rust, TypeScript or Python.
- [Scanner options and safety](references/scanner.md): before you use an optional analyzer or save output.
