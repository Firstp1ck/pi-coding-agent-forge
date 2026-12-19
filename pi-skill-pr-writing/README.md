# PR Writing

Write pull request titles and descriptions that a busy maintainer can review in a minute.

## Helpful when

- Your agent finished a fix and is about to write "This PR updates several files to improve..."
- A repo like T3 Code or Pi closes PRs that lack evidence, and you want yours to show the failing-before, passing-after proof.
- You have a perf change and need a before/after table that says how you measured it.

## What to share with your agent

- The branch or diff, and the base branch
- The issue or maintainer request the PR answers
- What you ran to check it, with the output, screenshots, or timings you have
- What you could not test

## Try asking

> Write the PR description for this branch against main. The repo has a PR template, so keep its headings. The flaky test failed in CI runs 4391 and 4402, and I forced the race locally with a 300 ms delay.

## What you'll get

- A conventional-commit title that states the outcome, such as `fix(web): mic button always sits next to send`
- A body sized to the diff: two paragraphs for a small fix, Problem, Change, Scope, and Verification for a normal one
- A "Not checked" line that names what is still unverified, instead of a vague "tests pass"

## Keep in mind

The skill only writes text. It does not open, push, or edit a PR. Pair it with your PR workflow, such as `/pr` or `file-pr`, for that. A repo's own `CONTRIBUTING.md` and PR template always win over the skill's defaults.

## Install

```bash
pi install npm:@firstpick/pi-skill-pr-writing
```

Start a fresh Pi session after installation. Ask Pi to use `pr-writing` with your branch, base branch, and actual verification results, or invoke `/skill:pr-writing`.

### OMP 19.2.1

With a local checkout of this package, run:

```bash
omp plugin link /absolute/path/to/pi-skill-pr-writing
omp read skill://pr-writing
```

The link applies to your OMP user across projects. Keep the checkout at that path while you use it. Start a fresh OMP session in your target repository, then ask:

> Use pr-writing to draft the title and description for this branch against main. Follow the repository's PR template, include only the checks I actually ran, and name anything unverified. Leave the result as text for review.

The read command displays the instructions without contacting a model. Using an agent to draft text needs your separately configured provider.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for the sources, the full rule set, compatibility, and limitations.

## Related packages

[Git and PR skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-git-pr/README.md) · [Unslop prose editing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-unslop/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
