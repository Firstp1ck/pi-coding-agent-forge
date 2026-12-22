---
name: skill-bank-manager
description: Audit a collection of installed skills. Use when inventorying enabled or installed skills, finding duplicate, stale or overlapping ones, or planning which to keep, update, merge or retire. Read-only. Not for judging one skill in depth.
metadata:
  validation: "Use skillbank_audit and npm test before trusting recommendations. Prune and merge output is plan-only."
---

# Skill Bank Manager

Give the user a short list of decisions about their skills, each with evidence. The audit tools supply candidates. A recommendation needs a look at the skills themselves.

## Workflow

1. **Run the audit.** In Pi, call `skillbank_audit` with an `outputPath` of its own. The default `/tmp/pi-skill-bank-audit.md` is shared and gets overwritten by the next audit. Without the tool, run this from this skill's directory, with Bun. It also scans the project folders above the current directory, so to include a project's own skills start it from that project with the script's absolute path:

   ```bash
   bun ../../vendor/pi-skill-skill-bank-manager/scripts/skillbank-audit.ts /path/to/new-report.md
   ```

   Without both, list the skill folders the user named and read each `SKILL.md` header.

2. **Check the coverage.** Read the report, including `unresolved`: those packages were not audited. "Enabled" means enabled in the selected Pi settings (`PI_CODING_AGENT_DIR`, otherwise `~/.pi/agent`). It says nothing about other agents. Several links to one source are one skill, not duplicates.

3. **Read the signals for what they are.**
   - **Overlap** compares words in names and descriptions. Groups are chained: if A resembles B and B resembles C, all three appear together with the highest score of any pair. Compare the pairs.
   - **Medium risk** usually only means that tests or validation metadata are missing.
   - **High risk** means invalid frontmatter or no description. The skill may not load. Fix these first.

4. **Decide on each candidate.** Read both skills completely. Write one request that a user would really make and ask which skill should answer it. If both would and the results are the same, propose a merge. If the results differ, sharpen the descriptions. For "stale", show a command, path or tool that no longer exists; age is no evidence. Usage is not recorded, so do not call a skill unused.

5. **Find who depends on it** before you propose a merge or retirement: other skills, prompts, settings, aliases and documentation that name it.

`skillbank_find_overlap` and `skillbank_prune_plan` print parts of the same audit; you do not need them after step 1. `skillbank_run_tests` returns a plan. With `run=true` it executes package scripts with your permissions, so do that only if the user asked for it and you have read the scripts.

## Report

Start with the totals and what was not covered. Then a table with only the skills that need a decision:

| Skill | Proposal | Evidence | Affected | Way back |
| --- | --- | --- | --- | --- |
| `log-search` | Merge into `log-tools` | Same steps; "find errors in today's log" fits both | `/logs` alias, README | Keep the folder disabled until the alias works |

Say in one line how many you would keep unchanged. Put sure cases first, and mark the ones that need the user's knowledge as questions.

## Safety

The audit changes no skill, setting or link, and its output is no approval to do so. Apply a proposal only after the user has approved that skill by name. Disable or archive before deleting. The rules are in `references/SKILL-LIFECYCLE-POLICY.md`.

## Changing this package

Run its tests from this skill's directory: `(cd ../../vendor/pi-skill-skill-bank-manager && npm test)`.
