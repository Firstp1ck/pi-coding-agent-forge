# Development guide: Remote access for Pi Web UI

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host boundary

`index.ts` exports the Pi default and a shared registration factory. `omp.ts` selects OMP explicitly through the native manifest. Both register `/remote`; actual native dispatch must be verified before adding an alias. OMP uses a native canvas rather than Pi custom render components. Native array widgets cap content at ten lines and would truncate QR codes. RPC controls retain payload type `firstpick.pi-package-remote-webui.controls`, version 1, the existing status key, and unchanged commands.

`index.ts` resolves the Web UI binary and invokes `lib/managed-startup.mjs` in Node for both hosts. This keeps `process.execPath` suitable for the provider's JavaScript supervisor launcher when OMP is compiled. `lib/process-utilities.mjs` uses Node's built-in TypeScript transform only for the resolved Utils process export, then removes the temporary loading hook. This lets plain Node load the published TypeScript utility without changing installed files or the native host's loader. The helper resolves `lib/rpc-supervisor-client.mjs` and `lib/agent-backend.mjs` relative to that exact binary's package root. It never resolves the management helper independently from another installation. The child environment and provider's backend directory resolver select the same scope as HTTP.

`lib/webui-process.mjs` selects PATH Node for compiled OMP and passes `--agent omp --pi <current-executable>`. Pi retains the current executable and default backend. Before spawning HTTP, it awaits `prepareWebuiStartup`. It passes the handle's private environment only through the child environment, commits the raw matching health body, requires `committed`, then releases the HTTP child. Foreign readiness, adoption, cancellation and commit failures never count as detached success. Output is capped at 20,000 characters. No private receipt is printed or placed in argv. Node preloads `lib/detached-output.mjs` for HTTP so an expected `EPIPE` after the startup helper closes its diagnostic pipes does not stop the detached server. Other stream errors still throw. Startup stderr remains available for bounded failure diagnostics.

HTTP readiness retains the 12-second deadline. Failure awaits owned HTTP termination within three seconds and the provider's bounded cancellation concurrently, preserving both the original error and cleanup errors. A rejected cancellation gets one retry with the same authenticated handle, allowing a delayed child exit to finish owned cleanup. Both rejected attempt errors remain in the final diagnostic. Cancellation uses the handle without attaching a controller or invoking scope shutdown. The helper also cancels on SIGTERM, SIGINT or loss of its parent stdin pipe. Preparation and commit use the provider's own finite budgets; the host applies a separate 60-second helper limit. Normal terminal shutdown after success and `/remote close` leave the successful server alive.

The production controller checks `/api/health` for `ok`, `webuiVersion` and exact `agent` before open, status, refresh, close or auth changes. Unknown and mismatched identities throw rather than looking offline or triggering a replacement. No cross-host fallback is permitted. The optional Web UI peer starts at the published 0.11.6, which supplies the supported ownership handle. Utils 0.3.3 supplies the imported process/text/network helpers; the package lock uses public registry metadata.

## Existing network and auth contract

The controller uses `/api/network`, POST `/api/network/open`, POST `/api/network/close`, and POST `/api/remote-auth/settings` with `{ "enabled": true|false }`. Web UI owns binding, address discovery and authentication. Keep those payloads and trust boundaries unchanged. Opening confirms LAN exposure, then offers PIN activation; `--yes` accepts both. Both mutation methods (`setRemoteAuth` and `openNetwork`) recheck matching, ready health immediately before their POST, including after awaited PIN approval or decline. The endpoint identifies a backend type, not an atomic server-instance token. Explicit auth changes have their own confirmation.

QR generation uses the existing `qrcode-terminal` dependency. When auth reports a four-digit PIN, the QR targets `/remote-auth` with a safe same-origin return path and a PIN fragment. The auth page scrubs that fragment before posting it. The widget displays a manual fallback PIN and warns that the QR grants access. RPC status announces optional browser controls independently of QR rendering.

## Checks

Run through the host launcher and a disposable allowlisted HOME/XDG environment:

```bash
t3-build npm run check --prefix pi-package-remote-webui
t3-build npm test --prefix pi-package-remote-webui
```

`tests/test-host-startup.py` checks that the terminal oracle accepts both documented bounded failures and rejects unrelated output. `tests/verify-occupied-port.mjs AGENT WEBUI_BIN HOST_EXECUTABLE CWD OUTPUT_JSON` checks the actual launcher with an occupied loopback port, the unchanged default 12-second deadline (500 ms scheduler tolerance, measured before cleanup), no readiness/detach/mutation, and owned HTTP process absence within three seconds. Run it for Pi and OMP inside the namespace with the copied dependency graph. The PTY probe measures input dispatch separately at the first health request; its 18-second startup/notification bound starts there.

The default suite checks argument compatibility, QR privacy and payloads, startup executable selection, lifecycle ownership, bounded failures, and both unknown/mismatched backend refusals before mutation. `tests/verify-host.py` and `tests/verify-browser.mjs` are opt-in real-host probes. They require Python, installed OMP 19.2.1 or a private Pi 1.6.0 graph, Web UI 0.11.6, Playwright and headless Chromium. Prepare copied dependencies and an allowlisted `env.json` under the supplied runtime directory; its `bin` must contain private host launchers. No global install or live configuration is needed. `OMP_SKIP_SETUP=1` skips first-run onboarding in the private host only.

The host probe runs inside `unshare -Urn` with loopback up. It verifies native command dispatch, refusal, actual detached backend startup, real wildcard open/close, auth, browser prompt/status/refresh, exact synthetic provider input/output, persisted sessions and explicit server shutdown. A loopback-only namespace supplies no LAN URLs: the real open error and refresh guidance are retained, not presented as successful QR checks. Never weaken address discovery or expose a physical LAN listener to make a fixture pass. A synthetic interface may be used only when explicitly permitted and already available without module loading.

`tests/backend-startup.test.mjs` covers preparation-before-spawn, environment delivery, commit-before-detach, cancellation, explicit cleanup failures and refused commit outcomes. The real-host interaction probe uses production supervision in a private PID/mount/network namespace with an init/reaper. Supply `--agent-dir` inside the private runtime when the output path would exceed the Unix socket limit. Independently pause the exact HTTP child before readiness with both populated and empty startup, record child/supervisor state before teardown, and verify retained and adopted resources survive cancellation. Direct RPC fixtures remain useful controls but do not establish supervised ownership cleanup.

Retain commands, cwd, exact allowlisted environments, exits, raw PTY, health/control bodies, browser captures, synthetic provider requests and session files. Render cumulative native frames with pinned xterm.js 6.0.0 and headless Chromium, inspect the actual images, and compare every final archive member against source bytes. Keep failed attempts separate. Source/archive execution, independent review, registry availability, other platforms and full native compilation are separate gates.
