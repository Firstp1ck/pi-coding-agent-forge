# Development guide: Git and PR skills

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contract

`skills/` contains seven canonical skills and three generated, deprecated aliases: `git-pr-prompt` (of `pr`), `git-branch-name-prompt`, and `git-staged-msg-prompt`. Each skill folder holds:

- `SKILL.md` — frontmatter (`name`, `description`, optional `argument-hint`, and `disable-model-invocation: true`) followed by the workflow instructions.
- `agents/openai.yaml` — the Codex policy with `policy.allow_implicit_invocation: false`.

`package.json` declares `"pi": {"skills": ["./skills"]}`. There is no runtime extension, host adapter, or dependency. The npm name still contains `prompts` for continuity with the 0.1.x prompt-template releases, which shipped `commands/*.md`.

Skills do not substitute placeholders. Each `SKILL.md` that takes input tells the agent to read "the invocation input". `check-pr`, `git-staged-msg`, and `pr` read whitespace-separated arguments in order with quoted phrases kept together. Do not reintroduce `$ARGUMENTS`, `$@`, `$1`, or `${...}` placeholders. Preserve the repository-root shell snippets and literal `$REPO_ROOT` references in `skills/git-staged-msg/SKILL.md` and `skills/git-branch-name/SKILL.md`; the placeholder check does not match them.

## Aliases

The aliases were added because Guided Git Workflow registers `/pr`, `/git-branch-name`, and `/git-staged-msg` as extension commands, and Pi dispatched extension commands before prompt templates. Skills are reached under `/skill:` in Pi and OMP, so that collision no longer applies there. The aliases are kept so existing names keep working and as a fallback on hosts that start skills with a bare `/<name>`. They are deprecated and stay generated so the alias check still covers them.

Each alias `SKILL.md` is byte-identical to its canonical skill except for the `name:` line and a `description:` prefixed with `Deprecated alias of <canonical>; use <canonical>.`; its `agents/openai.yaml` is the standard Codex policy. `scripts/sync-skill-aliases.mjs` owns the map. Edit only the canonical skill, then regenerate:

```bash
t3-build npm --prefix pi-package-prompts-git-pr run sync:aliases
```

Never edit an alias by hand, and do not remove or intercept the extension commands.

## Local checks

From the repository root, use the host build launcher when available:

```bash
t3-build npm --prefix pi-package-prompts-git-pr test
t3-build npm pack ./pi-package-prompts-git-pr --dry-run --json
git diff --check -- pi-package-prompts-git-pr
```

`npm test` runs `node scripts/sync-skill-aliases.mjs --check` and `tests/git-staged-msg.test.mjs`; `prepack` runs `npm test`. The alias check fails when:

- an alias is missing or differs from its canonical skill anywhere other than the `name:` line and the deprecation prefix of its `description:`;
- a skill's frontmatter `name` does not match its folder, or `description` is missing;
- `disable-model-invocation: true` is missing;
- `agents/openai.yaml` differs from the exact Codex policy text;
- a `$ARGUMENTS`, `$@`, `$N`, or `${...}` placeholder remains;
- `package.json` `pi` is not `{"skills":["./skills"]}` or `files` does not include `skills`.

`tests/git-staged-msg.test.mjs` checks the file contracts that Guided Git Workflow and the Web UI share with these skills: repository-root output paths, the blank line after the commit subject, and percent-encoded branch file names under `dev/PR`.

The npm file list includes `skills`, `scripts`, `tests`, README, TECHNICAL, DEVELOPMENT, and LICENSE. The tests ship so `npm test` also runs inside an extracted archive. Inspect the pack output for all ten skill folders, the script, the test, and all three documentation layers. Check relative Markdown links and balanced code fences before committing.

## Skill delivery verification

To confirm a host loads a skill and passes its input, start one skill with an argument in each host and check that the result reflects the argument. On 2026-12-07 on Linux, `release-new 9.9.9` from the release-docs package produced the path `dev/RELEASES/RELEASE_v9.9.9.md` in Claude Code, Codex, Pi, OMP, and Antigravity. That run used live hosts rather than isolated homes. It proves loading and argument delivery, not model compliance or correct Git and PR actions.

For repeat checks with this package, prefer disposable homes and a throwaway repository. `git-staged-msg de never` or `pr de` are good probes because their output files show whether the arguments arrived. Do not run skills that change code or reach a Git host against real repositories without authorization. When changing a skill body, compare it with the previous Git revision to catch accidental policy changes.
