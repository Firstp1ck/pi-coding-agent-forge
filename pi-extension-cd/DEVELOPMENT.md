# Development guide: cd

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Entry points and session contract

`core.ts` owns commands, ranking, argument handling and the unchanged version-1 JSON store. `index.ts` injects Pi session creation; `omp.ts` injects OMP session creation through the `omp.extensions` manifest. The manifests declare all runtime entries. There are no bundled skills, themes, or prompts.

The shared command uses common command-context methods. The OMP adapter uses the string-only `switchSession(path)` call. Pi supplies a `withSession` callback and performs committed-history updates and success reporting there, using the replacement context because Pi invalidates the original context after a switch. The OMP entry casts the registration type at this narrow boundary because the SDK types differ; actual behavior is covered by both hosts. No Pi runtime SDK import is loaded by the OMP entry.

The injected factory returns `Promise<string>`. Await `SessionManager.forkFrom(source, targetCwd)` before reading its file path. OMP uses public `SessionManager.createEmptySessionFile(targetCwd)` for empty sessions; no OMP private fields or journal writes are used. Pi retains its existing deferred-header initialization through `_rewriteFile`, with the existing file-entry fallback confined to its entry point. A persisted fork failure propagates, without an empty-session fallback.

After waiting for idle, the command validates the target and source persistence. It records history and reports success only after `switchSession` returns without cancellation. A rejected or thrown switch preserves the source and leaves history unchanged. An already-current target records a visit and reports that no switch was needed.

The store remains `{version:1, aliases, history}`. Entries retain `path`, `uses`, `firstUsed`, and `lastUsed`. Atomic writes come from pi-utils. Writes remain best effort and concurrent edits are not merged.

## Host prerequisite

Stock OMP 19.2.1 returns `{cancelled:true}` when the extension switches to a different cwd. The required host change is in `src/modes/controllers/extension-ui-controller.ts`: its extension command callback must provide the supported cwd-change callback to `AgentSession.switchSession`, returning true for a permitted transition. Native `session_before_switch` vetoes must remain effective.

The reviewed private executable used for package verification has SHA-256 `22c6ffb14240469aad605e04dd28fb13ce9f1d518364b231298bb09e8f64625d`, built from upstream tag v19.2.1, commit `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`, with only the reviewed controller changed. Its controller SHA-256 is `9f120dcf446be6df82fcf992d40a83a878eb7d21535beeebcd06daf2912d5d4d`.

The stock executable SHA-256 is `e8b937f9bf023baa147bdd300ad5421af0a6ef8b1f350c47a9a93d5fca94feca`. Stock-host failure is an acceptance blocker. The package cannot promise installed OMP support based on candidate results. Installing or replacing the host is a separate parent-owned decision.

## Verification

Run checks through the host's build launcher, with disposable HOME/XDG/agent/project paths, an explicit `PI_CD_HISTORY_STORE_PATH`, an allowlisted environment, and NVMe `TMPDIR`. Disable local provider discovery. Never use live auth, settings, sessions, or inference.

```bash
npm test
python tests/host-check.py --package /absolute/disposable/package \
  --out /absolute/evidence --host omp --executable /absolute/private/omp
python tests/host-check.py --package /absolute/disposable/package \
  --out /absolute/stock-control --host omp --executable /absolute/stock/omp --stock-control
python tests/host-check.py --package /absolute/disposable/package \
  --out /absolute/pi-evidence --host pi --executable /absolute/pi
npm pack --pack-destination /absolute/disposable/archives --json
```

The command tests inject asynchronous completion and explicit faults to check awaiting, no-success-on-cancel, history commits, and refusal to discard a failed fork. They do not establish SDK persistence semantics.

The actual-host fixture loads the package entry and drives literal commands in a PTY. A loopback SSE provider records the complete request, asks the built-in `read` tool for relative `marker.txt`, and checks target content and the original transcript. Disk reopening checks empty and appended sessions; OMP adds active-branch and artifact retention, native veto, picker select/cancel, and restart history checks. Raw terminal bytes, commands, environment, provider requests and session snapshots are retained. Render genuine PTY frames with the repository's pinned xterm/headless Chromium renderer.

Repeat against an extracted final archive outside the repository with independently supplied minimum-version pi-utils and no ancestor node_modules. Check archive files, dependency exports, documentation links/fences, and `git diff --check`. Keep stock-host failures and candidate results separate. Linux synthetic-provider checks do not establish model compliance or other-platform support.
