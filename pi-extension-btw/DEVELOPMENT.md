# Development guide: BTW for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host entries and shared behavior

The Pi manifest loads `index.ts`, which retains Pi's stream import and original TUI row component in `pi-overlay.ts`. The OMP manifest loads `omp.ts`, using OMP's stream and native reactive UI. `core.ts` owns command registration, transcript conversion, WebUI publishing, provider requests, and explicit transfers. `side-thread.ts` owns history and serialization. Keep policy shared between hosts.

OMP's built-in `/btw` wins over an extension registration of that name in 19.2.1. The package registers `/firstpick-btw`, `/firstpick-btw-status`, and `/firstpick-btw-transfer` on OMP. Pi keeps its original command names.

`buildSessionContext(entries, leafId)` selects the active branch before `convertToLlm` converts it. OMP can return developer messages for custom transcript context. Preserve those as labeled transcript text alongside user, assistant, and tool-result messages. OMP's `getSystemPrompt()` returns string blocks. Pass the original blocks plus a separate side-mode block to OMP's actual stream API. Pi retains its string prompt. Never interpolate the OMP array into a string.

Both hosts resolve selected-model credentials with `getApiKeyAndHeaders`. Side and transfer-summary contexts omit tools entirely. Side answers commit only after a successful terminal response and an uncancelled signal. Errors and cancellation leave completed history unchanged. Follow-ups share a queue and the first successful request's branch snapshot. Status requests each have their own thread and fresh snapshot. Shutdown cancels side, status, and transfer-summary work.

OMP renders wrapped answer rows in a native canvas inside a reactive column. Scroll positions refer to rendered rows, including long wrapped paragraphs. Pi retains its existing centered component and keys.

## Transfers and WebUI contract

Transfers use `sendMessage` with custom type `btw-transfer`, `display: true`, and `deliverAs: "steer"`. Idle delivery adds context without a model turn; active delivery uses the host's steering queue. OMP persists custom messages as `custom_message` entries; Pi's entry shape differs. `sendMessage` returns before OMP's asynchronous append has necessarily completed.

Pi's existing transfer command accepts a base64url-encoded JSON object with optional `question`, `answer`, `summary`, `status`, `model`, timestamps, and `transferMode`, which is `full` or `summary`. A supplied summary avoids another summary request. OMP also accepts `full` or `summary` to transfer the persistent side thread's latest completed question and answer. Status answers do not replace that selection.

Pi WebUI payload names remain `firstpick.pi-extension-btw.output`, version 2, with `BTW_WEBUI_PAYLOAD ` as the widget prefix. The status key is `btw-webui`, and widgets are `btw:output` and `btw:footer`. The payload retains its ID, question, answer, status, optional error and model, timestamps, and open flag. New requests replace the active RPC card publisher; side requests still serialize.

OMP browser-specific command discovery, RPC UI mapping, and browser transfer controls belong to the browser companion package. Native terminal verification here does not establish browser support. Integrators must map the OMP command names and verify native OMP RPC events through the actual browser route.

## Verification

Run the existing deterministic suite from this directory:

```bash
t3-build npm test
```

Run the optional actual-host suite from the repository root, supplying the installed Pi dependency tree and an evidence directory:

```bash
t3-build python pi-extension-btw/tests/host-check.py --pi-node-modules /path/to/pi/node_modules --out /path/to/evidence
t3-build python pi-extension-btw/tests/rpc-check.py --pi-node-modules /path/to/pi/node_modules --out /path/to/rpc-evidence
```

Use `--host omp --skip-collision --archive /path/to/extracted/package` for the archive flow. The harness uses isolated HOME/XDG directories, workspaces outside the repository, explicit dependency copies, disabled implicit local providers, and a synthetic loopback provider. Retain request bodies and terminal bytes. Verify the first snapshot and follow-up history, fresh status snapshots, serialized follow-ups, absent tools, failed and cancelled requests, shutdown, both transfer modes, and active steering. Exercise the real Pi overlay and RPC payloads as well as the native OMP overlay. Render and inspect PTY captures with the repository's pinned xterm6 renderer and headless Chromium.

Test the final npm archive outside the checkout with no ancestor `node_modules`. Supply `pi-utils` and host peers explicitly, compare every packaged source byte, and exercise a side question from that archive. Check all Markdown links, fences, and whitespace.

## Packaging and release order

Version 0.1.7 requires `@firstpick/pi-utils` at least 0.3.3. That utility version is integrated locally but was unpublished during this change. Publish and verify the utility first when publication is separately authorized. Do not publish this dependent package against an unavailable minimum.

The archive must include both host entries, the shared core, both UI implementations, side-thread logic, README, technical reference, contributor guide, and license. Host peer packages are optional so installing for one host does not require the other host's peers. No new runtime dependency is introduced.

### Round-one OMP regressions

A side thread captures the branch only for its first successful turn. A failed or aborted initial request leaves no cached transcript, so a retry sees the current branch. Completed follow-ups retain the first committed history. The request snapshots its selected model before authentication and stores that model with the completed answer. Full and summary transfers retain the answering model even if the selected model changes; summary generation uses the current selected model.

Queue cancellation is reported as aborted in every presentation mode. Empty OMP transfer arguments produce a usage notice, and transfer notices use the host command name.

The actual-host regression command is `t3-build python3 -B pi-extension-btw/tests/review-regressions.py --pi-node-modules /absolute/path/to/pi-package-webui/node_modules --out /absolute/evidence/review-regressions`. It checks failed-first-request recovery in both hosts and full/summary transfer attribution after a real OMP model switch. The normal host check also rejects erroneous cancellation toasts.
