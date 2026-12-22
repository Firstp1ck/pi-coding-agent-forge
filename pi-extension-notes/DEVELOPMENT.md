# Development guide: Notes for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host entries

`index.ts` retains Pi's `Text` renderer and stop/start terminal handoff. `omp.ts` uses native row rendering and `ExtensionUiHost.suspend()` for the same external-editor process. `editor.ts` owns a private temporary directory, editor argv, exit handling and cleanup. The existing editor command parser splits on spaces; it does not implement shell quoting.

`core.ts` owns commands, storage, lookup, rule classification and tools. `host.ts` describes the narrow host callbacks. OMP casts only at the shared Pi-typed boundary, preserving native arrays and dialogs at runtime. No removed Pi TUI classes are imported by the OMP entry.

OMP's `note_update` and `note_delete` register `concurrency: "exclusive"`. The real host schedules these across the tool batch. Cancellation is checked at entry, passed to the native deletion dialog and rechecked after the dialog settles before mutation. Pi retains its existing tool registrations and dialog semantics. Pi 1.6.0 defaults these tools to parallel execution, so another tool can update a note while deletion confirmation is pending. That pre-existing behavior is not changed by this port.

## Preserved storage and prompt contracts

The catalog is `{version: 1, notes: Record<string, NoteMeta>}`. Each note retains `slug`, `title`, `file`, `createdAt`, `updatedAt`, `isRule` and `preview`. Markdown stores content alone. Duplicate creates overwrite the matching slug and retain `createdAt`; colliding renames are refused. Generated titles retain the first-two-word and local timestamp format.

Rule classification remains title or content beginning with `rule`, case-insensitive after trimming. Prompt inclusion remains opt-in, selects at most 20 newest rule notes before skipping unreadable/empty files, and appends the original rule heading. Pi concatenates a string. OMP copies the original string-array blocks without modifying their bytes and appends one string block. Provider-request evidence establishes delivery only, not model compliance.

Storage errors, cross-process writers and stale content cached after external edits retain their existing limitations. The catalog is not transactionally coupled to Markdown writes. Do not silently redesign storage or rule policy as part of host compatibility work.

## Tool contracts

All names and result fields remain compatible:

- `note_list({limit?, includeRulesOnly?})` returns text and `details.count`, `total`, `notes`. Notes expose slug, title, updatedAt, isRule and preview. Default limit is 20, clamped to 1–100.
- `note_read({query})` rejects an empty or missing query and returns text plus `details.note` with slug, title, updatedAt, isRule and content.
- `note_update({query, content})` rejects an empty query or trimmed-empty content, trims replacement content and returns slug, title, updatedAt and isRule.
- `note_delete({query, confirm})` requires explicit `confirm: true`. Interactive calls additionally confirm with the user. It returns slug and title. Noninteractive explicit-intent calls do not wait for a UI.

## Verification

No test suite existed in the baseline 0.2.4 manifest. With the host peer packages and tracked local `pi-utils` available in a private dependency graph, run `npm test` on Node.js with TypeScript stripping support. The source-only tests use actual filesystem bytes and controlled host callbacks to check both entries, duplicate saves, rename, refusal, query failures, prompt arrays and a dialog that returns approval after cancellation. They do not prove native scheduling or rendering.

Actual host acceptance must also run Pi 1.6.0 and OMP 19.2.1 against source and the final tarball. Use private HOME/XDG/agent/workspace/notes paths, disable implicit providers and use a loopback synthetic provider. Check native slash dispatch, external-editor create/edit/nonzero/unchanged exits, restart persistence, tools, index and Markdown bytes, confirmation Yes/No/Escape, abort/deadline, and parallel mutation ordering. Inspect serialized requests for rules off/on, initially missing or empty rules, and ordinary notes. Separately check that externally removing or emptying an already cached rule retains its text until restart or inclusion is disabled. Check slug lookup without the `.md` extension. Capture raw PTY bytes and render them without adding synthetic rows.

On the shared Linux host, launch all checks, installs, packs, fixture hosts and headless rendering through the host's resource limiter before an allowlisted environment. Never use live note, configuration, credential or session files. Keep the final archive outside the checkout, compare each packaged file byte-for-byte, check guide links/fences and run `git diff --check`.

Both manifests must ship their host entry, shared runtime and all three guides. `@firstpick/pi-utils ^0.3.3` is the verified local minimum and remains unpublished. Publish the utility first when release publication is separately authorized; local linking does not prove a fresh registry install.
