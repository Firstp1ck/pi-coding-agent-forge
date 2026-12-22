# Workflows ACP port completion

The first implementation candidate is not ready to integrate. Parent inspection found two contract violations and a missing required native check. Complete the existing approved port before using its original Sol and Astra review slots. This is an implementation correction and verification pass, not a new review round or a transport redesign.

## Frozen inputs and parent audit

- Candidate commit `cdf37401ee94e036cf6b01e49dabbc3b995b099d`; Workflows 0.2.1 package tree `071245ddf542b64c88ea05b6478395daae02b217`.
- The worker handoff's `ee2454df…` is the repository tree, not the package tree. The archive contains 55 regular files, not 53. Parent verified every member against Git and the clean installed copy.
- Archive SHA-256 `bcdd80a80a75bdd8441189b6c964b0684f65c8518db43f949dcb7cc8c3628ff6`.
- Parent verified all 842 retained artifact hashes and reran the complete source suite successfully. The actual Node/Bun prerequisite records 61 passing rows, twelve requests and no survivors. Its seven case launches stay within the original eight-launch prerequisite cap.
- The retained final OMP run has 69 passing rows. Pi candidate and baseline each have the same five failing rows: an outside-root `@` read and token/turn stop overshoot. These pre-existing failures remain visible; this pass must not change Pi behavior or silently claim an unconditional Pi pass.
- Parent proof is in `/path/to/reviews/omp-workflows-acp-parent-4HhG8B1X/`, including `audit.json`, `missing-source.json` and `usage-check.json`.

## Corrections and remaining verification

1. **Accepted P1: missing edit source admitted.** `checkOmpToolCall` permits a replace edit of absent `input.txt` when `nested/input.txt` exists. The shared nearest-ancestor containment check is not an existence check. Stock native apply can recover a missing source. Refuse that OMP-only recovery as the approved contract requires, without blocking an existing-file replacement or normal `write` creation. Add a fail-before regression and a genuine stock-host check of unchanged recovery-candidate bytes. Keep the known concurrent-filesystem-change limits explicit; do not claim atomic target binding or copy native edit internals.
2. **Accepted P2: incomplete usage accepted.** The production parent succeeds when the real telemetry extension reports missing cost, substituting zero. Missing `totalTokens` also succeeds. Validate every accounting field used by the existing formula, including finite cost and context tokens. Missing or inconsistent evidence must fail closed; preserve legitimate explicit zeros and the existing Pi formula. Add fail-before checks for individual missing fields, malformed records and valid zero-usage aborts.
3. **Required gate: native channel failures.** Unit tests against the real extension are useful but do not establish the real OMP boundary. Complete malformed/oversized/missing or inconsistent telemetry, lost/stalled readers, acknowledgement timeout and forced owned cleanup on the real installed port. Read `e2e/channel/DISPOSITION.md` before proceeding. Do not repeat the failed one-off `-e` import route. A private, publicly linked test plugin may drive the production runner and inject faults through its existing test seams. Keep product bytes unchanged during fault injection and label instrumentation. No host patches, private imports or replacement protocol implementation.

## Parent disposition of implementation choices

ACP's one-shot client response is permissible only inside the already approved task: the owned session, granted bash/edit tool, intact workflow policy and public host gate ordering must all hold. The adapter must never choose persistent permission or treat an unknown request as new authority. Preserve verification of rejected tools, foreign sessions and cancellation. Stock source emits `execute` for bash and omits kind for edit; document this version-scoped assumption.

The private per-task session directory is permissible because ACP always persists a session while the Pi task uses `--no-session`. Its bounded cleanup preserves the existing ephemeral task behavior. Verify normal exit, abort and forced termination without using a user's session directory.

Background/service bash and OMP-only edit shapes may be refused where Pi has no equivalent. For `~user`, URI/drive-looking paths and parent references after wildcards, establish their actual host meaning before retaining a refusal. Do not add a restriction to ordinary Pi-equivalent in-root paths merely to simplify parsing. Keep the approved URL/virtual-target refusals, normal search behavior and authored models. A newly necessary restriction or missing public interface requires a concrete stop report.

## Ownership and execution

One Claude Opus 5.5 worker at medium effort owns only `pi-extension-workflows/**` in a new T3-managed isolated checkout inheriting the frozen candidate. The predecessor has completed and its tree is clean. Parent owns canonical plans, ledger, integration and acceptance on `feat/omp-package-readiness`. No child fanout, other packages, host changes, push, publication or CI. Retain 0.2.1 while unpublished. Use current Utils 0.3.3 and existing dependencies only.

Read the original port and worker contracts, candidate handoff, parent proofs and retained failed native-fault attempts. Save a new handoff at `handoffs/omp/workflows-acp-port-completion-opus-v1.md` and evidence under a unique the review directory directory. Preserve all older evidence.

Before native execution, record expected values, commands and counts. Bound this completion pass to 96 native host/task process launches, 320 attributed synthetic provider requests and twelve minutes of executed native fixtures, with one harness-only correction. Count individual stock host/task starts, not only outer wrappers. Use focused cases while changing code, then one final full OMP matrix and a matching Pi comparison on the frozen final tree. If a setup prerequisite fails, diagnose it before launching hosts; do not spend the budget repeating an unsupported loader. Stop with partial evidence when the bounds or correction limit are reached.

Run source and exact archive checks, a clean installation, declared-minimum Node 22.19 checks, final native policy/accounting/cancellation cases and owned cleanup. All build, test, dependency, packaging and fixture commands use the host's resource limiter with its real bootstrap HOME. Put private HOME/XDG/agent/project state below the scratch directory, use loopback-only synthetic providers and no live credentials. No foreground GUI. Retain provider bodies, persisted results, timings, exits, process identities, inspected captures and failed attempts.

Return exact commit, package tree and archive hash with all omitted checks and deviations. Parent integrates only after resolving these blockers, then runs the original independent reviews with their two-round limit. Workflows and the final supported-inventory gate remain open; all readiness counts stay unchanged.

## Returned attempt and integration disposition

The worker completed at `e86d578c` with a native-start budget failure (99/96). Its observations remain partial; the cap is unchanged. Parent found and corrected a separate-group descendant cleanup defect in a separately planned bounded fix. The combined candidate is integrated at `00d88b5a` for the original independent reviews, without readiness acceptance. See [the parent lock](omp-workflows-acp-port-parent-lock.json) for evidence hashes and [the descendant plan](omp-workflows-descendant-cleanup.md) for its scope.
