# Development guide: Memory Helper

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Entry points and contracts

`index.ts` owns normalization, formatting, filesystem operations, seven commands and six tools. Its default export registers the unchanged Pi behavior. `omp.ts` calls the same registration function with native `concurrency: "exclusive"` metadata on `remember_note` and `skill_memory_add` only. Read tools, parameters, result shapes, descriptions, commands, storage defaults and the explicit sensitive override remain shared. OMP's manifest does not merge with Pi's; each declares its own complete extension entry.

Tool results retain text `content` plus `details`: daily append reports file/timezone; skill append reports skill/file/timestamp/entry; skill read reports skill/file/found/content/truncated; searches report query/count/results; list reports count/entries. Errors remain host tool errors. No native inventory API is used.

Per-skill initialization checks existence, then appends the header and entry. Native exclusive scheduling prevents overlapping write tools in a single OMP batch from duplicating that header. It is not a cross-process filesystem lock or a queue for direct exported helper calls. Commands retain their prior behavior. Preserve the existing sensitive filter and explicit override; do not broaden daily-note policy as part of this adapter.

## Validation

Run `bun test` in a disposable graph containing local utility 0.3.3 and `typebox`. On hosts with the build launcher, put `~/.local/bin/t3-build` before an allowlisted private environment. The native registration regression compares complete tool contracts to Pi and checks only the two writers are exclusive. Memory tests independently specify persisted Markdown, repeated appends, bounds, name/path refusal and the existing sensitive override.

`tests/host-runtime.py --package PATH --utils PATH --out NEW_DIRECTORY --host omp|pi` runs the actual hosts with a scripted loopback provider in a private home. Launch it through `t3-build env -i ... unshare -Urn`; enable loopback only inside that namespace. It uses real package discovery, finite deadlines, synthetic files and retained provider/event/PTY evidence. No model inference occurs. Run it against source and the final extracted archive. OMP write instrumentation delays real append I/O to expose an overlapping batch and verifies persisted bytes independently. The observer does not register substitute memory tools.

Render retained native frames with `dev/omp/render-terminal.mjs`, pinned `@xterm/xterm@6.0.0`, existing Playwright and headless Chromium. Inspect the PNGs. Native type compilation and other platforms remain separate checks; actual execution does not establish model obedience.

## Packaging

Use `npm pack --ignore-scripts --json --pack-destination <private-directory>` in an isolated copy, then compare every archive member byte-for-byte with source. The published executable resources are `index.ts` and `omp.ts`; no skill, prompt or CLI resources exist. Tests are contributor-only and are not packed; copy them separately for archive regression checks and state that distinction.

The utility minimum is `^0.3.3`; verify its local `getAgentDir` export and publish that currently unpublished utility first. Never write into installed dependency namespaces to construct a graph. Parent lifecycle manifest updates, combined loading, independent reviews and release publication belong to the parent workstream.
