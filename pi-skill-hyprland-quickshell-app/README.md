# Hyprland Quickshell App

Tell your agent which app, panel or overlay you want for Hyprland. It plans the work, builds it in Quickshell to match the bar and widgets you already have, then reviews, tunes and documents it.

[Quickshell](https://quickshell.org/) is a toolkit for writing desktop panels and windows in QML.

## Helpful when

- You want a small desktop app, such as a wallpaper picker on top of hyprpaper or a clipboard list on top of cliphist.
- New widgets should look like your existing Waybar, music, keybind or calendar popups.
- You want one agent to write the code and a different one to review it, without repeating the same long prompt for every project.

## What to share with Pi

- What the app does and the one task that matters most.
- The tool that should do the work, such as hyprpaper. If you have no preference, the agent suggests tools you already have installed.
- Design examples: your Waybar config and CSS, a Quickshell component, or screenshots. The agent asks for them. Answer "none" and it follows the desktop theme it finds, or a plain built-in style if there is none.

## Try asking

> Create a wallpaper picker for Hyprland using hyprpaper and Quickshell. Match my Waybar and my music popup. No council.

In Pi you can start it directly with `/skill:hyprland-quickshell-app` followed by your request.

The agent looks at your setup without changing it, asks its open questions in one round, and shows you a plan. It writes no code until you approve that plan.

One of the questions is about a council, where three agents from different providers review the plan, or the plan and the finished code. It is optional and uses more of your model quota. The agent skips the question if your request already answers it.

## What you'll get

- A Quickshell app in your project folder, with commands to install, start, stop and undo it.
- Review findings for each part of the code, and a record of what was tested in the running app and what was not.
- Performance measurements, with numbers from before and after if you approve tuning.
- A README for the app, plus a technical reference and a development guide if you approve them.

## Before you start

- You need Hyprland and Quickshell. An agent that can start other agents works best. Without that, a single agent can continue if you agree, but nothing is reviewed independently. By default the skill uses Claude Opus or GPT Astra to write code and GPT Sol or Gemini Neon to review it. You can name other models.
- A full run uses several agents and can take a while. For a single popup, ask for the light path.
- **Testing the running app opens windows on your desktop** unless you provide a test machine or VM. The agent asks first. If you decline, the report lists those tests as blocked.
- The agent asks before it edits or reloads your live Hyprland, Waybar or Quickshell configuration, or installs anything.

## Install

```bash
pi install npm:@firstpick/pi-skill-hyprland-quickshell-app
```

This also adds the skills it relies on: Desktop Visual Design, Frontend Design, Extended GUI Review, Performance Boost and Project README.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for the stages, council options, models, use in other agents, safety and troubleshooting. [DEVELOPMENT.md](DEVELOPMENT.md) covers package maintenance.

## Related packages

[Desktop Visual Design](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-desktop-visual-design/README.md) · [Local Quickshell and Qt docs](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-quickshell-wiki-local/README.md) · [Local Hyprland Wiki](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-hyprland-wiki-local/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
