# Theme bundle for Pi and OMP

Choose from sixteen light and dark terminal palettes for your coding agent.

## What you can do

- Switch between Catppuccin, Dracula, Tokyo Night, Nord, and other familiar palettes.
- Use light palettes such as Solarized Light and Rosé Pine Dawn.
- Try the custom Matrix and Crimson Noir palettes.
- Select themes through Pi or OMP's built-in `/settings` menu.

## Install

For Pi:

```bash
pi install npm:@firstpick/pi-themes-bundle
```

For OMP 19.2.1, install the palettes into its default custom-theme directory:

```bash
npx --package=@firstpick/pi-themes-bundle firstpick-omp-themes "$HOME/.omp/agent/themes"
```

The OMP installer requires Node.js 18 or later. If you use an OMP profile or a custom agent directory, pass that agent directory's `themes` subdirectory instead. Existing different files are never overwritten.

## How to use it

Restart your agent after installing, run `/settings`, and choose a theme. Pi uses names such as `tokyo-night`. OMP uses `firstpick-tokyo-night` so the bundle's palettes remain distinct from OMP's built-in themes.

OMP's plugin installer does not discover theme-only packages in 19.2.1. Use the palette installer above; `omp plugin install` or `omp plugin link` alone does not install these themes.

## Pi Roam

These themes don't install into Pi Roam. Its [Themes plugin](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-roam-themes/README.md) has the same sixteen.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for the full theme list, installation locations, updates, compatibility, and troubleshooting.

## Related packages

[Git and token status](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-git-footer-status/README.md) · [Desktop Visual Design](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-desktop-visual-design/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
