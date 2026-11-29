# Development guide: Remote access for Pi Web UI

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host boundary

`index.ts` exports the Pi default and a shared registration factory. `omp.ts` selects OMP explicitly through the native manifest. Both register `/remote`; actual native dispatch must be verified before adding an alias. OMP uses a native canvas rather than Pi custom render components. Native array widgets cap content at ten lines and would truncate QR codes. RPC controls retain payload type `firstpick.pi-package-remote-webui.controls`, version 1, the existing status key, and unchanged commands.

`lib/webui-process.mjs` selects PATH Node for compiled OMP and passes `--agent omp --pi <current-executable>`. Pi retains `process.execPath` and the launcher's default backend. Output is capped at 20,000 characters. The child remains owned until matching health is ready, with a 12-second deadline; failures terminate its process tree through the shared utility, while success releases pipes and detaches it. Terminal shutdown and `/remote close` deliberately leave a successful server alive.

The production controller checks `/api/health` for `ok`, `webuiVersion` and exact `agent` before open, status, refresh, close or auth changes. Unknown and mismatched identities throw rather than looking offline or triggering a replacement. No cross-host fallback is permitted. The optional Web UI peer starts at 0.11.5 because that is the accepted local version providing both explicit OMP launch and health identity. Utility 0.3.3 is the current local dependency; publication must wait for it. The lock records its unpublished local version without a fabricated registry URL or integrity value.

## Existing network and auth contract

The controller uses `/api/network`, POST `/api/network/open`, POST `/api/network/close`, and POST `/api/remote-auth/settings` with `{ "enabled": true|false }`. Web UI owns binding, address discovery and authentication. Keep those payloads and trust boundaries unchanged. Opening confirms LAN exposure, then offers PIN activation; `--yes` accepts both. Both mutation methods (`setRemoteAuth` and `openNetwork`) recheck matching, ready health immediately before their POST, including after awaited PIN approval or decline. The endpoint identifies a backend type, not an atomic server-instance token. Explicit auth changes have their own confirmation.

QR generation uses the existing `qrcode-terminal` dependency. When auth reports a four-digit PIN, the QR targets `/remote-auth` with a safe same-origin return path and a PIN fragment. The auth page scrubs that fragment before posting it. The widget displays a manual fallback PIN and warns that the QR grants access. RPC status announces optional browser controls independently of QR rendering.

## Checks

Run through the host launcher and a disposable allowlisted HOME/XDG environment:

```bash
t3-build npm run check --prefix pi-package-remote-webui
t3-build npm test --prefix pi-package-remote-webui
```

`tests/test-host-startup.py` checks that the terminal oracle accepts both documented bounded failures and rejects unrelated output. `tests/verify-occupied-port.mjs AGENT WEBUI_BIN HOST_EXECUTABLE CWD OUTPUT_JSON` checks the actual launcher with an occupied loopback port, the unchanged default 12-second deadline (500 ms scheduler tolerance), no readiness/detach/mutation, and owned HTTP process absence within three seconds. Run it for Pi and OMP inside the namespace with the copied dependency graph. The PTY probe measures input dispatch separately at the first health request; its 18-second startup/notification bound starts there.

The default suite checks argument compatibility, QR privacy and payloads, startup executable selection, lifecycle ownership, bounded failures, and both unknown/mismatched backend refusals before mutation. `tests/verify-host.py` and `tests/verify-browser.mjs` are opt-in real-host probes. They require Python, installed OMP 19.2.1 or a private Pi 1.6.0 graph, accepted Web UI 0.11.5, Playwright and headless Chromium. Prepare copied dependencies and an allowlisted `env.json` under the supplied runtime directory; its `bin` must contain private host launchers. No global install or live configuration is needed. `OMP_SKIP_SETUP=1` skips first-run onboarding in the private host only.

The host probe runs inside `unshare -Urn` with loopback up. It verifies native command dispatch, refusal, actual detached backend startup, real wildcard open/close, auth, browser prompt/status/refresh, exact synthetic provider input/output, persisted sessions and explicit server shutdown. A loopback-only namespace supplies no LAN URLs: the real open error and refresh guidance are retained, not presented as successful QR checks. Never weaken address discovery or expose a physical LAN listener to make a fixture pass. A synthetic interface may be used only when explicitly permitted and already available without module loading.

The ordinary interaction probe explicitly uses direct RPC mode (`PI_WEBUI_RPC_SUPERVISOR=0`). It does not verify supervised startup cleanup. A3 remains blocked: WebUI provides no supported per-start supervisor/tab ownership and cancellation receipt. The HTTP child can be terminated while a newly created detached supervisor and RPC tab survive. Do not broaden shutdown authority or infer ownership from process snapshots to hide that failure.

Retain commands, cwd, exact allowlisted environments, exits, raw PTY, health/control bodies, browser captures, synthetic provider requests and session files. Render cumulative native frames with pinned xterm.js 6.0.0 and headless Chromium, inspect the actual images, and compare every final archive member against source bytes. Keep failed attempts separate. Source/archive execution, independent review, registry availability, other platforms and full native compilation are separate gates.
