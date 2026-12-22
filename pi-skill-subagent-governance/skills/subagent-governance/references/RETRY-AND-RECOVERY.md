# Retry And Recovery

Read this when a run failed and you need a quorum, a retry tool, or a decision about a writer. The rules in `../SKILL.md` apply.

## Sort before you act

List every child you requested by task, not by run ID, and give each one state.

| State | Next step |
| --- | --- |
| Queued, running, paused, detached, unknown | Leave it out of any replacement. Wait, resume, answer its question, or cancel it and confirm that it ended. |
| Completed | Check the output. An empty, off-topic or rejected result does not fill the slot. |
| Failed: outage, rate limit, overload, startup or protocol error, empty model output | Replace it, with another allowed provider if that one is still down. |
| Failed: wrong role, model or configuration, missing tool, failing build or test, rejected result | Correct the cause first. The same call fails again. |
| Never started | Launch it within the attempt limit. |
| Stopped by a person or the parent | Ask or leave it. A stop is a decision. |

If only one child is missing, launch only that one. Do not repeat the batch, because that duplicates the healthy children.

## Writers

A writer that started may have left half an edit, a commit, or an effect outside the repository. Read its transcript and its diff. Then choose: resume the same run, keep the work and give the rest to a new writer, or remove the partial work with approval. Make sure the old process has ended before a new writer enters the tree.

Automatic retry is fine only for a run that cannot write, or that failed before it started. If a tool asks for a retry-safety setting, treat an unknown one as able to write. Never mark a writing task read-only to get automatic retries.

## Limits and quorums

- The default is two attempts per task. A reworded or split task does not reset the count.
- Count usable results, not launches. Keep for each attempt its run ID, model, kind of failure, and what it replaced.
- When a required number of reviews cannot be reached, the gate stays open. Report which one is missing, what failed, what was tried, and what remains possible. Do not lower the number, and do not count a partial result, a worker's self-check, several roles or outputs of one run, or your own reading.
