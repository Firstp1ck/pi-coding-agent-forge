# Development guide: Natural Conversation Mode for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

Architecture: the extension supervises a companion child process (`lib/native-audio-companion.mjs`, plain Node, same interpreter Pi runs on) speaking JSONL over stdio. Audio bytes never cross the pipe and the companion has zero Pi API access — every transcript enters Pi as an ordinary user message, so all safe-mode guards apply unchanged.

## Stock OMP 19.2.1 exclusion

The retained restore control restores enabled names and thinking, but promotes previously mounted tools into direct provider tools. The original readonly_fixture command then exits 127 with command not found. ExtensionAPI exposes active tool names, without the SDK’s setActiveToolPresentation controls needed to restore the partition. This restoration failure alone blocks the required exact-restoration contract. A separate task-denial renderer crash is retained as an observed host failure; its root cause was not newly traced here.

The host source is tag `v19.2.1`, revision `b55cd1bb664d8ab46ddc77f2a34eb47555dbf1ac`; the stock executable SHA-256 is `e8b937f9bf023baa147bdd300ad5421af0a6ef8b1f350c47a9a93d5fca94feca`. These are retained native observations checked against unchanged host source, not new runtime executions. The repository compatibility report and [stock-host exclusion record](../dev/omp/readiness/omp-stock-host-exclusions.json) bind the supporting records.

The user authorized documenting this stock-host limitation as an unsupported inventory entry. It is not a package acceptance or a claim that every possible redesign needs a host change. This update changes documentation only; runtime files, package versions, manifests and Pi behavior remain unchanged. No private host candidate is adopted.

## Provider and audio contracts

Local STT sends multipart audio and tolerates JSON/text transcript responses. Local TTS sends JSON containing text plus optional voice/format and expects audio bytes. Voice activity detection uses 512-sample frames, an adaptive noise floor, pre-roll, minimum-speech and hangover windows, plus pitch-periodicity/autocorrelation for barge-in confirmation. Keep these contracts synchronized with provider adapters and configuration validation.

## Companion teardown

Graceful shutdown escalates from the protocol shutdown request through stdin close, process-group termination, and finally forced termination. A dead-man stdin watcher exits the companion and its capture/playback children when Pi disappears. Startup and doctor checks sweep stale pidfiles under the private runtime directory.

## Verification

```bash
npm run check --prefix pi-package-natural-conversation
```

Runs syntax checks plus the full test suite: config validation, VAD frame-exact transitions, WAV round-trips, provider contract tests against stub servers, companion integration with fake capture/playback tools (including the stdin dead-man switch), orchestrator supervision/dispatch tests, controller silence-event tests, and setup wizard tests with scripted dialogs.

## Local development launch

```bash
pi -e ./pi-package-natural-conversation
```
