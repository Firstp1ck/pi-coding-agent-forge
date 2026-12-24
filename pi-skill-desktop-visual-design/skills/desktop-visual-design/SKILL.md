---
name: desktop-visual-design
description: Build, style or review desktop UI that should fit an existing system theme, such as Quickshell/QML bars, panels, popups, launchers, notifications and widgets, or Qt, GTK, Tauri and Electron apps. Takes palette, states, spacing, type, geometry and motion from the target instead of guessing. Not for public websites.
license: MIT
---

# Desktop Visual Design

The result looks like it belongs to the desktop it runs on: it uses the target's own tokens and controls, every state is visible, and it follows a theme change without a restart. Reviews and inspection change nothing. Do not edit desktop settings or the system theme when the request covers one app or component.

## Where values come from

Use the first source that exists, and name the owner of each value before you write code:

1. The host project's theme object, tokens and shared controls. Reuse them instead of building a second theme layer.
2. The nearest first-party surface, for example the existing popup next to the new one. Match its border, radius, padding and state alphas.
3. The toolkit's native palette and controls, for a GTK, Qt or web-view app that is not part of a shell.
4. The fallback profile in `references/design-tokens.md`, only for custom-drawn UI without any of the above. It is a restrained terminal-first fallback: opaque flat surfaces, 1px borders, 0px radius, the desktop's monospace font, one accent family, no glow, gradients, blur or hover movement. Say in your reply that you used it.

Components use semantic roles: foreground, background, accent, muted, urgent, and success if needed. UI components own no palette literals. A literal lives only in the theme owner.

## Color scheme

Automatic mode must follow the live system preference and keep working when it changes. Never force light because the preference is unknown.

- **Linux Qt:** read the XDG portal value `org.freedesktop.appearance` `color-scheme` first (1 dark, 2 light, 0 no preference). `Qt.styleHints.colorScheme` depends on the platform-theme environment, so the same app can start light from a launcher and dark from a terminal. Use it as fallback and for live changes.
- Write complete light and dark values. Change all tokens in one step, so old and new colors never show together. Keep the last valid theme when a reload fails.

For a standalone app or a web view, read `references/portable-theme-loading.md`.

## States and geometry

- Cover idle, hover, keyboard cursor, focus, selected, pressed, disabled and urgent where they apply. Precedence: pressed, focus, hover or cursor, selected, idle. Focus stays visible when hover has the same fill.
- Reserve the space for borders and focus rings. Change contrast on focus, not width, so nothing moves.
- Accent means selection, focus and progress. Success and urgent carry status only and are never decoration.
- Let the outer frame, a few separators and empty space carry the hierarchy. Do not put every row in a card.
- Scale spacing and type from one base size. Use the target's motion, and respect reduced motion.
- **Hyprland:** `hyprctl -j getoption decoration:rounding` returns a number in `int`. `general:gaps_out` returns a string with four values, such as `"5 5 5 5"`, in `css` or `custom`, depending on the version. Do not read it as a number. Keep the last valid value when the command fails.

## Quickshell

Read `references/quickshell-plugin-styling.md` before you edit a component. Two failures are easy to miss: the visual root belongs to `contentItem`, otherwise the window opens without its content, and an opaque window needs `surfaceFormat.opaque: true`, otherwise the desktop shows through. A QML file that loads without an error is no proof of either.

Make targeted edits in files with Nerd Font or private-use glyphs. A full rewrite can lose them silently.

Call external commands with an argument array. Never build a shell string from theme values.

## Screenshots as reference

A screenshot shows relationships: contrast between surfaces, hierarchy, density, framing, type scale, how selection looks. It does not show exact colors, unseen states or the other color scheme. Map each observation to a token of the project. When you compare your result with it, record **pass**, **difference** or **not observable** for palette, hierarchy, density, framing, type scale, landmark icons and states. Do not sample pixels into literals.

## Verify

- Search the changed files for literals outside the theme owner (for example with `rg -n`, `grep -En`, or your workspace search tool): `#[0-9a-fA-F]{3,8}\b|(rgb|hsl)a?\(|Qt\.(rgba|hsla)\(`. Ids and derived alphas are false hits.
- Look at the rendered result next to a first-party surface, in light and in dark. Then remove the override and check automatic mode, including one live change, a source that returns no preference, garbage or nothing, and (on Linux) a toolkit value that contradicts the XDG portal.
- Go through the states by keyboard and by pointer. Check at a fractional scale and, for a bar or panel, at each supported edge.
- Run the project's own checks.

Do this without changing the user's live desktop settings or taking focus unless they agreed. Say which of these checks you did not run. Code that you only read is not verified visually.
