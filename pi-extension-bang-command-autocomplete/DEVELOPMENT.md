# Development guide: Bang command autocomplete

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Runtime entries

The `pi.extensions` manifest keeps `index.ts`. The `omp.extensions` manifest selects `omp.ts`. Both ship in the archive, together with all three guides. Host peers are optional so either host can install without pulling in the other.

`index.ts` owns command indexing, ranking, learning, persistence and command registration. Its optional provider adapter is used only by the OMP entry. No runtime Pi SDK import is needed. The `envFlag` and `getAgentDir` imports require `@firstpick/pi-utils` at `^0.3.3`.

`omp.ts` adapts OMP 19.2.1's native completion factory. The shared registration subset is type-cast once at this boundary. Actual host checks must cover session events, `user_bash`, extension events, notifications and command dispatch whenever that assumption changes.

## Native editor contract

OMP's composer does not treat bare bang input as an automatic completion context. Explicit Tab calls `getForceFileSuggestions`, so the adapter asks the shared bang provider first and falls back to native file completion when there are no bang results.

OMP passes an `AbortSignal` and an incremental result callback to `getSuggestions`; Pi passes its own options in the fourth position. Bang lookups use the local synchronous index without passing OMP's signal into Pi's options slot. Other lookups retain OMP's original arguments. Native apply, inline hints, synchronous slash/model completion and inline replacements are forwarded with their original receiver.

The shared matcher handles one or two leading bangs and preserves them in command and full-line values. Flag suggestions replace only the current flag prefix. Completion does not submit editor text or invoke a shell. Actual PTY checks, rather than registration alone, establish editor dispatch and acceptance behavior.

## Learning and storage

`user_bash` learns at submission, before execution outcome. The `fish-user-bash:executed` extension event also feeds learning for consumers that intercept the standard event. Command parsing retains its existing whitespace-token approach, optional `sudo` handling and flag extraction. This is a suggestion index, not a shell parser.

The runtime JSON object has `commands`, `flags` keyed by command, and `lines`. Legacy string arrays are accepted. Writes sort the stored collections. Malformed files are ignored; persistence failures keep in-memory suggestions. Writes are neither atomic nor merged between processes. The default remains the shared Pi agent state path; do not silently redirect it for OMP.

History is opt-in and contributes executable names only. Never use live history in tests. A `!!` submission is still learned, including its full line. The README warning must remain visible.

## Verification

Run from a dependency-equipped checkout or private copied graph:

```bash
npm test
npm run check
npm pack --dry-run --json
```

On the configured Linux host, run these through the host's resource limiter with disposable HOME, XDG, agent and runtime-store paths. `tests/autocomplete.test.mjs` creates synthetic Bash, Zsh and Fish histories and checks both host wrappers, marker preservation, ranking, flags, full lines, native argument forwarding, refresh and fresh-process persistence. Its controlled provider double checks the wrapper contract; it cannot establish native editor behavior.

For release verification, link the package in an isolated OMP 19.2.1 HOME and launch a fresh native session. Request and accept `!`/`!!` completions, check ordinary prompt and file delegation, run status/refresh, and submit only a private executable that records exact argv and cwd. Assert that completion acceptance creates no execution record. Start a second process using the saved runtime store and verify commands, flags and full lines again. Repeat with history disabled and enabled using synthetic files. Check Pi 1.6.0 interaction as a regression.

Pack the final source, extract outside the repository, compare every shipped file byte-for-byte, and repeat native host behavior from that extracted directory. Keep raw PTY, actions, environment, invocation records, exit statuses and screenshot hashes. Use the repository's terminal renderer for actual terminal PNGs. No fresh registry installation claim is valid until pi-utils 0.3.3 is published.
