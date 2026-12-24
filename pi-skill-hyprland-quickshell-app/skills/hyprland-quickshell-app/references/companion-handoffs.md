# Companion handoffs, plan contract and version checks

Open this file when writing the plan file, handing off to a companion skill, or checking Hyprland/Quickshell/backend syntax.

## Plan and resume file

Store the plan in the project (for example `docs/plan.md`) before writing code. Keep these sections current so an interrupted run can resume at the right stage. Split the file into two parts. **Approved scope** holds the first six sections below, through the council choice, and changes only with the user's approval. **Run records** holds the rest and changes as work proceeds:

- **Goal and workflows:** each main user workflow with start state, actions, visible success result and visible failure result.
- **Ownership boundary:** what backend tool `Y` owns, what Quickshell owns, and the single source of truth for state.
- **Config and lifecycle:** files that would be touched (none under `~/.config` without approval), install, start, stop and undo commands.
- **Out of scope:** features and system edits explicitly excluded.
- **Design:** the chosen design sources (paths or `none`) and the finished design brief, or the path of the file that holds it.
- **Council choice:** `no council`, `plan only`, or `plan and integrated code` (recorded from intake; never inferred from silence, never re-asked mid-run, read directly on resume), plus the approved panel.
- **Approvals:** the approval date and a short revision label for the approved scope (such as `scope r1`, also written at the top of that part), and one decision each (approved, declined, unanswered) for `TECHNICAL.md`, `DEVELOPMENT.md`, performance mode and model, live-testing environment, and one-agent fallback if the host cannot delegate.
- **Council records:** for each completed round, the delegates, scores for code reviews, accepted and rejected findings, or `BLOCKED` with the reason.
- **Status ledger:** completed stages and the current stage (1 to 10), slices (name, worker, reviewer, review round, focused checks, status), and open findings.

## Companion skill handoffs

Load each companion skill at its stage instead of duplicating its instructions here.

### desktop-visual-design (stage 3)

- **Hand it:** the user's chosen design examples (Waybar config/CSS, Quickshell components, screenshots) or `"none"`, any theme source found during intake, plus the target Hyprland/Quickshell versions. Use the fallback profile only when neither examples nor an existing theme source is available. Read its `references/quickshell-plugin-styling.md`.
- **Require back:** a token-to-owner table (no palette literals outside the theme owner), state precedence, geometry/spacing rules, `contentItem` and `surfaceFormat.opaque` plan for opaque windows, and explicit notice if the fallback profile (`references/design-tokens.md`) was used.

### frontend-design (stage 3)

- **Hand it:** the workflows from the plan and the controls needed in QML.
- **Scope boundary for QML:** apply its control behavior, states, truthful feedback, error recovery, stale-response protection, keyboard/focus/Escape rules, and UI copy (`references/expected-behavior.md`). **Skip** its guidance on giving a web or landing page its own visual direction; visual tokens and chrome come from `desktop-visual-design`.
- **Require back:** one acceptance check per main workflow (normal path plus reachable failure) and interaction rules for every control type used.

### review-extended (stage 7 and stage 8 recheck)

- **Hand it:** the plan's workflows, the live-testing boundary from [live testing](live-testing.md), start/stop/IPC commands, and `Y`'s effect/restore boundary.
- **Require back:** updated `docs/gui-workflows.md`, per-workflow PASS/FAIL/BLOCKED/NOT RUN evidence, inspected screenshots (where live testing ran), verified repairs, and cleanup confirmation.

### performance-boost (stage 8)

- **Mode:** pass the mode recorded at the plan gate. `performance-boost` reserves **Ambitious speedup** for a user who names that skill or asks for a major speedup, so this skill naming it is not enough: the user must have asked for it or approved it at the plan gate. Otherwise use **Diagnose and advise**, which does not edit code.
- **Model:** `performance-boost` uses Gemini Neon unless the user selects another model. For Claude Opus, pass on the user's recorded choice. An independent reviewer checks the diff and outputs.
- **Effect boundary:** hand over the same live-testing boundary and restore gate that `review-extended` received. A benchmark that writes through `Y` needs both.
- **Shell-specific baseline and targets:** measure before editing and cover what matters for a long-lived Hyprland/Quickshell component:
  - idle CPU usage and timer/event wakeups when closed or quiescent;
  - resident memory (RSS), image/pixmap cache growth, and unloading off-screen windows (`LazyLoader`);
  - time from trigger/IPC call until the window or panel is visible;
  - keyboard and pointer input latency (filtering, scrolling, focus move);
  - long lists and thumbnails (`ListView`/`GridView` recycling, async image loading, bounded `sourceSize`);
  - polling `Timer` intervals and spawned `Process` frequency (prefer event streams, IPC signals, or `FileView` watches over polling).
- **Require back:** reproducible baseline vs. final measurements, speedup ratio, unchanged behavior proof, re-run results for affected `review-extended` workflows, and independent review verdict.

### project-readme (stage 9)

- **Hand it:** the verified project code, CLI/IPC help, plan lifecycle commands (install, start, stop, undo), and the recorded decision for `TECHNICAL.md` and for `DEVELOPMENT.md`, each with its exact path. Starting `hyprland-quickshell-app` is not an approval. A declined or unanswered file is not created or linked.
- **Guards to keep:** if any of these files already exists, `project-readme` must ask before overwriting or editing it. Follow `project-readme`'s screenshot approval rule (ask once whether to capture with demo data, use supplied images, or omit).
- **Require back:** the created/updated docs, the results of the validation that the loaded `project-readme` version describes (some versions ship a checker script, others list manual checks) and of the project's own documentation checks, verified command/source checks, and any open screenshot items.

### Optional local docs skills

If `quickshell-local` or `hyprland-local` is installed, query it before looking up external docs. Otherwise verify against the installed binaries (`--help`, `--version`), Qt6 `.qmltypes`, and official documentation matching the installed versions.

## Hyprland and Quickshell version checks

Verify these against the user's machine instead of relying on memory:

- **Hyprland config syntax:** newer Hyprland (such as 0.57.x) uses Lua (`~/.config/hypr/hyprland.lua`); older installs use `~/.config/hypr/hyprland.conf`. Inspect `~/.config/hypr/` (and `Hyprland.usingLua` in `Quickshell.Hyprland` when available) before proposing config snippets.
- **Backend tool `Y` syntax:** companion tools change flags and IPC formats across releases. For example, `hyprpaper` 0.8.x uses `wallpaper { ... }` config blocks and `hyprctl hyprpaper wallpaper '[mon], [path], [fit_mode]'` plus `listactive`, whereas older releases used `preload` and `wallpaper =` directives. Always check `<Y> --version`, `<Y> --help`, and version-matched docs.
- **Quickshell IPC and processes:** `IpcHandler` functions take at most 10 arguments. Every argument and the return value need an explicit type or the function is not registered for `quickshell ipc call`. Arguments can be `string`, `int`, `bool`, `real` or `color`; the return type can be one of those or `void`. `Process.command` takes a string array and does not run through a shell.
- **Qt6 `qmllint`:** confirm `qmllint --version` is Qt 6 (`6.x`), not Qt 5 (`1.0`). Pass `-I` with the installed Qt 6 QML directory containing `Quickshell/` (for example `/usr/lib/qt6/qml`).
