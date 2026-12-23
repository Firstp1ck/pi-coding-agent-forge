---
name: skill-refinement-loop
description: Turn a skill's failure into a reviewed fix proposal with evidence, root cause and regression check. Use when a user corrects how a skill behaved, a skill test fails, or a skill routed wrongly or gave unsafe or poor output. Not for ordinary application bugs.
license: MIT
---

# Skill Refinement Loop

Produce a proposal that would have prevented this failure. Do not edit the skill, its scripts or its tests here. The user decides on the proposal first.

## Workflow

1. **Find the version that ran.** Resolve links and compare with the source: an installed copy can be older than the repository, and then the fix is an update. Read the whole skill, not only the line in question.

2. **Fix the evidence.** Quote the request, what the agent did and what it should have done. Remove secrets, names and private paths, because the proposal and the memory entry keep the text as you give it.

3. **Find the cause.** Each one has a different fix:

   | Cause | Sign | Fix |
   | --- | --- | --- |
   | Routing | The skill did not load, or loaded for the wrong task | The description, not the body |
   | Missing or vague instruction | The skill does not say it | One concrete rule or a better example |
   | Contradiction | Two passages allow different things | Remove one |
   | Buried instruction | It says it, and the agent missed it | Move it to the step where it applies, or cut the text around it. Do not repeat it louder |
   | Tool or host | The script failed or a tool was missing | The script or the fallback |
   | Not the skill | The skill was right, or the wish is new or personal | No skill change; say where it belongs |

   If the evidence does not separate two causes, name the check that would.

4. **Draft the smallest change** as exact text before and after. Generalize from the one case to its class, but do not forbid what works in other cases. Name one request that must still behave as before.

5. **Propose a regression check** that fails with the current skill: a routing example, a contract test, or a prompt with the expected behavior. A test that only looks for your new sentence proves nothing about behavior.

Example of a change:

> **Cause:** missing instruction. The user asked for "the exact lines", and the skill's search returns a summary by default.
> **Before:** "Run the search and report the matches."
> **After:** "Run the search and report the matches. If the user wants exact lines or citations, set `includeEvidence=true`."
> **Must stay:** "Where is login handled?" still gets the short summary.
> **Check:** the prompt "cite the exact lines that validate the token" has to produce file and line quotes.

## Write the proposal

In Pi, call `skill_refinement_plan` with `skill`, `failure`, `evidence`, `rootCauseHypothesis`, `patchSummary` and `regressionTest`. By default it writes twice: a proposal in the temporary directory and an entry in `~/.pi/agent/memory/skills/<skill>.md`.

- `dryRun=true` shows the result and writes nothing. Use it if the user only asked for an assessment.
- `writeMemory=false` skips the memory entry. Use it if the user did not want one, and on a second call for the same failure, which would append a duplicate.
- Pass `skillPackagePath` if the skill is not in Pi's own skill folder. Otherwise the proposal names a guessed path.

Use `outputPath` and `memoryUpdated` from the result, and read that file.

**Without the tool, write the proposal by hand.** Put the proposal where the user wants it, otherwise in the reply. Only append a short entry (without secrets) to a skill-memory file if the user requested memory logging or already uses a configured skill-memory directory (for example `~/.pi/agent/memory/skills/<skill>.md` in Pi); do not create Pi dotfiles on non-Pi hosts unasked. When logging, use the tool's format: a heading `## YYYY-MM-DDTHH:MM:SSZ`, then bullets for `Failure/correction`, `Root cause hypothesis`, `Proposed refinement`, `Regression check`, `Proposal` and `Evidence`.

## Finish

Reply with the cause and your confidence, the change before and after, the regression check, the file written, and what is not tested. Then ask whether to apply it.

After approval, change the source of the skill and not an installed or generated copy, run the regression check, `skill_eval_run` when it is available and the package's tests, and report the results. Enabling, publishing or retiring a skill needs its own approval; the rules are in `../../../../references/SKILL-LIFECYCLE-POLICY.md`.
