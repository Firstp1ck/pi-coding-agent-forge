---
name: rewrite-in-rust
description: Port an existing codebase, library, module or subsystem to Rust, or assess whether to - from C, C++, Go, Java, Python, TypeScript and others, incrementally or as a complete port. Use for rewrite, migrate, oxidize or RIIR requests. Also for resuming a migration with records under migration/. Not for new Rust code, Rust-to-Rust refactors, or adding one Rust dependency.
license: MIT
---

# Rewrite in Rust

A port fails in two quiet ways: the Rust version compiles but behaves differently, or it copies the source's memory model and hides it in `unsafe`. So build a judge that compares both versions first, then translate behavior, not syntax.

The original implementation is the evidence. Compiling, equal behavior, soundness, performance and release readiness are separate claims, and each needs its own proof.

## Choose the path

| | Small | Large |
| --- | --- | --- |
| Source inside the boundary | up to about 30,000 lines or 50 units | more |
| Dependencies | no cycles between planned crates | cycles, or a framework to replace |
| Work | one worker, a few sessions | parallel workers or many sessions |

**Small module:** do steps 1, 3, 4, 6, 7 and 8 in one go. The contract is a short list in the reply or in one file. Use the recommended answers from [the decision catalogue](references/DECISIONS.md), state the ones that matter, and ask only when an answer changes public behavior or scope, or when the catalogue has no default. Ask those once, in one round. Start with the hardest unit, and get the estimate approved before the rest unless the request set a cap. Skip the pilot, the manifest and the registers, except an unsafe-register entry for each `unsafe` block, function or impl.

**Large migration:** follow all steps, keep the records from [RECORDS.md](references/RECORDS.md), and read [LARGE-SCALE.md](references/LARGE-SCALE.md) for dependency tiers, cycles, survey builds, workers and resuming. A whole application is large by default.

**Assessment only:** do step 1 and answer in the reply. Do not write files.

## 1. Assess

Read the implementation, callers, tests, build files and CI. Find out:

- The boundary, its public interfaces, and why Rust is wanted. Which result would show that it worked?
- Whether the original builds and runs here. Without it, or recorded output from it, equal behavior cannot be claimed.
- How many tests use the public interface and how many import internals. Only the first group can judge both versions unchanged. Give three examples of each.
- Designs without a direct safe translation: back-pointers, self-references, intrusive lists, type punning, mutable globals, `longjmp`. They are redesign work and belong in the estimate.
- What the build does besides compiling: generated code, installed files, man pages, scripts, feature detection, translations. Cargo does none of this.
- Platforms, packaging, native dependencies and framework services that must stay or need a bridge.
- Compute, disk, time, model access and spending limits that are available.

Say so when a partial port, a kept dependency or no port is the better answer. An assessment ends with boundary, path, motivation, judge, redesigns, estimate with its drivers, open decisions by ID, and a recommendation. [RECORDS.md](references/RECORDS.md#assessment-summary) has an example.

## 2. Collect the user's decisions

For a large migration the choices in [DECISIONS.md](references/DECISIONS.md) belong to the user. Ask them once after the assessment, not per unit:

1. Record what the code already answers as `discovered`, and drop what does not apply.
2. Ask first whether the user accepts all recommended answers. Ask entries without a default in the same round.
3. If not, ask the open entries in as few rounds as possible, each with its recommended answer and reason.
4. Record ID, answer, source and date. Do not ask a recorded ID again unless evidence changed. Work that depends on an open entry waits.

A saved interview or questionnaire result for this migration counts as answers.

## 3. Build the judge

Pin the source revision and keep a runnable original that nobody edits. Run its checks first and record failures it already has.

Compare both versions through the same outside interface: CLI, exported API, HTTP, files or protocol. Tests of the public interface run unchanged. Port tests of internals together with the unit they protect, or replace them with a parity harness (D-ORACLE-02).

Compare what callers can see: values, errors, exit status, stdout and stderr, order, file bytes and permissions, cleanup, callback order, limits, malformed input. Normalize only differences that are documented as irrelevant. Do not sort away an order, loosen a tolerance or drop a field.

**Demonstrate that verification can reject a wrong implementation:** change one expected output or one behavior in a copy and see the check fail. If only part of the behavior is covered, list the rest and do not claim equivalence for it. Do not replay production writes to collect a baseline.

## 4. Choose the strategy and write the contract

| Strategy (D-SCOPE-02) | When | Discipline |
| --- | --- | --- |
| Incremental replacement | the program must keep working, and the boundary is usable | test the temporary interop; keep every integrated build working |
| Separate complete port | the program is bounded and has a strong judge | keep the original; track placeholders and later source changes |
| Redesign | the user asked for it, or the structure cannot meet the goal | specify and validate the new design on its own |

The contract is the single source of truth: revision, boundary, strategy, decisions, what must stay compatible, intentional differences, kept dependencies, and the check commands with budgets. Do not add a redesign, dependency change or feature that was not asked for. Report defects in the source; reproduce or fix them as D-ORACLE-04 says. Never reproduce undefined behavior; define a safe replacement and record it.

If two people could translate a construct differently, write a numbered rule, for example:

```text
R-INT-02  uint32_t arithmetic in checksum.c wraps by contract: wrapping_*; checked_* everywhere else.
R-STR-01  Identifiers are bytes, not UTF-8: &[u8]/Vec<u8>; decode lossily only for diagnostics.
R-OWN-03  node->parent becomes Option<NodeId> into the Tree arena; no Rc, no raw pointers.
```

**The rulebook is read-only inside a batch.** A queued change ends the batch. Apply it under D-PROC-01, raise the rulebook version, and recheck the units it affects before the next batch. A failure seen three times is a rule defect, not three instances.

During the port, freeze the source or track its new commits in the parity ledger (D-SCOPE-04). A clean Git merge does not show that a fix reached the Rust version.

Read [SOURCE-LANGUAGES.md](references/SOURCE-LANGUAGES.md) for interop, missing types in dynamic sources, framework services and test classes.

### Write Rust, not translated source

Keep behavior, interfaces and responsibilities. Do not keep sentinel codes, out-parameters, manual cleanup or inheritance mechanics. Follow the project's edition, lints and crates.

Easy to get wrong without any compiler error:

- Plain `+` panics in debug and wraps in release. Choose `wrapping_*` or `checked_*` from the source's contract.
- A missing value and an explicit null can mean different things. `Option<T>` merges them.
- Paths and identifiers are often bytes, not UTF-8.
- Map iteration order, `zip` cutting off the longer side, float operation order, and side effects inside assertions.
- Cancellation, such as Go's `context`, and destructor order need an explicit design.

For ownership questions, redesign patterns and the full checklist, read [RUST-DESIGN.md](references/RUST-DESIGN.md).

### Unsafe policy

If a direct translation needs `unsafe`, change the design of that unit first. `unsafe` is permitted in two cases only (D-RUST-01 may be stricter):

1. **Unavoidable FFI**, in one module behind a safe owning wrapper.
2. **A measured hot path:** the best safe version was benchmarked and misses a budget in the contract, and the `unsafe` version meets it with a reproducible, material gain on the target configurations.

These are never reasons for `unsafe`: satisfying the borrow checker, matching the source structure, convenience, expected speed without a benchmark, or "the original did it". The same goes for `clone()`, `Rc<RefCell<_>>`, `'static` or a leak added only to make an error disappear.

Put `#![forbid(unsafe_code)]` in every crate that needs none. In the others, deny `unsafe_op_in_unsafe_fn` and `clippy::undocumented_unsafe_blocks`, and give each block a `// SAFETY:` comment, a safe test oracle for a hot path, and an entry in the unsafe register.

## 5. Pilot

For a large migration, take a few units through the whole workflow before scaling. Choose the difficult ones: ownership, error recovery, callbacks or FFI, a test port, and at least one design that would need `unsafe`. Easy units give a wrong estimate.

Measure cost per unit, findings, repair rounds and the performance baseline. Fix the rules and the judge. Then present round two of the decisions: estimate, model plan, redesigns that change a public signature or layout, deviations and queued rule changes. Do not scale without the estimate approval (D-BUDGET-01) unless the request already set a cap. If the pilot does not converge, reduce the scope or change the strategy.

## 6. Translate and integrate

For each unit: read the source, its callers and the rules in force; implement errors, cleanup and side effects too; review; run the unit's checks; record the revision.

- Give an independent reviewer the source, the change and the rules, without the implementer's explanation. If none is available, do a separate pass and say that it was not independent. Review material changes again after findings are fixed.
- A long comment that justifies a workaround is a finding. So is `unwrap` or `expect` on a recoverable path outside tests.
- Mark unfinished code as `todo!("MIG-042: ... from glob.c:310")`, never with a dummy return value. Stubs are allowed only in a separate port, when they save work, and each needs a condition for its removal. A green build over hidden code is not progress.
- Run benchmarks after each batch. A regression beyond the budget blocks like a failing test, except for measured interop cost under a temporary budget in the contract.

Parallel work needs separate write areas and the isolation rules in [LARGE-SCALE.md](references/LARGE-SCALE.md).

## 7. Converge

Run `cargo fmt --check`, `cargo clippy` with warnings denied, and the judge on the integrated revision, in debug and release, with the relevant features and platforms. Reproduce each failure on the original to separate regressions from inherited, environment and judge defects. Every source commit that the parity ledger lists as missing or partial becomes a queued unit. Fix the shared rule or cause and recheck every affected place. Do not weaken a test or swallow an error to get a pass.

Check soundness separately: a small number of `unsafe` blocks or a SAFETY comment is not proof. Use Miri where it supports the code, and sanitizers or fuzzing across FFI. Report what could not be run.

With records on disk, run from this skill's directory:

```bash
node scripts/check-migration.mjs --records <repo>/migration --rust <repo>/<rust-dir>
```

It lists missing or open decisions, `unsafe` without a SAFETY comment or register entry, performance entries without a benchmark, and leftover placeholders. It exits 1 on findings; without Node.js, check these by hand. It cannot judge whether a SAFETY argument is true.

If the same failure survives the agreed number of repair rounds, stop that part and look at the rule, the design or the judge. At a spending cap, stop, keep the evidence and report the next step.

## 8. Accept and hand off

Check the contract, not the progress notes: all units accounted for, deviations approved, checks passed on the exact candidate revision with skips explained, budgets met, source changes reconciled, packaging and platforms shown to work, and a way back.

Retire the source only within the request, after acceptance, and with a recoverable copy. The port itself does not include merging, publishing or deploying.

State the level reached: assessed plan, draft port, verified component, integrated candidate or released replacement. Then report the evidence with revisions, configurations and measurable costs, intentional differences, remaining native code, gaps and the next step. The [handoff shape](references/RECORDS.md#handoff-summary) has an example. Worked Rust code for the fixture judge, arena, typed errors, FFI wrapper and a permitted hot path is in [EXAMPLES.md](references/EXAMPLES.md).

To resume, read the contract, rulebook and manifest, compare their revisions with the working tree, and recheck what changed. A changed dependency also invalidates the reviews and checks it affects. Do not trust the last session's summary.

## Pi adapter

In Pi, Grill Me and the questionnaire extension can run the decision rounds, if installed. Both need an interactive session.

1. Write the plan with an "Open decisions" section: ID, choices, recommended answer. Use `migration/ASSESSMENT.md` for round one and `migration/PILOT.md` for round two. Without permission to write files, keep it in the reply.
2. Look for a saved result for this migration and round, such as `migration/ASSESSMENT.grill-me.md`. Use its answers, and ask only the IDs it leaves open. A result that does not name this migration does not count.
3. Otherwise offer the command to the user: `/grill-me migration/ASSESSMENT.md`, or bare `/grill-me` if the plan is only in the conversation. Say that it replaces the project's current interview state. Never issue the command yourself, and never answer its questionnaires yourself.
4. In the interview, ask the accept-all question first; if the user accepts, record the other open entries as `default accepted`. Otherwise use the decision ID as question `id` and at the start of the prompt, in catalogue order, with at most twenty questions per questionnaire. Record what the code settled as `resolved` with `discovered: <evidence>`. Save the result next to the plan, or in the default result file when the plan is only in the conversation.
5. Without Grill Me, use the questionnaire extension in the same order, or ordinary conversation.
6. Copy every answer and its source into the contract, which stays the source of truth.
