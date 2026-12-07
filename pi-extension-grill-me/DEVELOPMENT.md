# Development guide: Grill Me for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Architecture

`omp.ts` calls the shared registration with OMP exclusive scheduling. `index.ts` owns the command prompt, project-local persistence, and the three Grill Me tools. `/grill-me` checks the UI mode and questionnaire registration before it creates state or sends the kickoff message. This ordering prevents an unavailable command from replacing an existing interview.

The interview loop remains model-guided. The command sends a protocol that tells the model how to build rounds, handle questionnaire results, record answers, and save complete or partial results. There is no deterministic interview state machine in this extension. Tests can verify the generated protocol and runtime boundaries, but they cannot prove that an arbitrary model will obey every instruction.

## Questionnaire loading

The package declares `@firstpick/pi-package-questionnaire` as an exact runtime dependency and lists it in `bundledDependencies`. Pi packages use separate module roots, so the dependency must be present in the Grill Me tarball.

The package manifest exposes the Pi and OMP Grill Me entries separately. During `session_start`, that entry point checks `pi.getAllTools()`:

1. If a `questionnaire` tool already exists, Grill Me keeps it and does not register another one.
2. Otherwise, Grill Me imports the bundled `registerQuestionnaire` factory and registers its tool, passing `exclusive` only in OMP.
3. A second check after the import protects against another extension registering the tool while the import is pending.
4. An instance flag prevents repeated session hooks from registering the bundled tool again.

This supports standalone installation and coexistence with a separately loaded questionnaire package without adding a global registry.

The dependency's skill file ships with the bundle but is intentionally not registered as a Pi skill by Grill Me. The tool already supplies its schema and usage guidelines. Grill Me supplies its own interview protocol, including stopping rather than asking in chat when a questionnaire is cancelled or unavailable. If a separately loaded questionnaire skill suggests a chat fallback, the kickoff prompt explicitly replaces that advice for the active Grill Me interview.

## Command protocol

The kickoff prompt requires the model to:

- inspect the codebase before asking for facts the project can answer;
- group currently independent decisions into rounds of no more than 20 questions;
- use questionnaire for every initial and follow-up decision;
- give each question stable IDs, choices, Other support, and a recommendation;
- resume clarification with the exact questionnaire ID and revision;
- record all newly returned explicit answers in one `grill_record_turns` call, in questionnaire order, with one question per entry;
- skip empty batches and never replay already recorded answers after clarification;
- convert option IDs to visible labels and retain all multi-select and custom values;
- evaluate a completed round before opening another one;
- stop after cancellation or unavailability and save answered decisions as partial results;
- save final results only after all identified ambiguities are resolved.

When `/grill-me` receives no plan, it writes a sentinel plan to state and asks the model to use questionnaire intake. The protocol requires recording the resolved plan-intake answer before any codebase discovery or other turn, because the first resolved answer replaces that sentinel. A stop choice remains a recorded answer and leads to a partial save through the model-guided protocol.

## Tool contracts

### `grill_record_turns`

The preferred questionnaire recording tool accepts `{ turns: [...] }` with 1–20 entries, matching the questionnaire round limit. Each entry has these fields:

- `question`
- `recommendedAnswer`
- optional `userAnswer`
- `decisionStatus`, one of `resolved`, `open`, or `needs-codebase-check`
- optional `notes`

A resolved turn requires a non-blank `userAnswer`; notes are not an answer. Validation checks every entry before reading or changing state. Invalid batches throw an error for Pi to report as a tool failure, without saving any turns. The error identifies the entry when a resolved answer is missing. Answers are trimmed, and all optional notes and statuses are preserved.

Both recording tools share `recordTurns`, which queues the entire read-modify-write window with Pi's `withFileMutationQueue` and writes state once per call. Pi recording tools retain sequential execution. All three OMP persistence tools declare `concurrency: "exclusive"`, as does the bundled questionnaire. OMP 19.2.1 defaults unset concurrency to shared execution and ignores Pi's sequential metadata. A record followed by a save in one provider batch therefore requires exclusive scheduling to save the newly recorded turns. This protects recording calls within one Pi process, not concurrent processes or an overlapping `/grill-me` state reset. File writes retain the existing persistence behavior; this is not crash-safe transactional storage.

The batch response reports `Recorded N grill turns (#first–#last)`, with `details.path`, total `details.count`, and the newly `details.recorded` count. Each turn remains separate in state and Markdown. A one-entry batch supports plan intake and partial questionnaires. Empty batches are rejected.

The model converts option IDs to visible labels and includes every selected label and custom Other value in `userAnswer`. It must submit only new answers after resume. Recording is append-only, without automatic retry deduplication.

### `grill_record_turn`

The existing single-question tool accepts the same fields directly and retains its successful response and count. Use it for individual answers or codebase discoveries. Questionnaire rounds should use `grill_record_turns` instead. Both tools apply the same validation; validation failures now throw rather than returning an `isError` field that Pi ignores on successful execute returns.

### `grill_save_results`

The tool reads the active state and renders Markdown. It accepts an optional project-relative output path, shared-understanding summary, agreed decisions, open risks, and next decision. The default path is `GRILL-ME.md`. Path resolution rejects lexical traversal and resolves the destination parent against the real project root. The final file is opened with `O_NOFOLLOW`, refusing a symlink before truncation. Existing destination directories are required. This is a path boundary check, not protection against an external process replacing directories concurrently.

## Persistence format

State lives at `.pi/grill-me/state.json` under the active project. It contains timestamps, the project directory, the interview plan, and an ordered array of turns. This file-based format predates questionnaire rounds and remains unchanged.

`grill_save_results` renders that state with the plan and each recorded turn. Optional final or partial summary fields are appended as separate Markdown sections.

## Test design

`tests/grill-me.test.ts` uses a mock Pi API and temporary project directories. It covers:

- the generated round, clarification, cancellation, and partial-save instructions;
- plan intake and replacement of the missing-plan sentinel;
- UI, mode, missing-tool, and inactive-tool guards without state replacement;
- standalone bundled questionnaire registration, repeated hooks, and existing-tool coexistence;
- exact dependency and bundling metadata;
- ordered batch persistence and Markdown export for multi-select, custom answers, notes, and mixed statuses;
- schema and runtime batch limits, malformed entries, and invalid later answers without partial writes;
- single-entry plan intake, mixed single/batch recording, and concurrent recording without lost turns;
- prompt and tool guidance preferring batches, skipping empty results, and avoiding replay after resume;
- the existing record and Markdown save behavior.

Node's built-in TypeScript stripping normally rejects `.ts` files below `node_modules`. Pi itself loads extension TypeScript through jiti. The test-only `register-typescript.mjs` hook supplies equivalent type stripping so the bundled questionnaire factory can be exercised by the Node test runner.

## Local development

From this package directory, you can link the extension entry point into Pi's global extension directory:

```bash
ln -s "$PWD/index.ts" ~/.pi/agent/extensions/grill-me.ts
```

Run `/reload` in Pi after creating or changing the link. Local linking changes the active Pi setup and is separate from running the package tests.

## Validation

Run the package checks from `pi-extension-grill-me`:

```bash
npm test
npm run check
npm run smoke
npm pack --dry-run --json
```

When a change consumes questionnaire runtime behavior directly, also run from `pi-package-questionnaire`:

```bash
npm test
npm run check
```

The package dry run must include the bundled questionnaire entry point, runtime, skill, license, README, and package manifest. Inspect the tarball list rather than assuming a declared dependency was bundled.

For documentation changes, run the repository Markdown whitespace check and verify each relative link:

```bash
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```


## Dependency and release order

Grill Me 0.1.10 bundles the published Questionnaire 0.1.2. Run `npm ci` in the package directory before packing. The lockfile pins the registry tarball and its integrity. Compare every bundled Questionnaire file with that tarball, including file modes. A checkout linked before the dependency update can still contain 0.1.1, which lacks the registration function Grill Me calls. Grill Me 0.1.9 was packed from such a checkout and fails on startup when no separate questionnaire tool is loaded.

`npm pack` and `npm publish` run the test suite through `prepack`. The metadata test fails when the bundled Questionnaire version differs from the declared dependency, and the registration tests fail when the bundled factory is missing.

The archive must ship both entries, all three guides, and the complete bundled Questionnaire runtime. Tests remain source-only. A source checkout also needs Pi's coding-agent module and TypeBox for Node checks, even when only OMP is tested, because the shared mutation queue import retains Pi compatibility.

## OMP lifecycle validation

The readiness worker uses a synthetic loopback OpenAI-compatible provider in disposable HOME, XDG and workspace directories. Actual `/grill-me` dispatch starts native questionnaire dialogs, clarification resumes with the exact returned ID and revision, recording runs in a batch, and the saved Markdown is compared with explicitly entered answers. Scripted delivery demonstrates mechanics rather than arbitrary model compliance.

Validate source and extracted archives outside the repository, standalone fallback and separately linked Questionnaire in both load orders, missing-plan intake, partial cancellation without reopening, disabled or unavailable UI without state replacement, all-or-nothing invalid batches, concurrent recording and record/save ordering, and path boundaries. Browser checks use integrated WebUI with native extension dialogs and retain RPC and provider traffic. Capture real PTY frames, replay them through pinned xterm.js 6.0.0 in headless Chromium, inspect screenshots, and retain commands, failures, source hashes, archive hashes and persisted state.

Do not pass the late fallback tool in a standalone OMP `--tools` list at startup. OMP validates that list before `session_start`, when Grill Me registers its fallback. Start normally or link Questionnaire separately first. Tool discovery must be checked after session startup rather than inferred from link success.
