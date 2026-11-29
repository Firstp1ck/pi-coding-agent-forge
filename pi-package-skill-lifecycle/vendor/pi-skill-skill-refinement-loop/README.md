# Skill Refinement Loop

Turn a skill failure or user correction into an evidence-based proposal you can review before changing the skill.

## Helpful when

- A skill omits citations, checks, or approval steps you expected.
- A skill-specific test fails and you want to record the failure pattern.
- Repeated corrections suggest a reusable change to a skill's instructions.

## What to share with Pi or OMP

- The affected skill, observed failure, and concrete evidence.
- Your root-cause hypothesis, proposed change, and regression check, if known.
- The configured Pi skill location and a safe proposal destination when the defaults do not fit.

## Try asking

> The code-evidence skill returned no exact citations when I requested two. Create a dry-run refinement proposal using the failed assertion and my correction. Propose a regression check; wait for review before applying anything.

The agent uses `skill_refinement_plan`. Start with `dryRun=true` to preview. Run again without dry run to save the proposal and append a short per-skill memory note. Review the evidence and verification steps before separately authorizing any source change.

## What you'll get

- A PATCH.md-style proposal with evidence, a root-cause hypothesis, suggested scope, and verification steps.
- An append-only memory entry by default; use `writeMemory=false` to skip it.
- Protection against overwriting a proposal unless you explicitly request `overwrite=true`.

## Keep in mind

Planning does not approve or apply skill edits, enablement, pruning, or publishing. Avoid secrets in evidence: saved proposals and memory contain the supplied text. Choose proposal paths outside your active skill files and separate from the skill’s memory file.

Both hosts maintain your configured **Pi/Agent Skills bank** and shared Pi memory. This package does not enumerate or migrate your complete native OMP bank. Memory defaults to `~/.pi/agent/memory/skills/`; `PI_CODING_AGENT_DIR` selects a different shared bank.

## Install

This vendor is included in the lifecycle bundle:

```bash
pi install npm:@firstpick/pi-package-skill-lifecycle
```

For a retained local copy in OMP, link this vendor directory and start a fresh session:

```bash
omp plugin link /path/to/pi-package-skill-lifecycle/vendor/pi-skill-skill-refinement-loop
```

Keep the enclosing lifecycle bundle available for its shared policy reference.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, storage controls, compatibility, and limitations. Contributors can use [DEVELOPMENT.md](DEVELOPMENT.md).
