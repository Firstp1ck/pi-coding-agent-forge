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

## Problems

None yet.
