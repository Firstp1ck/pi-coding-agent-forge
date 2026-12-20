# Desktop Visual Design

Style desktop apps, Quickshell components, and system surfaces so they fit the user's existing desktop instead of looking bolted on. When no established style exists, the skill uses a restrained Omarchy-inspired fallback.

## Helpful when

- You are building a widget, panel, popup, launcher, or notification surface that should match an existing desktop.
- You are writing a QML, GTK, Tauri, Electron, or web-view app that should detect and follow the desktop's light or dark preference.
- A custom interface has inconsistent colors, borders, spacing, typography, focus states, or motion.

## What to share with Pi

- The UI code and the toolkit or shell it runs in.
- Screenshots or paths to existing components that define the target visual language, including the states or color schemes they do not show.
- Available theme files, token objects, desktop settings, the current system color scheme, and any explicit light or dark override requirements.

## Try asking

> Restyle this Quickshell battery popup to match my desktop. Reuse its live palette, preserve keyboard focus, and retint when the theme changes.

## What you'll get

- An inventory of existing visual rules and reusable theme inputs, with a screenshot comparison of layout, colors, typography, and interaction states.
- UI code using shared design tokens, with a flat terminal-style light and dark fallback when the project has no visual contract.
- Checks for component-owned colors, missing states, light and dark modes, live switching, and visual consistency.

See the [theme and screenshot reference](TECHNICAL.md#screenshot-comparison) for the full comparison criteria and fallback behavior.

## Keep in mind

The skill reads existing theme sources and UI code before proposing changes. Existing project tokens and supplied references always override the bundled fallback. Screenshots guide relationships rather than guessed literal colors, and a dark reference never forces dark mode. The skill does not edit desktop configuration or theme files unless you explicitly request those changes.

## Install

```bash
pi install npm:@firstpick/pi-skill-desktop-visual-design
```

For OMP 19.2.1, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-desktop-visual-design
```

Keep the checkout available. The user-level link works across projects. Start OMP in your UI project and ask it to restyle a component, as in the example above.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for runtime inputs, compatibility, configuration, and limitations.

## Inspiration

This skill was inspired by [Omarchy](https://omarchy.org/) and its cohesive desktop visual language.

## Related packages

[Local Quickshell and Qt docs](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-quickshell-wiki-local/README.md) · [Tauri, Django and React apps](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-tauri-django-react/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
