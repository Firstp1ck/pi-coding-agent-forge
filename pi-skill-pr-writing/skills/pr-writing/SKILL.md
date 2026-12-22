---
name: pr-writing
description: Write or revise a pull request title and description. Use whenever a PR text is needed, including when another PR workflow asks for one. Gives an outcome title and a short, evidence-first body that names what was not verified.
license: MIT
compatibility: Portable Agent Skills-style skill. Guidance only. No tools, scripts, or dependencies. It does not create, push, or edit PRs by itself.
---

# Writing a pull request

A reviewer wants to decide fast: what was broken, what happens now, why the change has this size, and how you know it works. Write for a maintainer who knows the code and has not seen your session.

The result is a title and a body as text. Opening or editing the PR and uploading files to it are separate steps that need the user's request. When a screenshot or recording belongs in the body, put a clear marker there and list the file for upload. Never commit files that only the PR needs.

## Read first

1. The repository's PR template, `CONTRIBUTING.md` and `AGENTS.md`. They win over this guide. Keep every template heading in order, fill it even if one sentence is enough, and delete the template's comments. Some projects reject agent-written PRs or certain models, so look for that rule.
2. The combined diff against the PR's real base. A stacked PR may target another feature branch. Describe the final patch, not its commits or abandoned attempts.
3. The evidence: reproduction, checks and their output. A test in the diff tells you what it asserts. Only a run tells you whether it passed. Say who supplied a result you did not see yourself.

If two edits would each be worth shipping alone, suggest a split instead of a longer body.

## Title

Use the repository's commit convention, usually `type(scope): summary`. State the outcome a user or reviewer sees, not the code you touched:

- Good: `fix(web): mic button always sits next to send`
- Good: `perf(server): long threads open 2 to 6x faster from a cold cache`
- Weak: `fix: update ChatInput component layout logic`

Internal work can name the change: `fix(tui): shorten image fallback paths and clamp width`. A number needs a measurement of the workload it names. A revert keeps Git's default title.

## Body

Without a template, a small fix gets two short paragraphs: symptom and cause, then change and check. A larger change gets these four headings.

**Problem.** Start with the trigger, what happened, and what should have happened. Name the exact failure: test name, error text, timing, CI run, how often. Give a cause only when the evidence shows it, as a short trace of what calls what, and cite the commit or PR that introduced a regression. Otherwise write that it is suspected. For a feature, state what the user cannot do today.

**Change.** Lead with the one sentence a reviewer must remember. Then one bullet per mechanism, saying what it does now. If the fix spans several components, say why each part is needed. State limits plainly: "Test-only.", "No migration." Mention side changes a reviewer would trip over. Do not list files.

**Scope.** Link the issue: `Fixes #213` when the PR resolves it, a plain link when it is only related. If there is none, say why in half a sentence. Link earlier PRs that touched the same behavior. Name known problems you left out on purpose, each with one reason.

**Verification.** What you ran and what you saw. "Tests pass" is not evidence.

- Bug fix: the same reproduction on the base and on this branch. If you only ran one side, say so.
- Race: say what produces the timing in the real app. A pause forced by a fixture proves the test, not the bug.
- Performance: workload, before and after, and that both sides returned the same result. A faster server function says nothing about UI latency until you measure through the UI.
- UI: before and after images side by side, and a link to a short recording when motion or timing matters.
- End with "Not verified:" and the paths or platforms you did not run, each with the reason. For a layout change across platforms, name the ones you rendered and compared. Leave it out only when nothing material is missing.

Add a table of measurements (scenario, before, after), or one paragraph on why an obvious alternative lost, only when it answers a question the reviewer will have.

[references/examples.md](references/examples.md) has annotated real PRs. Open it for a race, a performance change, or several regressions in one PR.

## Example

> Saving a draft while the browser storage is full loses the text. The store catches the quota error and still marks the draft as saved, so the editor clears it.
>
> The store now returns the failure. The editor keeps the text and shows the existing storage warning. Existing drafts are not touched.
>
> With storage filled to the limit, the draft disappears on `main` and stays on this branch. `drafts.test.ts` covers the same path and passes. Not verified: Safari, which reports quota errors differently.

## Attribution

When an agent did the work, end with one line that names the model and harness you really run in: "Made by MODEL in HARNESS." Use the footer your harness or the repository requires instead, if there is one. Add a review line only if a separate review happened.

## Leave out

Apply the `unslop` skill if it is available.

- The work log: "Watched CI to green, the bot posted two findings."
- The issue text, copied back.
- Praise for the change, emojis, "This PR aims to".
- "Should work", and any check that did not run.
