---
name: implement
description: "Implement a complete plan document end to end with delegated workers, risk-based review, edge-case search, VM and GUI verification, and a merge-ready PR."
argument-hint: "<plan-doc>"
disable-model-invocation: true
---

The invocation input is the text the user supplied with this skill: the words after its command (such as `/<skill>` in Claude Code, `/skill:<skill>` in Pi, or `$<skill>` in Codex) or the request in the message that invoked it. It may be empty. Read whitespace-separated arguments in order and keep quoted phrases together. Expected form: `<plan-doc>`.

Implement the complete plan in the plan document named by the first invocation argument and deliver a pull request that is ready to merge. Do not merge it.

Additional context: the rest of the invocation input.

You are the orchestrator. You plan the waves, write briefs, verify findings, integrate, and report. Delegated workers write the code and every accepted fix. Follow the host's agent policy and the repository's instructions for delegation, review rounds, review criteria, writer isolation, provider fallback, and resource limits; this workflow adds to them and does not override them.

## 0. Preconditions

1. Read the plan completely, plus the repository's instructions (`AGENTS.md`, `CLAUDE.md`, CONTRIBUTING, CI and PR rules). If the plan path is missing or unreadable, stop and say so.
2. Extract every requirement, acceptance criterion, and named workflow into a numbered checklist. Note every part of the plan that is ambiguous or undecided. Before any implementation starts, ask the user about the ones that change behavior, data, or scope, using the host's native question tool (the questionnaire in T3 Code, `AskUserQuestion` in Claude Code, the questionnaire tool in Pi). Batch related questions, offer concrete options with your recommendation first, and record each answer in the checklist. Resolve routine choices yourself and record them. Fall back to a plain chat question only when no native question tool is available.
3. Resolve model availability once. Inside T3, call `orchestrator_capabilities` and map each role to an available provider and model:

   | Role | Model | Fallback when unavailable |
   | --- | --- | --- |
   | Implementation worker | Claude Opus, medium effort | Opus through another provider, then GPT Sol (policy) |
   | Complex review | GPT Astra 6 (`gpt-6-astra`) or Claude Fable 5.2, high effort | The other one (policy mapping) |
   | Simple review, finding verification | GPT Sol, high effort | Claude Opus (policy mapping) |
   | Edge-case search | Gemini Neon | None: skip and report |
   | GUI breakers | GPT Terra and Claude Sonnet 5.5 | None: skip the missing breaker and report |

   Outside T3, use the harness's native or supported cross-provider adapters. Record each substitution and skipped slot for the final report.
4. Create a new branch from the latest default branch in a separate Git worktree, following the repository's branch naming and worktree rules. All work happens there. If a repository rule forbids branching, worktrees, or pull requests, stop at the furthest permitted step and say which rule stopped you.
5. Move the plan to `plans/planned/` if the repository uses plan lifecycle folders and it is not already there.

## 1. Edge-case search on the plan (Neon)

Use the Neon version and effort the host's model guidance sets. Before assigning Neon, read the host's Neon notes when it provides them, for its limits and verification guidance.

Give Neon the plan and the relevant code paths, read-only. Ask for concrete edge cases, failure modes, ordering and concurrency hazards, data and migration risks, platform differences, and missing acceptance checks, each tied to a plan section or file. Verify each item against the code. Add accepted items to the checklist and to the worker briefs; record rejected ones with the reason.

## 2. Waves

Split the plan into waves by dependency. Independent waves may run in parallel, each with its own Opus worker in its own worktree and branch off the task branch. Never run more than four agents at once, including yourself. Dependent waves run in order. Keep one compact contract summary of what has been built, and update it after each wave; new workers read the summary instead of earlier handoffs.

Each worker brief is self-contained and names: the plan sections and checklist items it owns, the accepted edge cases, its worktree, branch, and destination branch, files it must not touch, the checks it must run and their expected results, and its stop conditions. Workers add tests that fail without the change, run the repository's checks through the host's build launcher when one is configured, commit to their branch, and report the commit SHA, commands, and results.

After each wave, integrate the worker branches into the task branch with the repository's permitted method, rerun the affected checks on the integrated tree, and update the contract summary.

## 3. Review per wave

Classify each wave and state the reason in one line:

- **Complex** when it touches stored data or migrations, auth or permissions, security, concurrency, install, boot, or recovery paths, external contracts, or several modules. Review it with Astra or Fable; pick the one that fits the language and domain better.
- **Simple** otherwise. Review it with Sol.

In parallel with that reviewer, give Neon the wave's diff for an edge-case search against the plan and the accepted edge-case list.

Review briefs check the wave against its plan sections, checklist items, and the regressions it could cause, using the policy's review criteria. Reviewers are read-only and report evidence. Verify every finding yourself, then accept, reject with a reason, or defer it. The worker fixes the accepted ones. Round 2 rechecks only those fixes, per the policy's two-round limit; anything left becomes a known limitation in the PR.

## 4. Verification

Every checklist item needs valid evidence for the final candidate: tests, command output, VM runs, or GUI screenshots. Apply the host's test-result reuse rule to required local CI checks; failures block the PR. Hosted CI dispatches and reruns require explicit approval naming the workflow and ref.

### VM workflows

Use a VM when the change cannot be safely or faithfully verified on the host: installers, partitioning, bootloaders, system services, package installation, or anything destructive. archinstall-rs is the reference case.

- Build a fresh minimal Arch VM for every run. Download the current Arch ISO and verify its checksum and signature; the verified ISO may be cached in the host's cache directory. The VM itself is never reused.
- Run it headless with KVM (`qemu-system-x86_64 -display none` with a serial console, or `virt-install --graphics none`), with disks and logs in a per-run directory under the host's scratch location, never in RAM-backed `/tmp`. Never open a VM window.
- Walk through the plan's workflows inside the guest exactly as a user would, including reboot into the installed system when the workflow ends in one. Capture serial logs and command output as evidence.
- Clean up after each run, including failed runs: stop the VM, undefine any libvirt domain, delete its disks, NVRAM, and scratch directory, and confirm no QEMU process or domain is left. Keep only the logs the report cites.

### GUI workflows

Never open foreground application, browser, or VM windows. Use the T3 preview inside T3, otherwise headless Chromium.

1. Start the dev server, confirm it answers, then walk each user workflow from the plan through the GUI in the shared T3 preview, across the relevant views, states, and viewport sizes. Capture screenshots and show them in the chat.
2. Run the GUI breakers in turn in the same shared T3 preview, so the user can watch: Terra first, then Sonnet, each starting from a reset app state. Each one tries to break the GUI through its workflows: invalid and boundary input, rapid or repeated actions, navigation mid-operation, resizing, reloads, empty and large data, and error paths. Breakers do not edit code and report each finding with reproduction steps and a screenshot.
3. Sol verifies each breaker finding by reproducing it in the preview. Only reproduced findings reach the worker. After the fixes, a second pass checks only those fixes, under the same two-round limit.

## 5. Pull request

1. Move the plan to `plans/archive/` once every checklist item is verified, if the repository uses that lifecycle.
2. Update against the latest default branch as the repository allows; apply the host's test-result reuse rule.
3. Push the task branch and open the PR with `file-pr`, writing its title and body with `pr-writing`. Link the PR. Include the checklist with evidence, review findings and their disposition, model substitutions and skipped slots, and known limitations.
4. Run two fresh-context reviews of the PR diff: Fable through the Claude provider and Astra through the Codex provider, with the policy's provider fallback. Verify findings; the worker fixes the accepted ones; two rounds at most.
5. Leave the PR green and mergeable: required checks passing, every finding fixed or dismissed with a written reason. Do not merge.

## 6. Cleanup and report

Remove idle worker worktrees and their merged worker branches; keep the task branch and its worktree until the PR merges. Confirm no VM, dev server, or preview tab you started is still running.

Report the PR link, branch and head SHA, the requirement checklist with its evidence, review and breaker findings with their disposition, model substitutions and skipped slots, checks that did not run and why, and known limitations.

Rules:
- Report only observed results that remain valid for the final candidate.
- Never weaken, skip, or delete tests or assertions to get green results.
- When an ambiguity in the plan surfaces later, during implementation, review, or verification, pause the affected wave and ask through the same native question tool instead of guessing.
- Stop and ask when the plan conflicts with repository rules, when a destructive step outside a VM or worktree is needed, or when a finding shows the plan itself is wrong.
