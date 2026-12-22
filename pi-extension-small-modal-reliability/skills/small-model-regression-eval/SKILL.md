---
name: small-model-regression-eval
description: Compare local or small-model setups on fixed tasks - model, quantization, prompt, guard profile or skill version - and report whether one regressed. Use when the user asks for such a comparison. Not for solving a task with a model.
license: MIT
compatibility: Works in any Agent Skills host. The Pi reliability extension adds an offline report command.
---

# Small-model regression evaluation

Small models vary between runs, so one better run is not an improvement. Decide what counts as success before seeing any output, and change one thing at a time.

## Portable workflow

1. **Freeze the tasks.** Use inputs without private data and a success check that does not depend on the model: a test, an exact value, or a rule written before the runs. Keep some tasks that were not used for tuning.
2. **Freeze the setup.** For each configuration record the exact model ID, file and quantization, runtime and version, context size, temperature, seed, prompt or skill revision, tools and timeout. Find out what is installed, for example `lms ls` or `ollama list`, instead of assuming a runtime.
3. **Change one factor.** Compare the baseline with one change. If the prompt and the quantization both changed, the result explains neither.
4. **Run each task several times per configuration,** at least three, alternating the configurations. Keep timeouts, crashes and refusals as failures.
5. **Compare per task,** not only the totals. A total can stay equal while a task that always worked now fails.

Live runs need the user's request, because they use a GPU for a long time or cost money. Fix the total number of runs before the first one. Never replace a missing model with another one. Without a run, deliver the plan and report zero calls with the reason.

## Report

Lead with the answer: regressed, improved, or no clear difference. Then show the counts:

| Task | Baseline | Candidate | Change |
| --- | --- | --- | --- |
| extract-dates | 5/5 | 2/5 | worse: drops the year |
| rename-symbol | 3/5 | 4/5 | not clear from 5 runs |

- Give counts, not percentages, for small samples, and read the failed outputs before naming a cause.
- Tests of the guard mechanism are a separate result. They show that a guard works, not that the model got better.
- Keep runs assisted by a larger model in their own column.
- List what was planned and not run.

## Safety and reporting boundary

Do not judge success with the same model or guard that is being tested. Do not claim an improvement from a plan, fixtures or unrun configurations. The evidence classes are explained in [references/EVALUATION-POLICY.md](references/EVALUATION-POLICY.md).

## Pi adapter

Only when the reliability extension is present:

```text
/reliability eval --suite retrieval|agentic|coding|all [--model provider/id] [--run] [--write]
```

Without `--run` it reports the fixed cases offline and makes zero calls. `--run` needs one exact configured model, a matching native adapter, and the user's confirmation of the shown case packet in a dialog. Without a user interface it makes zero calls. Redaction there is pattern-based, so read the packet before confirming. After a changed instruction, the user runs `/reliability input confirm` first.
