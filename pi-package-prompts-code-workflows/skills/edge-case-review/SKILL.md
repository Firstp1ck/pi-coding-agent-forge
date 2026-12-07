---
name: edge-case-review
description: "Use Gemini Neon to find consequential edge cases, then verify findings against code and reproducible behavior."
argument-hint: "[plan, diff, files, or workflow/context]"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Expected form: `[plan, diff, files, or workflow/context]`.

Find consequential edge cases in the requested scope and return an evidence-backed review. Keep project files unchanged.

Scope: the invocation input

1. Read project instructions and the relevant requirements, plan, callers, code, and tests. Use the supplied plan, diff, files, or workflow. Without a scope, use the current task's changes; if there is no active change, inspect the repository's main user workflows. State the boundaries of the review.
2. Follow the host's delegation policy and resolve access to Gemini Neon through the supported tools. In Firstpick's environment, use Gemini 4 Neon at high effort unless the user specifies otherwise. Read the host's Neon guidance when available, including `~/.dotfiles/.config/agent-harmony/model-notes/gemini-4-neon.md`. If Neon or supported delegation is unavailable, report the missing review rather than silently substituting a model or claiming it ran. Do not enable providers or install tools.
3. Give Neon one bounded, read-only brief. Ask it to trace concrete inputs and user actions through the relevant code and find wrong results, invalid stored state, unintended access, partial writes, interrupted recovery, cancellation, retries, ordering or concurrency hazards, and supported-platform differences. Check only properties relevant to the scope. For a diff, report defects it introduces or makes reachable; keep pre-existing issues separate. Require a reachable path, file and line, expected behavior, actual consequence, and reproduction steps or a precise unverified hypothesis for every candidate.
4. Treat Neon's output as advisory. Independently check each candidate against requirements and actual code. Reproduce it with a focused test, command, trace, or isolated GUI workflow when available. Follow the host's GUI verification rules, keep foreground windows closed, and isolate databases, configuration, credentials, and sessions from live user state. Use the workflow's existing verifier; do not add review rounds solely because Neon participated.
5. Accept only findings supported by the evidence. Reject incorrect claims with a reason and keep plausible but unexecuted cases explicitly unverified. Do not present model agreement as proof. Follow the host's review criteria and priority order; the review adds no minimum score or extra review rounds.

For each verified finding, report the triggering scenario, expected and observed behavior, file and line, impact and reach, reproduction evidence, recommended correction, and rough effort. Also list rejected candidates, unverified cases, scope not checked, and commands and results. Save a separate report only when requested. Do not implement fixes, commit, push, publish, or dispatch hosted CI.
