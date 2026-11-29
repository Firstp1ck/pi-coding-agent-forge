---
name: pr-writing
description: Agents should invoke this skill whenever they write, draft, or revise a pull request title or description, including when a PR workflow such as /pr, file-pr, or full-stop asks for one. Produces short, evidence-first PR text in the style of the T3 Code and Pi maintainers, with outcome titles, Problem/Change/Scope/Verification bodies, and stated limits.
license: MIT
compatibility: Portable Agent Skills-style skill. Guidance only. No tools, scripts, or dependencies. It does not create, push, or edit PRs by itself.
---

# Writing a pull request

A PR description exists so a reviewer can decide fast. They want to know what was broken, what you changed, why that change is the right size, and how you know it works. Everything else is noise.

This guide is distilled from merged PRs by the T3 Code maintainers (Julius Marminge, Theo Browne) and the Pi maintainer (Mario Zechner), plus the contribution rules both projects publish. See [references/examples.md](references/examples.md) for annotated excerpts.

## Before you write

1. Read the target repo's `CONTRIBUTING.md`, `AGENTS.md`, and `.github/pull_request_template.md`. Their rules win over this guide. Keep the template's headings and delete its comments.
2. Read the combined diff against the PR's intended base. A stacked PR may target another feature branch. Describe what the final patch delivers.
3. Identify the outcome that ties the edits together. A store change, translated warning, and regression test can all be necessary to preserve a draft when storage is full. Suggest a split when an edit would still be worth shipping on its own.
4. Gather the reproduction, checks, and observed results. Attribute evidence supplied by the author, CI, or a reviewer. A test added in the diff tells you what it asserts. A run tells you whether it passed.

## Title

Use the repo's commit convention, usually `type(scope): summary`. Choose the scope that owns the behavior. Keep the normal spelling of product names, flags, and errors.

State the outcome a user or reviewer will see, not the code you touched:

- Good: `fix(web): mic button always sits next to send`
- Good: `perf(server): long threads open 2 to 6x faster from a cold cache`
- Good: `test(desktop): two-account callback test uses two distinct ports`
- Weak: `fix: update ChatInput component layout logic`
- Weak: `Improve performance of thread loading`

A plain change description is fine for internal or library work (`fix(tui): shorten image fallback paths and clamp width`). A performance number in the title needs a measurement for the named workload. Reverts keep git's default title.

## Pick the size of the body

Keep every required template heading, even for a one-line fix. A sentence under each can be enough. Where the repo leaves the format open, a small fix usually needs two short paragraphs covering the symptom, change, and check. For a larger change, the four headings below help reviewers find the reasoning and evidence. Add a table or design note when it answers a specific review question.

## The four sections

### Problem

Start with the trigger, what happened, and what should have happened. Explain the cause when the evidence establishes it.

- Name the exact failure: the test name, error string, panic location, timing, memory figure, or the CI runs where it happened.
- Say how you found it and how often it happens ("5 of 20,000 back-to-back bind/close pairs returned the same port").
- Explain the cause as a short trace: what calls what, and where it goes wrong. Cite the commit or PR that introduced a regression.
- For a feature, state the user's problem in one or two sentences ("A long password typed on a phone keyboard is easy to get wrong").

### Change

How the diff fixes the problem.

- Lead with the one sentence a reviewer must remember.
- Use one bullet per component or mechanism, saying what it does now. Name functions, flags, and files in backticks when they help a reviewer find the change. Do not list every file touched.
- When the fix spans server, client, and tests, say why each part is needed for this same fix.
- Mark scope limits plainly: "Test-only.", "No migration and no new index.", "Production code is unchanged."
- Mention side changes a reviewer would trip over, such as an updated `AGENTS.md` or removed workaround.

### Scope

Why this PR exists and is allowed.

- Use a closing keyword such as `Fixes #213` when the PR resolves the issue. Use an ordinary link for related work or a maintainer request.
- For a small obvious fix with no issue, say why it needs none ("the CI runs above show the failure").
- Point to related or prior PRs that touched the same behavior.

### Verification

What you ran and what you saw. "Tests pass" alone is not evidence.

- For a bug fix, give the result of the same reproduction on the actual base and the proposed change when available. Name the path exercised and any part the test simulated.
- For a race, explain what can produce that timing in the app or CI. A forced pause can reproduce a test failure even when the real listener returns immediately.
- For performance, give the workload, before/after measurements, and a check that both runs returned equivalent results. A faster server function supports a claim about that function. A claim about UI latency needs a measurement through the UI.
- For UI, embed before/after screenshots side by side and link a short recording when motion or timing matters. Upload evidence to the PR. Never commit PR-only assets.
- List the focused checks you ran with their result. Broad repo-wide checks are optional unless the repo requires them.
- If a material path was unverified, say which one and why. For a cross-platform layout change, name the platforms actually rendered and compared.

## Optional sections

- **Measured**: a before/after table. Columns are the scenario, then before and after.
- **Not in this change**: known related problems left out on purpose, each with one reason. Do not repeat items.
- **Why X and not Y**: one paragraph when you rejected an obvious alternative or a competing PR.
- **Credit**: name the person who reported or reproduced the bug.

## Agent attribution

When an agent did the work, end with one line naming the model and harness, for example "Made by Claude Opus 5.5 in Claude Code (T3 Code)." Add a review line if a separate model reviewed it ("Reviewed with sol-loop: 1 pass with GPT-6.1 Sol."). Follow the repo's rule if it asks for a different format, and follow the harness's attribution footer when one is required. Some projects reject PRs from specific models, so check `CONTRIBUTING.md`.

## Voice

- Plain, direct, technical. Write for a busy maintainer who knows the codebase.
- First person is fine for what you did ("I built the crate against a local copy of zbus"). Mario writes PRs as notes to a colleague ("This implements the abstraction @mitsuhiko and I talked about on a call today").
- Present tense for the new behavior ("The field now has the usual eye icon").
- Numbers over adjectives. "About 3x less" beats "significantly faster".
- No emojis, no cheerful filler, no "This PR aims to". Apply the `unslop` skill if it is available.
- Keep short answers under the repository's required headings.

## Do not

- Paste the agent's work log. "Watched the PR to green, CodeRabbit posted two findings" belongs in a PR comment or nowhere.
- List changed files as the description of the change.
- Claim checks you did not run, or say "should work".
- Copy the issue text back into the PR.
- Edit `CHANGELOG.md` when the repo says maintainers own it.
- Bundle a refactor, a formatting pass, or a second fix "while you were there".

## Final check

- [ ] The title states the outcome in the repo's commit format.
- [ ] The body size matches the diff.
- [ ] Problem names the trigger and observed symptom. Any stated cause has supporting evidence.
- [ ] Change explains the mechanism and why each part is needed.
- [ ] The issue or request is linked, or the reason it is not is stated.
- [ ] Verification shows base-fails and branch-passes evidence, or says what is unverified.
- [ ] UI changes have before/after evidence uploaded to the PR.
- [ ] Repo template headings are kept and its comments removed.
- [ ] No work log, file list, emojis, or invented results.
