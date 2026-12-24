---
name: skill-creator
description: Draft a reusable Agent Skill from a workflow that worked, notes or a PATCH.md file, or a recipe for verifying a specific application. Checks that a skill is worth having and leaves the draft disabled for review.
license: MIT
---

# Skill Creator

Write a skill that makes a capable agent do measurably better than it would without it. If you cannot name what it would otherwise get wrong, do not write the skill.

## Is it worth a skill?

Accept one of these: the workflow succeeded three times, it is expensive or risky enough that repeating the mistakes costs more than the skill, or it will clearly recur across projects. Then look at existing skills, because extending one beats adding a near-duplicate.

Otherwise say so and propose the right place: a short note, a troubleshooting entry, or the project's own documentation. For enabling, moving or publishing, the rules are in `../../../../references/SKILL-LIFECYCLE-POLICY.md`.

For a skill that verifies one application, follow [references/PROJECT-VERIFICATION.md](references/PROJECT-VERIFICATION.md) as well. Only in this mode may a blocked, unproven procedure become a draft, clearly marked as incomplete. A request to test the app once is not a request for a skill.

## Workflow

1. **Collect what worked.** Read the session, notes or patch. Separate what was observed to work from what was only planned, and ask if no successful run is visible. Note each correction by the user and each dead end: those are the parts a model does not know.

2. **Decide how it starts.** Let the agent load it on its own if it must notice the situation. Set `disable-model-invocation: true` if only the user should start it, for example because it publishes or deletes. Write two requests that should load it and one near miss that should not.

3. **Write it.** Order: the result and its format, the steps, one short worked example, limits.
   - **Keep:** exact commands and paths, contracts other tools rely on, defaults, the trap together with its reason, where approval is needed, what counts as proof.
   - **Cut:** what a good engineer does anyway, the history of how the workflow was found, "when to use" lists that repeat the description, empty templates, the same rule twice.
   - The description names the task and the words users say for it. The agent sees nothing else before loading.
   - Move detail that only some runs need to `references/`, and say when to open it.
   - Add a script only for a step that has one right answer and runs often.

   For example, "Validate the archive carefully before uploading" changes nothing. "Run `tar -tzf bundle.tgz | head`: the first entry must be `release/`. The uploader accepts a wrong root and fails only on the server." does.

4. **Check it.** Run every command in the draft that is safe to run, from the skill's directory. Follow the draft on one real case without using what you know from this conversation. Fix what you had to add from memory. If you cannot do this, report the draft as untested.

Open `references/SKILL-PORTABILITY.md` if the skill should work in several agents, and `references/SKILL-QUALITY-GUIDE.md` to review a draft for no-ops, duplication, sediment and sprawl, or when it triggers badly. The full vocabulary is in `references/writing-great-skills/guide.md`.

## Where the draft goes

Default: in Pi, `~/.pi/agent/drafts/skills/<skill-name>/SKILL.md` (or `$PI_CODING_AGENT_DIR/drafts/skills/<skill-name>/SKILL.md`); on other hosts, a user-approved draft folder outside scanned roots (for example `./drafts/<skill-name>/SKILL.md`), or return the draft in chat. **Never draft under any folder an agent scans automatically (such as `~/.pi/agent/skills/`, `~/.claude/skills/`, `~/.codex/skills/`, or `.agents/skills/`).** A `SKILL.md` there is active immediately, even inside a subfolder called `drafts`. Folder name and `name` must match, in lowercase with hyphens.

## The draft generator

`skill_create_draft` in Pi, or the script below, writes a scaffold to a safe folder and refuses scanned ones. It saves typing the frontmatter; it does not write the skill. It turns source lines into steps and fills the rest with general text, so replace the body with yours.

```bash
node ./scripts/skill_create_draft.mjs \
  --name rotate-log-bundle \
  --source-notes ./notes.md \
  --reusability repeated-3-plus \
  --reusability-evidence "Used for three releases since May." \
  --invocation user \
  --json
```

- `--reusability` also takes `expensive`, `strategic-reuse` and `confirmed`. State the evidence as it is; it is not checked.
- Remove secrets, names and customer data from the source first. The generator replaces only home paths.
- `--with-tests` copies the source into a fixture and adds a test that checks only for the scaffold's headings. After you rewrite the body, replace that test with one for what the skill promises, or leave the option out.
- `--package-skeleton --output <dir>` creates an npm package around the skill. `--help` lists the rest.

If the `skill-evaluator` skill is available, run its check on the draft. It covers structure, not usefulness.

## Finish

Reply with the draft's path, what an agent would do differently with it, the requests that should and should not load it, what you ran with the result, what the quality review removed, and what is untested. The draft stays disabled: installing, linking, moving it into a skill folder or publishing it needs the user's approval.
