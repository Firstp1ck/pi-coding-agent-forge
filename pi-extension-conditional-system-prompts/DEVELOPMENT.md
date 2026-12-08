# Development guide: Conditional system prompts for Pi and OMP

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Extension contract

Both hosts discover `conditional-system-prompts.ts` through `pi.extensions` in the package manifest. OMP 19.2.1 aliases the Pi package import to its compatibility exports, including its own `getAgentDir()`. No OMP-only runtime dependency or alternate entry point is needed.

The `before_agent_start` handler supports these versioned contracts:

| Host | Incoming prompt | Active delegation | Governance discovery |
| --- | --- | --- | --- |
| Pi 1.6.0 | `systemPrompt: string`, with `systemPromptOptions.selectedTools` | `subagent` | XML `<available_skills>` entries with `<name>` and `<location>` |
| OMP 19.2.1 | `systemPrompt: string[]`, without `systemPromptOptions` | `task` | `getCommands()` entries with `source: "skill"`, `name: "skill:subagent-governance"` and `path` |

When selected tools are absent, the handler queries `getActiveTools()` during the turn. An explicitly empty Pi selection remains authoritative. Prompt shape selects the host contract; this is intentionally scoped to the checked versions. OMP retains every original prompt block byte-for-byte and appends one conditional block. This preserves the host's static-head and volatile-context cache boundary. Pi retains string concatenation.

OMP's system prompt advertises `skill://` locations rather than local paths. The extension resolves its enabled skill through the host's command catalog instead of guessing a filesystem path or rediscovering disabled skills. Skill commands must be enabled. Missing command metadata fails closed.

## Conditional additions

Windows loads `APPEND_WINDOWS.md` from the host's configured agent directory and caches its trimmed contents for the lifetime of the extension instance. Windows guidance precedes delegation guidance. Other platforms never read the Windows file. File-read failures propagate to the host's extension error reporting.

Local-model guidance reads `context.model.provider` from the `before_agent_start` context, which both hosts supply. When the provider is in `localModelProviders()` (defaults in `DEFAULT_LOCAL_MODEL_PROVIDERS`, replaced by `PI_LOCAL_MODEL_PROVIDERS`, read per turn), the handler loads `APPEND_LOCAL_MODEL.md` through the same `loadPrompt` cache. `loadOptionalPrompt` turns any read failure into an empty string, which the shared `append` path filters out. Because `loadPrompt` caches only after a successful read, a missing file is retried on later turns while an empty file is cached as empty. The addition sits after Windows and before governance and uses the same Pi string and OMP block paths.

Pi governance validation decodes XML location text and checks that both the advertised skill file and its sibling `references/PI-EXECUTION-ADAPTER.md` are readable and non-empty. Its existing bridge still requires the Pi adapter and `pi-subagents` mechanics.

OMP governance validation checks the skill file returned by the loaded command catalog. Its bridge requires `read` of `skill://subagent-governance` and keeps native `task` documentation authoritative for runtime mechanics. It does not load Pi-specific mechanics. References required by the portable skill must also be readable when the model follows it.

In TUI mode, an extension-source `firstpick-skills` command marks the coinstalled selector. The handler reads shared defaults and the latest `webui-skills-config` branch entry through the canonical pi-utils resource-management functions, including legacy exclusions and version-2 inheritance. It checks policy directly rather than relying on another hook's prompt edits, so extension order does not determine governance availability. OMP governance checks can return a promise; Pi retains its synchronous validation path. Profile-read failures produce stop guidance. Other modes and installations without that selector retain native availability checks.

Missing, unreadable or empty governance files append a configuration-error instruction requiring delegation to stop. This is model-visible policy, not runtime tool-call enforcement. Availability checks do not validate policy semantics or pre-read every referenced document.

Existing system-prompt text is retained. Sessions without a delegation tool receive no governance addition.

## Verification

With the Pi peer dependency available, run from this package directory:

```bash
npm test
npm run check
npm run smoke
npm pack --dry-run --json
```

On Firstpick Linux hosts, run these commands through `~/.local/bin/t3-build`. The unit suite exercises Pi and OMP routing, preservation of earlier prompt text, missing options, absent delegation tools, loaded-skill lookup, missing and empty guidance, Windows ordering, caching and missing-file behavior. Local-model cases cover every default provider in Pi and OMP, hosted and absent models, the environment override including an empty value, and missing, late-created and empty guidance files. Windows routing is simulated in unit tests; a Windows host run remains separate verification.

For a real OMP 19.2.1 turn, Python 3 and the installed `omp` binary are required:

```bash
~/.local/bin/t3-build npm run test:omp -- --output /path/to/evidence
```

The Linux PTY runner creates fresh HOME, XDG directories and workspaces under `TMPDIR`. It allowlists its environment, links this checkout with `omp plugin link`, and configures a scripted OpenAI-compatible SSE provider bound to `127.0.0.1`. It uses a dummy fixture key and no live model credentials. It disables context files, rules, session persistence and auxiliary provider routing.

Three actual provider requests verify that `task` plus valid governance receives the OMP bridge, a session without `task` receives no delegation addition, and missing governance produces the configuration-error policy. The provider echoes the actual received appendix so the terminal output can be inspected. Assertions also inspect the provider's tool definitions, not just registration. JSON request bodies, exact commands, isolated paths, raw PTY bytes, source hashes and exit codes are retained in the output directory. The process timeout is 50 seconds per scenario; OMP also receives a 30-second turn limit. `--baseline` preserves separate failure artifacts when running against older source.

This proves hook execution and prompt delivery. It does not prove that a live model obeys the governance or that delegated jobs run successfully. Do not use live host configuration or credentials for this check.

For screenshots, replay the preserved PTY bytes through xterm.js 6.0.0 and capture with headless Chromium. Screenshots must show actual OMP output and match the retained request bodies. Do not replace terminal output with a summary card.

## Dependencies and packaging

The shared scope resolver comes from `@firstpick/pi-utils`, with minimum range `^0.3.3`. Publish that utility version before publishing this dependent package; neither publication is authorized by local readiness work. The Pi peer dependency remains unchanged, and OMP supplies compatibility imports at load time. The npm archive includes the extension, license and all three documentation layers; tests stay in the repository.
