# Development guide: Raspberry Pi Wiki Local

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Pi 1.2 start events

Prompt-based routing skips `before_agent_start` events with `messageType: "custom"` before inspecting prompt text or checking the local corpus. User events and legacy events without `messageType` retain normal routing. The repository's `tests/pi-wiki-start-compat.test.mjs` covers this boundary for all five local-wiki extensions.

## Development checks

```bash
npm test
npm pack --dry-run
tsc --noEmit --skipLibCheck --allowJs --allowImportingTsExtensions --module nodenext --target es2022 --moduleResolution nodenext index.ts
```

A lightweight registration/smoke check can be run with Bun by loading `index.ts` into a fake Pi extension API and calling the registered tools.

The repository's `validate_wiki` helper can also validate a package checkout. Run executable checks through the host's resource limiter when available, before an allowlisted disposable environment. Keep HOME, XDG directories, agent state, corpus, cache and scratch private. Never verify setup against a user's checkout or upstream remote. Use a private local Git remote or an argument-checking Git double, including clone/update failures and the existing 120,000 ms timeout. Inference fixtures must use loopback in a private network namespace with implicit providers and update checks disabled.

The old package-local lockfile described version 0.1.4 and utility 0.2.3. It was removed rather than inventing a registry archive/integrity for unpublished utility 0.3.3. Source/archive verification uses a private copy of the local utility. Publish utility 0.3.3 first, then verify registry installation before publishing this package.

## Host entries and routing

`index.ts` remains the Pi entry and default export. `omp.ts` is the OMP entry. Package metadata declares both entries and skills independently. `registerRaspberryPiTools` owns the unchanged six public tool schemas and three commands; `raspberryPiStart` shares corpus checks and guidance. Utility subpath imports avoid pulling Pi UI modules into native OMP.

Pi keeps its string `systemPrompt` result and skips custom-message starts before reading their prompt. OMP 19.2.1 supplies a `string[]` with `reason: "prompt" | "revive"`, not Pi's `systemPromptOptions`. The native hook copies every original block unchanged and appends guidance as a separate block. It skips revival and custom events. The `input` hook refuses missing-corpus human requests before a turn starts, leaving slash commands, shell escapes and Python input to native dispatch. Extension input bypasses that early refusal; a later start-hook refusal keeps a widget visible or writes stderr guidance without a UI.

Native skill admission uses `getActiveSkills` and excludes `hide` entries. Shared profile selection applies only in TUI mode when the extension command `firstpick-skills` is present. Read defaults before evaluating pinned branches so an unreadable active profile fails closed. Branch selection overrides model/global defaults; hardware topic detection remains independent. `lib/prompt-routing.mjs` continues to reject the package's own missing-corpus diagnostic, even with an admitted skill. Generic Pi-agent questions do not match the hardware-topic expression.

`tests/native.test.mjs` exercises the real engine/profile reader in a private corpus and doubles only host admission/context. It checks unchanged prompt-array bytes, selector precedence, hidden/excluded admission, corrupt pinned profiles, command dispatch during refusal and Pi string/custom behavior. Actual host verification must additionally record provider requests and returned tool payloads; import and registration checks alone are insufficient.

## Independent corpus verification

Use a small independently written AsciiDoc corpus with exact titles, headings and passages. Exercise search, read, sections, extract, related and smoke through the actual provider tool loop in Pi and OMP, from both source and an extracted npm archive. Assert compact output without snippets, optional evidence snippets, exact-section text, local citations, resolved local links, bounds and omitted counts, nonexistent pages and a same-session corpus edit. The built-in smoke fixtures expect SSH, camera, config.txt, Pico SDK and NVMe paths matching the official corpus; preserve those expectations.

Verify native skill discovery and complete skill/reference delivery, actual routed/unrelated/custom provider requests, missing-corpus print/JSON guidance, command dispatch and setup warning/timeout states. Native prompt-array assertions must preserve whitespace, commas and static block boundaries. Capture real OMP PTY output, render it with pinned xterm.js 6.0.0 in a headless browser, inspect the images, and retain raw bytes, commands, private environments, exit statuses, failed attempts and source/archive/artifact hashes. This proves delivery and deterministic tool behavior, not model compliance or the current upstream corpus.

The archive must include both entries, all three guides, `lib`, `tests`, complete `skills` and `references`. Source and archive checks must run with the same verified local utility minimum. Neither native type declarations without their full dependency graph nor local linking establishes fresh registry installation.

## Additional implementation details

Corpus-specific tuning lives in `index.ts`. Keep query expansion, stop-word/downweight rules, parser behavior, and smoke-test expectations synchronized when the documentation corpus changes.

`CONFIG.promptDetection` targets Raspberry Pi computers, OS, Imager, raspi-config, config/cmdline files, camera/rpicam/libcamera/Picamera2, bootloader/EEPROM/NVMe, Compute Module and Pico/RP2040/RP2350 terms. `CONFIG.queryExpansions` maps SSH, headless, camera, config.txt, GPIO, NVMe, bootloader, Wi-Fi and Pico queries to documentation vocabulary. `CONFIG.searchStopwords` removes common generic and Raspberry Pi brand tokens. `CONFIG.termWeights` downweights broad terms while preserving precise terms such as SSH, rpicam, dtoverlay, NVMe, RP2040 and RP2350. This tuning came from the corpus profile and representative searches.
