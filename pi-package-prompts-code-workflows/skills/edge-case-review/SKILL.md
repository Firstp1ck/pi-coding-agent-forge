---
name: edge-case-review
description: "Use Gemini Neon or latest GPT Sol (or a user-chosen model) to find consequential edge cases, then verify findings against code and reproducible behavior."
argument-hint: "[plan, diff, files, or workflow/context]"
disable-model-invocation: true
license: MIT
---

Let Gemini Neon or the latest GPT Sol search for edge cases with consequences, then verify each candidate yourself. Project files stay unchanged.

Input is the text after the command, or the request in the invoking message: a plan, diff, files or workflow. Without it, use the current task's changes, or the main user workflows if nothing is changed. Say where the review ends.

1. **Prepare.** Read the requirements, code, callers and tests in scope, so you can judge the candidates.
2. **Choose the edge-case model** through the host's delegation tools, using Gemini Neon or the latest GPT Sol with the version, effort and notes the host's guidance sets. The user's choice wins. If neither is available (or the host cannot delegate), tell the user and ask which available model or approach to use (such as another delegated model or your own read-only inspection) instead of substituting silently, enabling a provider or installing tools.
3. **Give one bounded, read-only brief** with the scope, the intended behavior and the files. Ask for concrete inputs and user actions traced through the code, limited to what matters here: wrong results, invalid stored state, unintended access, partial writes, interrupted recovery, cancellation, retries, ordering and concurrency, platform differences. Each candidate needs a reachable path, file and line, expected behavior, consequence, and steps or a precise hypothesis. For a diff, only defects that it introduces or makes reachable.
4. **Verify every candidate** against requirements and code. Find the real caller that can produce the input, and check that nothing upstream rejects it. Reproduce it with a focused test, command or isolated run in a scratch copy, away from live data, credentials and sessions. Agreement between models is not evidence.
5. **Sort each one:** verified (reproduced, or a complete path shown in code; say which), rejected with the reason, or unverified with the check that is missing. Do not start more review rounds.

Report verified findings first, in the order of the project's review criteria: scenario, expected and actual behavior, file and line, impact and reach, evidence, correction, rough effort. Then unverified and rejected candidates in one line each, existing problems outside the diff, scope not covered, and commands with results.

Save a report file only when asked. Do not implement fixes, commit, push or start hosted CI.
