---
name: pr-review-implement
description: "Implement valid PR-review suggestions safely and document accepted vs rejected items."
argument-hint: "[review-file]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[review-file]`.

Implement suggestions from PR review file: the file named in the invocation input (or auto-detect latest review in `dev/PR/`).

Process:
1. Check each suggestion against the current PR diff, the affected caller, and the intended behavior. A later commit may have addressed it.
2. Classify each as `apply` or `reject` and cite the reason. When evidence is missing, name the unresolved question in the summary.
3. Implement only valid, non-regressive suggestions.
4. Keep changes minimal and aligned with project standards.
5. Summarize what was applied/rejected and why.

Output:
- Update code as needed.
- Write summary to `dev/PR/review-implementation-summary.md`.

Rules:
- Skip outdated/incorrect/risky suggestions.
- Preserve behavior unless change is explicitly required.
- For each applied fix, report the focused check and observed result against the reviewer's failing case. State what remains unverified.
