---
name: git-pr-prompt
description: "Deprecated alias of pr; use pr. Write a short, plain-language PR description from the branch diff and save under dev/PR."
argument-hint: "[language: en|de]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Read whitespace-separated arguments in order and keep quoted phrases together. Expected form: `[language: en|de]`.

Create a PR description for the current branch in the language given by the first invocation argument (default `en` for English, `de` for German).

Read the commits and combined diff against the intended PR base. Use the existing PR's target or the base the user named. Fall back to the target repository's default branch when neither is known. Follow its contribution rules, required template headings, and attribution format. Use the `pr-writing` skill for the wording when available.

Open with the trigger, what happened, and what should happen. Explain how the patch changes that path and why any cross-component edits belong together. Where the format is open, a couple of short paragraphs usually cover a small fix. Link the issue or request when known. Use a closing keyword only for an issue this PR resolves.

Give the focused command or manual action and its observed result. Include the base result when available. Say which part ran in the app and which part a fixture simulated if that affects the claim. Credit supplied results to their source and name material checks that are still missing.

Save only the PR body to `dev/PR/<current-branch>.md` under the repository root. Do not publish it. Reply with the saved path rather than repeating the draft.
