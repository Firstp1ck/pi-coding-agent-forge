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
- `main`, the live skill links and `~/.dotfiles` stay unchanged until the user approves.

## Added on 2026-12-21: local model

Requested by the user after the Claude runs: run the same final case set with the local model Qwen4 35B
A3B (LM Studio) through Pi, isolated, once with skills and once without. "With skills" means the updated
skills. Command: `bench.py run --agent pi --arm none updated --runs 1 --jobs 1 --timeout-factor 3`. The
sandbox gets a new Pi configuration that holds only this model, without the user's extensions, prompts,
memory or keys. Results are reported separately and do not count towards the fixed target. One run per
arm is a rough picture, not a precise measurement.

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
