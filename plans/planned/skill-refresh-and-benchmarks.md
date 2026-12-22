# Skill refresh and benchmarks

## Problem and result

The skills were written over several months for models of different strength. Some repeat
what current frontier models already do, some leave repeatable work to prose that a script
could do reliably, and nothing measures whether a skill helps at all.

The result is a findings report, updated skills on a branch, and a benchmark that compares
three arms on the same tasks: no skill, the current skill and the updated skill.

## Steps

1. Review every deployed skill against one rubric. GPT Astra, Claude Opus and Gemini Neon
   each own a third, and all three judge a shared set of the most used skills so their
   scales can be compared. Output is structured data, merged into one Markdown report.
2. Build the runner in `benchmarks/skills/`. Each run gets a fresh sandboxed workspace.
   Graders are scripts first; a blinded model judge is used only for prose.
3. Subagents write the cases from each skill's purpose, before any skill is updated.
4. Update skills on `feat/skill-refresh`. Published packages stay free of private paths
   and user-specific defaults.
5. Run the three arms, report the result, and leave merging to the user.

## Rules that keep the comparison honest

- Case authors do not see the review findings or updated skills.
- Skill updaters do not see cases, graders or results from the `holdout` split.
- `dev` cases may guide one correction round. The headline uses `holdout` only.
- A case may be dropped for lack of headroom using the no-skill arm only, and every drop is
  listed.
- Every check is tagged `outcome` (a good answer needs it whatever the skill says) or
  `convention` (a preference only the skill can carry). Both are reported.
- Target, fixed before any run: on holdout, updated beats current by at least 10 points and
  no skill by at least 15, with 95% bootstrap intervals above zero. A miss is reported as a
  miss.
- Decided before any run: the headline covers skills whose content changed. Unchanged skills
  run without an updated arm and are listed separately. The result over all cases, counting
  unchanged skills as a zero difference, is reported next to it.
- Skills that reviewers want to retire or merge are not removed here. They get a short, corrected
  version, and the benchmark says whether they earn their place. Removal is the user's decision.

## Limits

- At most four agents at once including the orchestrator, so at most three benchmark runs.
- Benchmark runs stop when weekly Claude use reaches 50%.
- `main`, the live skill links and the installed agent configuration stay unchanged until the user approves.

## Added on 2026-12-21: local model

Requested by the user after the Claude runs: run the same final case set with the local model Qwen4 35B
A3B (LM Studio) through Pi, isolated, once with skills and once without. "With skills" means the updated
skills. Command: `bench.py run --agent pi --arm none updated --runs 1 --jobs 1 --timeout-factor 3`. The
sandbox gets a new Pi configuration that holds only this model, without the user's extensions, prompts,
memory or keys. Results are reported separately and do not count towards the fixed target. One run per
arm is a rough picture, not a precise measurement.

## Added on 2026-12-22: correction round

The first version of the updated skills lost against the current ones on the final cases (about 3 points
with 124 of 129 cases complete, mostly in convention checks). That result stays in the report as round 1.

- **Cause to check:** the shortening removed exact formats, thresholds and approval conditions. The
  update brief also told authors not to repeat rules from the user's global policy, which the benchmark
  sandbox does not load.
- **Finding the losses:** three models that saw no case and no result compare the old and new text of the
  126 changed skills. Corrections come from their lists and from the skill texts only. The orchestrator has
  seen which round 1 checks were lost, so it does not add corrections of its own; it only rejects or
  shortens proposals.
- **Round 2 cases, fixed before any corrected skill runs:** the unused `holdout-1` of the 87 skills whose final
  case was `holdout-2`, and a new `holdout-2` for the other 42 skills. No skill version ever ran on them. All
  three arms, two runs each, same target as before (+10 against current, +15 against none, intervals above
  zero). The 87 older cases are known to be easy without a skill, which makes a large margin unlikely.
- **Second reading:** the corrected skills also run on the round 1 cases. That number is reported as
  "reused cases" and never as the result.
- One correction round only. A miss is reported as a miss.
- The Qwen runs test the first version of the updated skills.

## Result, 2026-12-22

The target was missed in both rounds.

| Comparison | Difference in points | 95% interval |
| --- | ---: | --- |
| Round 1, first version against current | -3.2 | -4.9 to -1.8 |
| Round 1, first version against no skill | +9.5 | +7.0 to +12.2 |
| Round 2, corrected version against current | -0.9 | -2.4 to +0.6 |
| Round 2, corrected version against no skill | +2.4 | +0.7 to +4.2 |
| Reused round 1 cases, corrected against current | -0.8 | -1.8 to +0.2 |
| Local model, first version against no skill | +11.0 | +6.3 to +15.7 |

- The current skills score 97 in both rounds, so a win by 10 points was not possible.
- The corrected skills are 21% shorter in total and level with the current ones. The benchmark hardly
  covers the repaired commands and approval gaps.
- Two models that had not written the round 2 cases checked their graders and corrected 69 of 129
  before the comparison. The `pr/holdout-2` grader still expects an unencoded file name, which is wrong.
  It stays as it is, because changing it after the result would not be fair.
- Gaps found by these runs and corrected afterwards: `backup-manager`, `skill-refinement-loop`,
  `release-aur`, `skill-evaluator`, `summary-prompt` and `server-audit`. Each passes the task that had
  shown the gap, in two runs. The scores above are from before the corrections.
- `ret-learnings` stays read-only on purpose. The `grill-me` difference was judge noise.
- Decided by the user: merge, one plan file per issue in `issue-fix`, and no detail line for small
  changes in `git-staged-msg`.
- Open: `sync.py --apply` on each machine.

## Problems

- **Ceiling effect (found before any updated skill ran on a holdout case).** The first dev runs scored
  about 88% without a skill and about 95% with the current one. The fixed target cannot be reached or
  missed meaningfully on such cases. Decision: run every holdout case once without a skill. Cases at 90%
  or more get a harder replacement from an author who sees neither the updated skills nor the scores of
  the other arms. The first set stays in the report as "original cases". The final runs are fresh. The
  comparison with "none" then describes tasks the model struggles with, not average tasks, and the
  report must say so. The comparison of current and updated is not affected by this selection.
  First screening result (81 cases): mean 0.88 without a skill, 50 cases at 90% or more. Replacements are
  named `holdout-2`. Their authors may run them without a skill, at most twice per case, to measure the
  difficulty; they never run or see the other arms. Final runs use `holdout-2` where it exists.
- **Shared package files were missing in the frozen skills.** The writer skills and a few others read
  `../../references/...`. The runner now installs those skills as links into a package copy, as in the live
  setup (tracked files only; a first copy held the user's `.env` and was removed before any run used it).
  This showed a defect in the live setup: the agent shortens the path before opening it and looks in
  `~/.claude/references`, which does not exist. The updated skills now say to open such files from the real
  folder. It was found in one run of a holdout case, but it concerns the installation and not the task.
- **Grader audit before the final runs.** Two models that wrote no cases check all 129 final cases. Checks
  that demanded an exact file name, heading or word count from the current skill were relaxed.
- **JSON answers after another code block were missed by the shared grader.** Fixed in `gradelib.py`;
  stored runs were regraded with `bench.py regrade`. Three screening scores changed.
- **Host environment in the sandbox.** TMPDIR, locale and session variables reached the agent. Fixed
  with a cleared environment before the baseline runs. The first pilot ran before the baseline and only
  tested the pipeline.
- **`unslop` exposure.** A case author's report described grader details of both `unslop` cases to the
  orchestrator after that skill was already rewritten. The skill is not edited again before the holdout.
- **Reply limit for the local model.** The copied Pi entry allowed 8,192 output tokens. Qwen spent them on
  thinking in eight cases and returned nothing. The runner now allows 32,768; those eight runs were repeated.
