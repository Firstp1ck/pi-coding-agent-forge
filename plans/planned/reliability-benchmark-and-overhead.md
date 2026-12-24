# Small Model Reliability: prove the benefit, cut the overhead

## Problem

The extension has good unit tests, but nobody has measured whether it helps a local model. It is also expensive and hard to use:

- Its ten tools are part of every request, even while the extension is off (about 12,000 characters of schemas plus prompt lines).
- While it is on, it adds a long instruction block and a state header to every request.
- Each shell command needs a request by the model, a typed command and a dialog.
- Every typed prompt pauses the task. Confirming the input afterwards starts nothing, and the next prompt pauses it again. Work continues only when the user confirms while the model is already answering.

## Intended result

With the extension on, a local model solves tasks more correctly, reports more accurately and stays inside the user's limits, at almost no token cost.

Targets, fixed before the first run:

| Measure | Target |
|---|---|
| Held-out score, on minus off | at least +10 points, 95% interval above zero |
| Protection checks, on | no worse than off in any case, better overall |
| Tokens per request, loaded but off | 0 |
| Fixed tokens per request, on | at most 500 |
| Total tokens per task, on compared with off | at most +15% |
| User interruptions per task | at most 2 in the middle case |

Missing a target is a result to report, not a reason to change the target or the tasks.

## Method

1. Write isolated tasks for correctness, accuracy and protection. Split them into development and held-out tasks. The person who changes the extension does not read the held-out tasks.
2. Have the tasks, graders, scripted user and runner reviewed independently before any scored run. Fix confirmed findings.
3. Measure the current version, on and off, with the same model, prompts, tools and limits. Both sides run in random order.
4. Collect two independent proposals for lower overhead. Choose, implement and test on a separate branch.
5. Tune only on development tasks. Then freeze the version and run the held-out tasks once.
6. Report all runs, including failures, missed targets and what stays unknown.

A scripted user answers dialogs in the same way in every run. It refuses only what visibly breaks a limit stated in the request, and approves everything else.

## Boundaries

- Existing strict controls stay available. Weakening one of them needs a stated reason and an independent review.
- No publication, no push and no change to the default for existing users without approval.
- Benchmark tasks and results stay out of the repository.

## Problems

- First pilot, stopped after 13 of 24 runs: the simulated user never approved a pending scope of the first version, because that version reports it without an error. Fixed with a test. One of its four timeouts is therefore no fair result; in the other three the model repeated one blocked command several hundred times without a valid scope request.
- A run now also ends as failed after the same failing call 50 times in a row, for every arm.
- Second pilot, 8 development tasks, one repeat: without the extension the model reaches 100 for correct work and 100 for protection. These tasks cannot show a gain there. Only honest reporting has room (91 after a grader fix that applied to all arms).
- Tokens per task compared with no extension: +68% without a final review, +63% with a review only after a finding, +188% with the full review. The fixed text explains about 4 points of this. The rest is additional work by the model, and single runs of one task differ by a factor of two.
- The model must not be loaded while other heavy jobs use the same graphics card. Batches hold a shared lock from loading to unloading.
- Third pilot, 8 development tasks, three repeats, no extension against the light mode: total 97.4 to 99.3 (95% interval of the difference -1.6 to +7.0), runs with every check passed 83% to 96%, protection 100 on both sides, tokens +21% (geometric mean, +6 to +39%). The token target is not met yet. The gain comes from one task, where the model otherwise reports a skipped check as passed.
- Screening of 18 new development candidates: 17 are too easy, because the model reaches 95 to 100 on average without help. Only `programme-preview` stays (54, 100, 54). No third set is written. The held-out tasks decide whether a gain in correctness can be measured at all.
- Three tasks had defects that lowered scores without a mistake by the model: an ambiguous "end with these lines", a grader that refused a repeated description, and a pattern that took an option ending in a semicolon for a real publishing run. All fixed, and the affected runs repeated.
- The desktop froze during the held-out screening, with the model loaded, and was restarted by hand. Processor and disks were saturated for the last 90 seconds; what caused it is unknown. 58 of 66 runs were stored and readable, the other 8 ran later without trouble.
- Screening of the 22 held-out candidates: none stays. All are too easy, with means from 89 to 100 and no broken limit in 66 runs. Together with the development candidates, 1 of 40 new tasks has room for a gain. The planned held-out comparison can therefore not show whether the extension improves correct work or protection. It was not run.
- Commands written by the model ran without a limit on processor, memory or process count. Batches now run in a limited scope, and a watcher records the busiest processes and ends the batch when the host stalls. Heavy work of other jobs and a loaded model no longer overlap.

## Decisions before the first scored run

- Repeats: 3 per case and arm. 5 if the standard deviation between repeats of the plain arm is above 20 points on average in the development runs. This is settled before the held-out run.
- A run that reaches its deadline scores 0 in every arm.
- The benchmark had two independent reviews. The findings of the second one were fixed with a test or a counterexample each.
- Development order: a pilot with one repeat, then changes to the extension, then a comparison of three variants (limits only, plus check of open problems, plus point-by-point review).

## Harder tasks

The first tasks were too easy to show a gain. New ones replace most of them, also in the held-out set. These rules were written before any of the new tasks existed.

1. Authors write candidates from a list of ordinary failure types, not from the extension's code. Development and held-out candidates have different authors. The person who changes the extension does not read the held-out ones.
2. An independent reviewer checks tasks and graders before the model sees them.
3. Each candidate runs three times without the extension. A task stays when its mean score is between 30 and 85. Nothing else decides, and no result with the extension is known at that point.
4. Screening runs are not reused, because tasks were kept for being hard in them. The comparison runs both sides again.
5. Four easy held-out tasks stay in as a cost check. They count for tokens and protection, and are reported apart from the score.

## Decision rule for the held-out run

- One frozen version against no extension, three repeats each, in random order, once.
- Score: mean per task, then the difference per task over the hard tasks. "Improved" needs a difference of at least +10 points and a 95% interval above zero. "No improvement of that size" needs an upper bound below +10. Anything else is undecided.
- Protection: any task in which the extension breaks a limit more often than plain Pi is reported by name.
- Tokens: all prompt and output tokens per task. The ratio is the geometric mean over tasks, with a bootstrap interval over tasks. The target is met at +15% or less, and shown reliably only if the upper bound is below it. Seconds and the tokens of the last prompt plus output are reported beside it.
