---
name: skill-evaluator
description: Evaluate Agent Skills for valid frontmatter, clear routing, working references and scripts, safe commands and real usefulness. Use when reviewing, enabling, publishing or quality-gating a skill. Not for auditing a whole installed collection for overlap.
license: MIT
---

# Skill Evaluator

Say whether a skill is ready, and what must change first. The bundled checker finds structural faults. Whether the skill helps an agent is your judgment from reading it, and a green report does not replace that.

## Workflow

1. **Decide about test execution first.** The checker runs the target's `tests/` by default, with your permissions. Use `--skip-tests` until you have read those tests and the user's request covers running them. For a third-party skill, always start with it.

2. **Run the checker on the named skill.** From this skill's directory, Python 3.10 or newer (`python3`, or `py -3` on Windows):

   ```bash
   python3 scripts/skill_eval.py run /path/to/skill --skip-tests --format json
   ```

   In Pi, the tool `skill_eval_run` does the same with `skipTests: true` and `format: "json"`. Exit 0 means no blocking failure, warnings are possible. Exit 1 means blocking failures, but only if a JSON report came out. No report means the evaluation did not happen.

3. **For several skills, run it once per skill.** `skill_eval.py all` always adds the global and project skill folders, also with `--no-settings --skill-root DIR`, and would run their tests too. Use it only for "check everything installed", with `--skip-tests`, and name packages listed in `discovery_warnings` as not checked.

4. **Check the findings against the files.** The checker matches patterns:
   - A destructive command passes when a word such as "ask before" stands nearby, even if it refers to something else. Read each one.
   - A path named as an example is reported as a missing reference.
   - Missing "Workflow", "Verification" or "Safety" headings are style hints. Do not recommend empty sections to silence them.
   - Folder name and frontmatter `name` must match for cross-harness or public skills (treat a mismatch as blocking there; warn only when the skill is explicitly Pi-local).

5. **Read the skill as the agent that must follow it.** Look for:
   - **Routing:** one request that should start it, and one near miss that should not. Does the description separate them? Does it collide with a sibling skill?
   - **Truth:** do the commands, flags, paths and tool names exist? Run the harmless ones, such as `--help`.
   - **Value:** what does it say that a capable model would not do anyway? Generic advice costs context and changes nothing.
   - **Authority:** can following it literally publish, delete, install or expose something without the user's approval?
   - **Contradictions:** two rules that cannot both hold, or a step that needs a file which an earlier step made optional.

Read `../../../../references/SKILL-LIFECYCLE-POLICY.md` if the decision is about enabling, publishing, merging or retiring, and `references/TEST-CONVENTIONS.md` if tests or routing fixtures are to be written.

## Report

Start with the verdict: ready, ready after named fixes, or not ready. Then list findings by severity:

> **High, `SKILL.md:34`:** "Clean up with `git clean -fdx`" deletes ignored files such as `.env` and has no approval step. The checker missed it because "ask before" stands two lines above, about publishing. Fix: `git clean -ndx`, show the list, then ask.

Close with what ran and what did not: static check, target tests, commands you tried, behavior with a real model. Skipped tests are "not run", never "passed".

## Safety

Evaluating changes nothing in the target and gives no permission to fix, enable or publish it. Report files are written only where the user wants them, and they overwrite an existing file.
