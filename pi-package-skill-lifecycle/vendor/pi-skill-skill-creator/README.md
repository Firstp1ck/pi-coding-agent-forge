# Skill Creator

Draft reusable Agent Skills from successful work, then review them before making them available to your agent.

## Helpful when

- You have repeated a successful workflow at least three times.
- A costly troubleshooting procedure would be useful again.
- Notes or a `PATCH.md` contain a verified process worth turning into a skill.
- You want a reusable verification recipe for a project's important user workflows.

## What to share with your agent

- The successful notes or patch artifact and concrete evidence of reuse.
- The situations that should and should not trigger the skill.
- Whether you want a manual reference or a skill the model can discover.

## Try asking

> Draft a reusable skill from `notes/package-cleanup.md`. We have used this process successfully three times. Include tests and routing examples, keep the source notes sanitized, and leave the draft disabled for review.

The `skill_create_draft`, `skill_create_from_notes`, and `skill_create_from_patch` tools accept inline notes, a notes file, or a patch artifact. They require reusability evidence. You can also use the bundled Node.js commands; see [the reference](TECHNICAL.md#commands).

For application verification, ask: "Create a reusable verification skill for this project. Reuse its existing test harness, prove one important user journey, and leave the draft disabled for review."

## What you’ll get

- A draft with trigger examples, ordered steps, completion criteria, and verification guidance.
- Optional sanitized source references and generated contract tests.
- An optional package skeleton for a reviewed skill you intend to distribute.

## Keep in mind

Drafts normally go to `~/.pi/agent/drafts/skills/<skill-name>/`, or the equivalent directory beneath `PI_CODING_AGENT_DIR`. They are never installed or enabled automatically. Pi and OMP recursively discover skills in certain directories: writing there can expose an unreviewed draft. The tools refuse known discovered roots unless you explicitly approve the existing override. Protection includes static dangling links and OMP’s GitHub/OpenCode project directories. Blank custom-directory entries are ignored; literal `@` directory names retain their meaning. Review custom discovery configuration before choosing an output directory.

Path sanitization replaces home directory paths; it does **not** redact every secret. Share only non-secret source material and inspect generated files before enabling or distributing them.

## Install

This vendor is distributed inside the lifecycle package. For Pi:

```bash
pi install npm:@firstpick/pi-package-skill-lifecycle
```

For OMP, this vendor supports a local link to a retained package directory:

```bash
omp plugin link /absolute/path/to/pi-skill-skill-creator
```

Start a new session after linking. The enclosing lifecycle package has a separate integration gate; this vendor's checks do not establish combined bundle readiness.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, configuration, compatibility, and limitations, and [DEVELOPMENT.md](DEVELOPMENT.md) for contributor verification.
