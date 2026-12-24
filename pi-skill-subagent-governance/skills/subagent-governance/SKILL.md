---
name: subagent-governance
description: Delegation rules for a parent agent that is about to launch, replace, or accept delegated child runs. Use when writing a worker task, running concurrent writers, relaunching after a failed or partial run, integrating results, or judging reviewer findings. Not for work the parent does itself, and not for launch syntax.
license: MIT
compatibility: Portable Agent Skills-style skill for a parent orchestrator. The optional scope check (`scripts/check_scope.py`) needs Python 3.9+ (`python3`, or `py -3` on Windows) and Git 2.24+. Launch mechanics stay with the harness.
---

# Subagent Governance

For the **parent** session only. A child does its own task and delegates only when its task says so. The harness documents how to launch, wait and cancel. If it offers no delegation tool, do the work yourself. Do not imitate one with shells or detached processes.

Three mistakes cost the most: two writers in one tree, a second child for a task whose first child is still alive, and accepting a report instead of checking the work.

## Before launch

Delegate when a stream is really independent, when it would flood your context, or when you need a view that is not anchored on yours. Each child gets one outcome that somebody needs. An implementation worker starts only from an approved plan or a bounded contract. Before a fan-out whose size you do not know yet, state what it expands from, who owns which paths, how many run at once and how the results come together. Reviewers start only when there is something finished to inspect.

- **One active writer per working tree.** Concurrent writers need separate worktrees and paths that do not overlap. Files that everything touches, such as lockfiles, registries, changelogs and the plan, belong to the parent.
- A dirty tree does not reach a new worktree. Commit the needed state with the user's approval, hand over a patch, or run the workers one after another.

The child knows only what the task text says. Name the workstream and a unique path for its handoff, then state:

1. the outcome, and why it matters;
2. what is already decided or ruled out, with paths to read;
3. the paths it may change, and the ones it must not;
4. the focused checks to run;
5. when to stop and ask: a product, interface, security, migration or dependency decision that nobody has made;
6. what to return: status, base and final revision, changed files, each check with its result, checks not run, deviations and open questions.

For a review, give the target and its requirements, not your own conclusion. Read [references/WORKER-AND-REVIEW-CONTRACTS.md](references/WORKER-AND-REVIEW-CONTRACTS.md) for a complete example task.

## Accept a result

"Done, all tests pass" is a claim. Look at the diff, then check that the worker stayed in its paths. Run from this skill's directory (`python3` on POSIX, or `py -3` with double quotes on Windows; if Python is absent, check `git status --short` and `git diff --name-only BASE_REV` manually):

```bash
python3 scripts/check_scope.py /path/to/worktree --base BASE_REV --allow 'src/billing/**' --allow 'tests/billing/**'
```

It lists committed, staged, unstaged and untracked changes and exits with 1 when one is outside. In a tree that was dirty before, compare with the state you recorded at launch.

Send back edits outside the boundary, silent changes to an interface or dependency, checks without a result, and decisions the worker made up. Do not take them over because they already exist. Integrate one stream at a time, then run the checks that cross the streams. Reviewers look at the integrated state.

## When a run fails

A failed call can have started some of its children. Before any relaunch, look up the state of every child you asked for.

- **Queued, running, paused, detached or unknown: still alive.** Never launch a replacement for it. Silence is not failure. Wait, resume or cancel it first.
- **Failed or never started:** replace only that one. Read its output first, because it may hold usable work or the real error. A rate limit or outage justifies another provider, if the user allows it. A wrong configuration or a failing test does not go away by repeating.
- **Stopped by someone:** that was a decision. Do not restart it on your own.
- **A writer that started:** inspect its diff and the tree, and decide what to keep, before another writer enters. Parent approval is required, never an automatic retry.

Two attempts per task are the default limit. After that, report what is missing and why. Your own look at the code does not replace a missing independent review. [references/RETRY-AND-RECOVERY.md](references/RETRY-AND-RECOVERY.md) covers quorums and retry tools.

## Reviewer findings

A finding is advice. Severity, confidence and two reviewers who agree are signals, not proof. Check each one against the code and the requirement, then record `accepted`, `rejected`, `deferred`, or `needs verification` with the reason. Only accepted findings go to a fix worker, and it does not decide about the others. After the fix, repeat the check that showed the problem.

## Pi adapter

In Pi, read [references/PI-EXECUTION-ADAPTER.md](references/PI-EXECUTION-ADAPTER.md) for roles, retry helpers and escalation.
