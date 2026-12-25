---
name: implement
description: "Implement a complete plan document end to end with delegated workers, risk-based review, edge-case search, VM and GUI verification, and a merge-ready PR."
argument-hint: "<plan-doc or request>"
disable-model-invocation: true
license: MIT
---

Implement the whole plan and deliver a pull request that is ready to merge. Do not merge it.

If the first argument after the command is a path, it is the plan document (keep a quoted path together) and the rest is context. Otherwise everything after the command describes the work.

You are the orchestrator: you plan waves, write briefs, verify, integrate and report. Workers write the code and every accepted fix. The host's agent policy and the repository's instructions decide delegation, models and fallbacks, review rounds and criteria, writer isolation and resource limits. Where they say nothing, use the defaults here.

## 1. Before any code

1. Read the whole plan and the repository's rules. If the user describes the work instead of naming a plan document, write that plan first, where the repository keeps active plans (by default `plans/planned/`), and continue with it. Stop only if a plan the user named is missing or unreadable.
2. Turn every requirement, acceptance criterion and named workflow into a numbered checklist. It is the ledger for the run: item, owner, branch, evidence, state.
3. Collect what is undecided. Ask the user now, in one batch through the host's native question tool, about everything that changes behavior, data or scope, with your recommendation first. Use plain chat only when there is no such tool. Record each answer in the checklist. Decide routine questions yourself and record them too.
4. Resolve which models are available, once (for example with `orchestrator_capabilities` in T3 Code, or the host's model list).

   | Role | Preferred model | Fallback |
   | --- | --- | --- |
   | Implementation worker | Claude Opus, medium effort | Opus through another provider, then GPT Sol |
   | Implementation review of every wave, check of GUI findings | GPT Sol, high effort | Claude Fable |
   | Design and architecture review only | GPT Astra, high effort | Claude Fable |
   | Edge-case search | Gemini Neon | Latest GPT Sol |
   | GUI breakers | GPT Terra, then Claude Sonnet | Ask user or skip |

   The host's own fallback rules win. If a preferred model and its fallback are unavailable, ask the user which available model or provider to use (or whether to skip an optional edge-case/breaker slot or run single-agent) instead of substituting silently or hard-blocking. Record every substitution and skipped slot.
5. Create a branch from the latest default branch in its own worktree. If a rule forbids branches, worktrees or PRs, go to the furthest permitted step and name the rule. If the repository keeps active plans in a folder such as `plans/planned/`, put the plan there.
6. Give the edge-case reviewer (Gemini Neon, or the chosen fallback) the plan and the relevant code, read-only. Ask for edge cases, failure modes, ordering and data risks and missing acceptance checks, each tied to a plan section or file. Verify each against the code, add the accepted ones to the checklist, and note why others were rejected.

## 2. Waves

Split the plan by dependency. Independent waves may run in parallel, each with its own worker, worktree and branch off the task branch. At most four agents at once, including you.

A brief stands alone: checklist items and plan sections, accepted edge cases, worktree, branch and destination, files not to touch, the focused checks with expected results, and stop conditions. Workers add tests that fail without the change, run checks through the host's build launcher if one is configured, commit, and return the SHA, commands and results.

After each wave, integrate it into the task branch, run the affected checks on the integrated tree, and update one short summary of what now exists. New workers read that summary instead of old handoffs. A worker's "done" is a claim until you have checked the diff against its items.

## 3. Review each wave

GPT Sol reviews the implementation of every wave, also when it touches stored data, permissions, security, concurrency or recovery paths. Use GPT Astra only for a question about design or architecture, such as module boundaries, the data model or a public contract that the wave sets or changes beyond the approved plan. Give the reason in one line, and limit that review to the design. Run the edge-case search on the same diff in parallel when available.

Reviewers are read-only and check the wave's own items and the regressions it could cause. Verify each finding yourself, then accept it, reject it with a reason, or defer it. Round 2 checks only the fixes. There is no round 3.

A demonstrated defect in correctness, data, security or required tests that is still open after round 2 **blocks the PR**. Take it to the user with options. Only what the project's review criteria allow to ship may become a known limitation.

## 4. Verification

Every checklist item needs evidence that is valid for the final candidate. Run the full required checks once on that candidate, and reuse results only while their inputs are unchanged. Hosted CI runs you would start or rerun need approval that names the workflow and ref.

**Use a VM** when the change cannot be tested safely or truthfully on the host: installers, partitioning, bootloaders, system services, package installation. Use the target system of the plan, and follow the project's VM recipe if it has one.

- A fresh headless disposable VM with console logging for each run (for example KVM/QEMU on Linux, or the host's virtualization tool on macOS/Windows), from an image whose checksum and signature you verified. The image may be cached, the VM is never reused. Keep disks and logs in a directory per run under the host's scratch location, not in a RAM-backed temp directory.
- Go through the workflow as a user would, including the reboot into the installed system. Save the serial log and output.
- Afterwards, also after a failure, stop the VM, delete its disks, NVRAM, domain and scratch directory, and confirm that no process is left.

**Verify a GUI** in the host's shared preview when available (such as T3 Code's preview), otherwise in headless Chromium or Playwright, never in a foreground window.

- Walk each workflow of the plan through its views, states and sizes, and show the screenshots. Do not answer dialogs that need the user's own decision, such as interviews or approvals. List them as manual checks.
- Then run the GUI breaker pass (using the chosen breaker models, or ask the user if unavailable), each from a reset state: invalid and boundary input, repeated clicks, navigation and reload during an operation, empty and large data, error paths. They do not edit code, and give steps and a screenshot for each finding. The reviewer reproduces each finding. Only reproduced findings reach a worker, and one second pass checks the fixes.

## 5. Pull request

1. Update against the latest default branch and rerun what that affects.
2. When every item is verified, move the plan to the repository's archive, if it has one.
3. Push the task branch and open the PR, with the `file-pr` and `pr-writing` skills if available. The body is for the reviewer: problem, result, the checklist with evidence, findings with their disposition, model substitutions and skipped slots, known limitations.
4. Get two fresh reviews of the whole PR diff from distinct providers when available (preferring GPT Sol and Claude Fable, with the host's fallback; if unavailable, ask the user which reviewer models to use), with the same verification, two-round and blocking rules.
5. Leave it green and mergeable: required checks pass and every finding is fixed or dismissed with a written reason. If that is not possible, say "not ready" and what blocks it.

## 6. Finish

Remove the workers' worktrees and merged worker branches. Keep the task branch and its worktree until the merge. Confirm that no VM, server or preview tab you started is still running.

Report the PR link, branch and head SHA, the checklist with evidence, findings with their disposition, substitutions and skipped slots, checks that did not run and why, and known limitations.

## Stop and ask

- An ambiguity appears later that changes behavior, data or scope. Pause that wave, not the others.
- The plan conflicts with a repository rule, or a finding shows that the plan itself is wrong.
- A destructive step outside a VM or worktree is needed.

Never weaken, skip or delete a test to get a green result.
