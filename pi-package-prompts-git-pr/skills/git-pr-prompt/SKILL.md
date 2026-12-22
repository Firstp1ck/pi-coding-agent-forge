---
name: git-pr-prompt
description: "Deprecated alias of pr; use pr. Write a short, plain-language PR description from the branch diff and save under dev/PR."
argument-hint: "[language: en|de]"
disable-model-invocation: true
---

Write the description for the current branch's pull request and save it as a local draft. Do not push, open or edit a PR.

Input is the text after the command, or the request in the invoking message. The first argument is the language, `en` (default) or `de`.

## Find the change

- **Base:** the target of an existing PR (`gh pr view --json baseRefName,url`), then a base the user named, then the default branch. A stacked branch often targets another feature branch. If two bases are plausible, ask.
- **Diff:** `git diff <remote>/<base>...HEAD` and `git log <remote>/<base>..HEAD`. The local base branch may be old, so use the remote ref. Uncommitted work is not in the PR. Mention it in your reply.
- **Rules:** the repository's PR template, contribution guide and attribution format win over this skill. Keep required headings and delete template comments.

## Write the body

Use the `pr-writing` skill for the wording if it is available. Otherwise:

- Open with the problem: what triggers it, what happens, what should happen. Then say how the patch changes that. A reviewer must understand this without the chat. For a small fix, two short paragraphs are enough, with no invented headings.
- Describe the final result, not the history of commits. Say why edits in different components belong together, if they do.
- Name the check that was run and what it showed, including the result on the base if known. A test in the diff was added, not passed. If it affects the claim, say which part ran in the real app and which part a fixture simulated. Say who supplied a result you did not observe, and which important path was not checked.
- Use `Fixes #N` only when this PR resolves the issue. Otherwise link it.

## Save

Write only the body, without a title line, to `dev/PR/<branch>.md` under the repository root. Encode the branch as one file name, with `/` as `%2F`: `feat/example` becomes `dev/PR/feat%2Fexample.md`. The Git workflow tools read that name. On a detached HEAD, stop and ask for the branch.

Reply with the path, a proposed title and any claim that still needs evidence. Do not repeat the draft.
