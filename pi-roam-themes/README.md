# Themes

Use the Forge themes in Pi Roam: pick one for light mode and one for dark mode, make your own, and set contrast and fonts.

![The Appearance page in Pi Roam with the color schemes and theme cards, in Tokyo Night](docs/screenshots/themes-dark.png)

## What you can do

- Choose from the 16 themes of the [theme bundle](../pi-package-themes-bundle/README.md), such as Catppuccin, Tokyo Night, Rosé Pine and Matrix.
- Use one theme in light mode and another in dark mode.
- Make your own theme, or start from a copy of another one. The page shows your changes while you edit.
- Add a Pi theme file, and save your own themes as files for Pi and the Web UI.
- Adjust the contrast, and use your own fonts for the interface and for code.

## Install

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-themes
```

Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID.

Run `pi-roam plugin off firstpick.themes` to turn it off. Pi Roam then has its own colors and fonts again.

## How to use it

1. Open your settings from your account in Pi Roam and choose **Appearance**. Or press Cmd+K or Ctrl+K and choose **Change theme**.
2. Choose **System**, **Light** or **Dark** under **Color scheme**. This is Pi Roam's own Theme setting.
3. Press a ball to use a theme. The left ball is for light mode, the right one for dark mode. Press the theme's name to use both.

A theme with one ball is for one mode only. It shows when the page is in that mode.

![The Appearance page in the light theme Rosé Pine](docs/screenshots/themes-light.png)

### Make a theme

Press **Create theme**, or the copy button on any theme. Choose a background, a text color and an accent. The other colors follow, and you can change each one under **More colors**. A light background makes it a theme for light mode, a dark one for dark mode.

![The theme editor with a preview and the main colors](docs/screenshots/editor.png)

To use a theme you made for Pi or the Web UI, press **Add theme** and choose its `.json` file. The download button on one of your own themes saves it as such a file.

### Contrast and fonts

Scroll down for **Contrast** and **Typography**. Type the name of a font that is installed on your device. The arrow beside a setting takes it back to Pi Roam's own.

## Before you start

- **Your choice follows you.** Each person has their own look, on every browser they sign in on. A font shows only on devices that have it. The first time you open Pi Roam in a browser, its own colors show for a moment.
- **Colors can differ slightly from the original theme.** Text and buttons that would be hard to read are made lighter or darker.
- **A Pi Roam update can change parts back.** Pi Roam has no official way to add themes yet. If an update renames a color, that part shows Pi Roam's own until this plugin is updated.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for the full theme list, what a theme changes, the file format, and troubleshooting.
