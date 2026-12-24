---
name: hyprland-quickshell-app
description: Build a Quickshell app, panel, overlay or widget for Hyprland using a chosen backend tool and matching your current desktop design, with plan approval, optional council review, worker/reviewer slices, live GUI review, performance tuning and docs. Not for web apps, standalone theme edits, or non-Quickshell toolkits.
license: MIT
compatibility: Portable Agent Skills skill. Multi-agent steps (independent slice review, optional council, live GUI repair) require harness delegation; live GUI checks require an authorized Hyprland/Wayland session.
---

# Hyprland Quickshell app

Orchestrate a Hyprland Quickshell/QML project end to end: plan, design matching the user's desktop, sliced implementation, independent review, live exploratory testing, performance tuning and user/developer docs. Load each companion skill when its stage starts; do not improvise its rules from memory. If the host does not list a companion, read `../../node_modules/@firstpick/pi-skill-<name>/skills/<name>/SKILL.md` from this skill's real directory. If it is not there either, tell the user during intake which companion is missing and ask how to continue.

## Model roles and scale

Defaults below are overridable by the user. If a default model or provider is unreachable, report it or ask; never substitute quietly. Do not report council as missing or reduced when the user declined it.

**No delegation on this host:** say so during intake and ask whether to stop or continue with one agent. Record the answer in the plan. If the user continues:

- the parent implements the slices itself;
- the parent tunes performance only if it is the approved tuning model, or the user explicitly approves the parent's model for it. Otherwise run read-only diagnosis and record the requested tuning as `BLOCKED`;
- slice review and the independent performance review are recorded as `BLOCKED`. So is a council the user asked for; a declined council is skipped, not blocked. A parent self-check may be reported, but never as an independent review;
- `review-extended` runs in catalog discovery only, unless the user explicitly approves parent-only GUI testing. Label those runs as parent-only.

| Role | Default | May not be |
| --- | --- | --- |
| Implementation worker | Claude Opus or GPT Astra | The slice's own reviewer |
| Slice reviewer | GPT Sol or Gemini Neon | Same agent as worker (prefer another provider) |
| Council (optional, 3 delegates) | 3 distinct providers, read-only | Run without user yes; duplicate providers unlabeled |
| Live GUI reviewer | Separate read-only agent per round | The fixer agent or silent parent execution |
| Performance tuning | Gemini Neon, or Claude Opus if the user picks it | Its own reviewer; a separate agent checks the diff |

**Scale:** For a small single-popup or single-file widget with no persistent state, offer a light path (one implementation slice and one independent slice review, keeping `review-extended`, `performance-boost` and `project-readme` unless the user drops them). Keep every step the user explicitly named in their request unless they agree to drop it.

## Workflow

Open [companion handoffs](references/companion-handoffs.md) for companion inputs/outputs, plan fields and version traps. If a plan file already exists in the project, read its recorded approvals, council choice and status ledger and resume at the next incomplete stage instead of restarting intake. If the approved scope changed since the user approved it, get approval for the change before writing code. Ledger, review and approval entries are run records, not scope changes.

1. **Intake (read-only first).** Inspect without mutating anything: `hyprctl version`, `quickshell --version`, running instances (`quickshell list -a -j`), Hyprland config format (`~/.config/hypr/hyprland.lua` vs `hyprland.conf`), existing desktop styling sources (`~/.config/waybar/`, `~/.config/quickshell/`, user widgets), installed backend candidates for `Y` (`command -v`, `--version`, `--help`), and whether this host can reach three distinct providers for a council. Then ask the user in **one round** (using the host's question tool if available) only what inspection could not answer, listing discovered candidates as choices:
   - what `X` does and its one main task;
   - backend tool or data source `Y` if not named (may be `hyprctl`, a Quickshell service, or an installed CLI/daemon);
   - **design examples**: existing Waybar config/CSS, Quickshell components, music/keybind/calendar widgets, screenshots, or `"none"` (use the theme source found during inspection, and the `desktop-visual-design` fallback profile only if there is none). Never proceed as if design examples were given;
   - **council (optional)**: ask whether to run a council (`no council`, `plan only`, or `plan and integrated code`), noting the cost (three extra agents from three providers per round). Skip this question if the request already says yes or no to a council (a plain yes means `plan and integrated code`). If the host cannot reach three providers, say so here and offer a reduced panel or no council, so the choice is settled before work starts;
   - project directory and whether the default models (including Neon or Opus for performance tuning) and full/light path are fine.
2. **Plan and resume file.** Before writing code, create a plan file in the project (for example `docs/plan.md`) recording: main workflows with visible success and failure results, ownership (`Y` does the work, Quickshell is the interface, one source of truth for state), config files that would be touched, install/start/stop/undo commands, out of scope, the **recorded council choice** (no council runs without a yes; never infer it from silence and never ask again mid-run), the approvals from stage 4, and a status ledger. [Companion handoffs](references/companion-handoffs.md#plan-and-resume-file) lists the required fields. Update the ledger when each stage completes, so a fresh session can resume from the plan file alone.
3. **Design brief.** Load `desktop-visual-design` (including `references/quickshell-plugin-styling.md`) to produce a token-to-owner table, states and geometry from the user's examples, otherwise from the theme source found during intake, and from its fallback profile only if there is neither. Load `frontend-design` (and `references/expected-behavior.md`) for control behavior, states, errors, keyboard navigation and copy; skip its guidance on giving a web or landing page its own visual direction.
4. **Plan gate (conditional council).** If the recorded council choice is `plan only` or `plan and integrated code`, run the host's installed `council` skill, or the procedure in [council](references/council.md) if none is installed, read-only on the plan and design brief, then update the plan for accepted findings. The panel rules in [council](references/council.md#panel-setup) apply to an installed `council` skill too: check that every approved member is reachable first, and record the council as `BLOCKED` if one is not. If the choice is `no council`, skip it. Either way, get the user's approval on the final plan before writing code. In the same message, ask for a separate answer on each item below that the user has not already decided explicitly, and record it as approved, declined or unanswered:
   - create `<project>/TECHNICAL.md`;
   - create `<project>/DEVELOPMENT.md`;
   - run `performance-boost` as an **Ambitious speedup** that edits code, with the named model, or as read-only diagnosis.

   Starting this skill answers none of these. Declined or unanswered means the file is not created, or tuning stays read-only.
5. **Sliced implementation.** Assign slices (for example backend adapter for `Y`, QML UI and tokens, Hyprland/IPC/keybind integration) to a worker (Opus or Astra). Keep one writer per working tree. Each slice runs focused checks only: Qt6 `qmllint` (verify `--version` is Qt 6, since `qmllint` on `PATH` may be Qt 5 `1.0`, and pass `-I` to the Quickshell QML directory), adapter tests, and `desktop-visual-design`'s literal-color scan. Update the plan ledger after each slice.
6. **Independent slice review.** Have a separate reviewer (Sol or Neon, preferably another provider than the worker) review each slice read-only. Cap at two rounds per slice. The orchestrator verifies each finding against code and contract before dispatching a fix.
7. **Live GUI review (and conditional integrated council).** Fix known issues and run focused integration checks. Only if the recorded council choice is `plan and integrated code`, run `council` (same procedure and panel rules as in stage 4) read-only on the integrated code (with `/10` scores, at most three rounds). Next, open [live testing](references/live-testing.md) to set an authorized test boundary, including its restore gate for `Y`, then load `review-extended` to run exploratory workflows, update `docs/gui-workflows.md` and repair verified failures.
8. **Performance tuning.** Load `performance-boost` with the mode and model recorded at the plan gate. Without a recorded approval for **Ambitious speedup**, use **Diagnose and advise** and do not edit code. Measure a baseline first, targeting shell costs: idle CPU and wakeups, memory, time until the window/panel appears, input latency, long lists/thumbnails, polling timers and spawned processes. Benchmarks and rechecks on a live session follow the same [live testing](references/live-testing.md) boundary, including the restore gate. After edits, re-run affected `review-extended` workflows and get `performance-boost`'s independent review.
9. **Documentation.** Load `project-readme` to create `README.md` and each companion file approved at the plan gate. Pass on the recorded decision per file. Keep `project-readme`'s rules: ask before overwriting or editing a document that already exists, and ask before taking screenshots.
10. **Final report.** Summarize what was built, verification evidence (checks, council scores if council ran, `review-extended` outcome and catalog, performance baseline vs. final), untested or blocked items, and exact commands to install, start, stop and undo.

## Safety and version rules

- **Ask before touching the live desktop:** never edit or reload live Hyprland, Waybar or Quickshell configs, add autostart entries, replace a running shell or D-Bus service (such as `NotificationServer` or `SystemTray`), or install packages without explicit approval. Back up any live config file before editing and state the undo command.
- **No shell strings for `Y`:** call external tools with argument arrays (`Process { command: ["tool", "arg"] }`), never shell-interpolated strings.
- **Verify against installed versions:** use `quickshell-local` and `hyprland-local` when installed; otherwise check CLI `--help`, Qt6 `.qmltypes` under the installed Quickshell QML module path, and version-matched official docs. Hyprland configs can be Lua (`hyprland.lua`) or older `.conf` syntax (`hyprland.conf`), and tools like `hyprpaper` changed config and IPC syntax across releases.

## Worked example: wallpaper picker with hyprpaper

- **Intake:** Inspection finds Hyprland 0.57.x (`hyprland.lua`), Quickshell 0.3.x, `hyprpaper` installed, and existing Waybar CSS plus a Quickshell music popup. One question round confirms the goal (browse and apply wallpapers per monitor via `hyprpaper`), selects Waybar CSS + the music popup as design examples, chooses `plan only` for council (or `no council`), sets the project path, and accepts default models.
- **Plan and design:** Plan records the council choice, apply/cancel/monitor-switch/missing-dir workflows, `hyprpaper` IPC as sole wallpaper state owner (checked against the installed `hyprpaper` version and docs, not memorized `preload` syntax), zero live-config edits until approved, how to put the current wallpapers back, and undo instructions. `desktop-visual-design` maps tokens from the music popup and Waybar CSS; `frontend-design` defines keyboard grid navigation, Escape close, loading/empty/error states and stale thumbnail guards.
- **Build, review, tune, document:** The user approves the plan, after the council if one was chosen, and answers separately on `TECHNICAL.md`, `DEVELOPMENT.md` and the tuning mode. Slices: (1) `hyprpaper` IPC adapter using `Process` argument arrays and adapter tests; (2) QML picker window (`contentItem`, `surfaceFormat.opaque: true`, `LazyLoader` for off-screen popup, async thumbnail scaling); (3) Quickshell `IpcHandler` toggle and optional Hyprland keybind snippet. Each slice gets Qt6 `qmllint` and Sol/Neon review, then consented live `review-extended` (applying a wallpaper stays `BLOCKED` until the restore gate is met), `performance-boost` (thumbnail cache/memory and popup show latency), and `project-readme` (`README.md` and the approved companions).
