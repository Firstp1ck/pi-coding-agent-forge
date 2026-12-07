# Development guide: Agent memory skills

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package layout

Each skill lives in `skills/<name>/` with two files:

- `SKILL.md` — frontmatter (`name`, `description`, optional `argument-hint`, and `disable-model-invocation: true`) followed by the workflow instructions.
- `agents/openai.yaml` — the Codex policy with `policy.allow_implicit_invocation: false`.

`package.json` declares `"pi": {"skills": ["./skills"]}` and ships `skills` in `files`. There is no runtime extension or dependency. The npm name still contains `prompts` for continuity with the 0.1.x prompt-template releases.

Skills do not substitute placeholders. Each `SKILL.md` that takes input tells the agent to read "the invocation input": the text after the command, or the request in the invoking message. Do not reintroduce `$ARGUMENTS`, `$@`, `$1`, or `${...}` placeholders.

## Validation

From the package directory:

```bash
t3-build npm test
t3-build npm pack --dry-run --json
```

`npm test` runs `node scripts/sync-skill-aliases.mjs --check`, and `prepack` runs `npm test`. The check validates every skill:

- the frontmatter `name` matches the folder name;
- a `description` is present;
- `disable-model-invocation: true` is set;
- `agents/openai.yaml` matches the exact Codex policy text;
- no prompt-template placeholders remain;
- `package.json` has `pi` equal to `{"skills":["./skills"]}` and lists `skills` in `files`.

The script also generates and checks aliases from its alias map. This package's map is empty; the same script is shared in shape with the code-workflow, Git and PR, and release-docs skill packages, which do use aliases.

Confirm that all six skill folders appear in the pack output. There are no first-party dependency ranges to update.

## Skill delivery verification

To confirm a host loads a skill and passes its input, start one skill with an argument in each host and check that the result reflects the argument. On 2026-12-07 on Linux, `release-new 9.9.9` from the release-docs package produced the path `dev/RELEASES/RELEASE_v9.9.9.md` in Claude Code, Codex, Pi, OMP, and Antigravity. That run used live hosts rather than isolated homes. It proves loading and argument delivery, not model compliance with the workflow. Prefer disposable homes for repeat checks, and never run memory-writing skills against real memory during verification.
