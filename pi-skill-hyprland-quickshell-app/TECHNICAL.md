# Technical reference: Hyprland Quickshell App

Advanced user information for the `hyprland-quickshell-app` skill.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Stages

| Stage | What happens | What you decide |
| --- | --- | --- |
| 1. Intake | Reads versions, running instances, existing styling and installed tools, then asks one round of questions | App, tool, design examples, council, project folder, models, full or light path |
| 2. Plan | Writes a plan file in the project, for example `docs/plan.md` | |
| 3. Design brief | Collects colors, spacing, states and keyboard behavior from your examples | |
| 4. Plan approval | Runs a council on the plan if you chose one | Approve the plan before any code is written. Decide separately on `TECHNICAL.md`, `DEVELOPMENT.md` and performance tuning |
| 5. Implementation | A worker agent builds the app in slices | |
| 6. Slice review | A different agent reviews each slice, at most two rounds | |
| 7. Live review | Runs a council on the code if you chose one, then tests the running app | Where the app may run |
| 8. Performance | Measures a baseline. If you approved tuning, improves it, measures again and repeats affected tests | |
| 9. Documentation | Creates `README.md` and the other two files if you approved them | Changing a document that already exists, screenshots |
| 10. Report | Lists evidence, untested items and lifecycle commands | |

The light path is for a single popup or file without saved state. It uses one slice and one slice review. Live review, performance and documentation stay unless you drop them. The agent also keeps every step you named in your request.

## Council options

| Answer | Effect |
| --- | --- |
| No council | You approve the plan. Slice reviews, live review and tuning still run. |
| Plan only | Three agents review the plan before you approve it. |
| Plan and integrated code | They also review the finished code before live testing, with a score out of 10 and at most three rounds. |

The agent asks once, before work starts, and records the answer in the plan file. It never starts a council without a yes. A plain yes in your request means plan and integrated code. Each round starts three extra agents from three providers. If your agent cannot reach three providers, it says so in the question and offers a smaller panel. If a chosen reviewer becomes unavailable later, that council is reported as blocked.

If you already have a skill named `council`, the agent uses that one. Otherwise it follows the procedure included in this package.

## Models

| Role | Default |
| --- | --- |
| Writing code | Claude Opus or GPT Astra |
| Reviewing a slice | GPT Sol or Gemini Neon |
| Performance tuning | Gemini Neon, or Claude Opus if you choose it |

Name other models in your request or during intake. If a default is not reachable, the agent reports it or asks. If your agent cannot start other agents at all, it tells you during intake and asks whether to continue. It then writes the code itself and reports the independent reviews as blocked. It tunes performance only if you approve its model for that. It tests the running app itself only if you explicitly approve that.

## Bundled skills

The package includes `desktop-visual-design`, `frontend-design`, `review-extended`, `performance-boost` and `project-readme`. Each one also works on its own.

If you installed one of them separately, Pi finds two skills with the same name, keeps the first one it finds and shows a warning. To choose which copy loads, disable the other one with `pi config`.

The `quickshell-local` and `hyprland-local` skills are optional. When they are installed, the agent uses them to check details against local documentation. Otherwise it checks the installed programs and the official documentation for your versions.

## Use with other agents

OMP can use the skill from a local checkout, see [Link into OMP](DEVELOPMENT.md#link-into-omp). OMP 19.2.1 lists only `hyprland-quickshell-app` from this link, not the bundled skills. The agent is told to read those from the checkout.

Codex, Claude Code, Antigravity and similar agents can use the [portable skills bundle](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/agent-skills/README.md) once a bundle release includes this skill. Enable the five skills listed under [Bundled skills](#bundled-skills) together with it. If one is missing, the agent tells you during intake.

## Where the app is tested

1. **A test machine, a VM or a session you provide.** The app does not open on your desktop.
2. **A separate Quickshell instance on your running desktop, only with your consent.** It opens windows, can take keyboard focus and shares desktop services such as notifications and the system tray with your shell.
3. **Neither.** The live tests are reported as blocked, and the app is not reported as tested live.

Some apps change real settings, such as your wallpaper. A test session can share those settings with your desktop. Before changing them, the agent records how to put them back. If something is missing, it asks you. It continues only when you supply the missing part or explicitly accept that the setting may not be restored exactly. Otherwise it reports those steps as blocked.

A virtual output added to your running Hyprland session changes that session too, so it also needs your consent. The skill does not include a method for running a hidden second Hyprland session.

## Files and safety

- The app, its plan file and its documentation stay in the project folder. The live review adds `docs/gui-workflows.md`.
- The agent asks before it edits or reloads live Hyprland, Waybar or Quickshell configuration, adds autostart entries, replaces a running shell or desktop service, or installs packages. It backs up a live configuration file before editing it and gives you the undo command.
- These are instructions to the agent, not a technical barrier. Keep your agent's own permission prompts enabled if you want enforcement.

## Resume an interrupted run

Open the same project and ask the agent to continue with `hyprland-quickshell-app`. It reads the plan file and continues with the next incomplete stage. It does not ask about the council again. If the approved part of the plan changed, the agent asks you to approve the change.

## Limitations

- The skill needs Hyprland and Quickshell. It does not cover other compositors, GTK apps or web apps.
- Configuration and command syntax change between versions of Hyprland, Quickshell and tools such as hyprpaper. The agent has to check your installed versions.
- Lint and offscreen checks do not show that a panel appears in the right place or takes focus correctly. Only a live test does.

## Troubleshooting

- **The bundled skills are missing.** Reinstall the package and start a new session. In a local checkout, install its dependencies first.
- **The agent starts without asking about design examples.** Tell it to load `hyprland-quickshell-app`, or start it with `/skill:hyprland-quickshell-app` in Pi.
- **All live tests are blocked.** Provide a test session or allow a separate instance on your desktop, then ask the agent to continue with the live review.
