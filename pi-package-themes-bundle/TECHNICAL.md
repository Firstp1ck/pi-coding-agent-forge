# Technical reference: Theme bundle for Pi and OMP

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Included themes

Pi uses the names below. OMP uses the same names with `firstpick-` at the start.

- `catppuccin-latte`
- `catppuccin-mocha`
- `crimson-noir`
- `dracula`
- `everforest-dark`
- `gruvbox-dark`
- `gruvbox-light`
- `matrix`
- `nord`
- `one-dark`
- `rose-pine`
- `rose-pine-dawn`
- `solarized-dark`
- `solarized-light`
- `tokyo-night`
- `tokyo-night-storm`

## Pi installation and configuration

```bash
pi install npm:@firstpick/pi-themes-bundle
```

Restart Pi or use `/reload`, then select a palette in `/settings`. You can also set `"theme": "tokyo-night"` in `~/.pi/agent/settings.json`.

The original Pi palettes are unchanged. They retain compatibility with Pi 1.2's strict theme requirements and were checked against Pi 1.6.0. Catppuccin Mocha and Matrix retain their background images in the updated Pi WebUI. Update WebUI together with this bundle to retain those backgrounds; the terminal palettes do not depend on WebUI.

## OMP installation and configuration

OMP 19.2.1 requires a separate palette installation. Its plugin installer does not discover this bundle's themes.

```bash
npx --package=@firstpick/pi-themes-bundle firstpick-omp-themes "$HOME/.omp/agent/themes"
```

`firstpick-omp-themes <directory>` installs all sixteen palettes and prints the destination, number of new files, and available theme names. It requires Node.js 18 or later. Pass the directory explicitly; `--help` prints usage without installing. For a profile or a custom `PI_CODING_AGENT_DIR`, use that agent directory's `themes` subdirectory. No settings, authentication files, or sessions are changed.

Restart OMP and choose, for example, `firstpick-catppuccin-latte` in `/settings`. The prefix avoids collisions with built-in themes, which OMP selects ahead of custom themes with the same name. OMP palettes use the bundle's existing colors for its additional input modes and status line. They also provide foreground and background hints for light and dark palettes. Terminal-default text and the unpainted screen retain your terminal settings; choose a matching terminal background when using a light palette.

## Updates and removal

Running the OMP installer again leaves identical files alone. If a destination file differs, installation stops before copying any files. Back up and move the named conflicting file outside the themes directory, then rerun the installer. This also applies when a future bundle release changes a palette; review and preserve your own edits first. An I/O error or a concurrent file creation during copying can leave a partial installation. Fix the error and rerun the installer safely.

OMP palettes are independent copies. Updating or removing an npm plugin does not update or remove them. To remove them, select another theme, then move the sixteen `firstpick-*.json` files installed by this bundle out of the selected themes directory. Keep backups for rollback. Pi users can remove the package with `pi remove npm:@firstpick/pi-themes-bundle`.

## Privacy and troubleshooting

The palettes contain no executable agent extensions, commands, or model tools. The OMP installer only reads its bundled palettes and writes the directory you supply. Downloading through npm uses your normal registry connection.

If a theme is missing in OMP, confirm that the installer reported sixteen themes, that you used the active profile's directory, and that you searched for the `firstpick-` name after restarting. Do not copy Pi's palettes directly into OMP: they lack colors OMP requires. If installation reports a conflict, preserve the existing file before moving it aside. For an older bundle, use its saved palette files to roll back.
