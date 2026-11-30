# Skill Evaluator

Check Pi and Agent Skills packages before enabling, publishing, or relying on them, from Pi or Oh My Pi (OMP).

## Helpful when

- You need to catch broken frontmatter, missing files, or unsafe instructions.
- You want a quality report for a configured skill bank or selected directory.
- You want to run a trusted skill's tests and distinguish failures from warnings.

## What to share with Pi or OMP

Share the skill path or roots, whether tests are trusted enough to execute, and the desired report locations.

## Try asking

> Evaluate ./candidate-skills without running tests. Save JSON and Markdown reports and explain blocking failures before I enable anything.

## What you'll get

- Adds the `skill-evaluator` skill to Pi's skill library.
- Provides CLI commands and Pi tools:
  - `skill_eval_run <skill-path>` / `skill_eval_run` tool for one skill.
  - `skill_eval_all` / `skill_eval_all` tool for discovered skills.
- Produces both JSON and Markdown reports.
- Exits non-zero on blocking failures.
- Distinguishes blocking failures from warnings.

## Checks

Blocking failures:

- missing or invalid `name` / `description` frontmatter;
- missing bundled paths referenced from `SKILL.md`;
- destructive command patterns without nearby explicit confirmation language;
- malformed routing fixtures;
- present tests that fail or time out.

Warnings:

- vague or short descriptions that weaken routing;
- missing trigger, workflow, verification, or safety sections;
- Agent Skills portability issues that Pi explicitly tolerates;
- weak routing fixture keyword overlap;
- skipped or undiscoverable tests.

## Install

This is vendored inside `@firstpick/pi-package-skill-lifecycle`; install the parent package:

```bash
pi install npm:@firstpick/pi-package-skill-lifecycle
```

For a local OMP checkout, link this vendor directory and start a fresh session:

```bash
omp plugin link /absolute/path/to/pi-package-skill-lifecycle/vendor/pi-skill-skill-evaluator
```

OMP links are user-wide across projects. Keep the directory available. This evaluator targets the configured Pi/Agent Skills bank, not the entire native OMP inventory.

## How to use it

Ask for `skill_eval_run` with a skill path and `skipTests: true`. Review the report before allowing trusted tests. Both hosts expose the same two tools.

Evaluate one skill:

```bash
skill_eval_run /path/to/skill/SKILL.md \
  --skip-tests \
  --json-output /tmp/skill-eval.json \
  --markdown-output /tmp/skill-eval.md
```

Evaluate skills from an explicit root without reading user Pi settings:

```bash
skill_eval_all --no-settings --skill-root /path/to/skills \
  --skip-tests \
  --json-output /tmp/skill-eval-all.json \
  --markdown-output /tmp/skill-eval-all.md
```

Evaluate enabled skills from a selected Pi agent directory only when you intentionally want active-environment coverage:

```bash
skill_eval_all --enabled-only --agent-dir /path/to/pi-agent-dir
```

The Pi extension registers matching tools named `skill_eval_run` and `skill_eval_all` for agents.

`--no-settings` ignores settings, but still considers default Pi and Agent Skills roots. Use a separate home and explicit agent directory for a completely isolated audit.

## Test conventions

See `skills/skill-evaluator/references/TEST-CONVENTIONS.md` for the recommended test layout and routing fixture schema.

## Safety

**Target tests execute code.** Use `--skip-tests` or tool `skipTests: true` for untrusted skills. The evaluator itself does not modify skill sources, but target tests can change files. Safety checks are heuristics, not a sandbox.

Pi 1.6.0 cancellation can leave a child test running after the tool returns. Do not rely on cancellation to contain untrusted code.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, configuration, compatibility, security, and troubleshooting. Contributors can use [DEVELOPMENT.md](DEVELOPMENT.md).
