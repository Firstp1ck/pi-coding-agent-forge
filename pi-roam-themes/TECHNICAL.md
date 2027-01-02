# Technical reference: Themes

[Back to README](README.md) · [Development guide](DEVELOPMENT.md)

## Themes

| Card | Light mode | Dark mode |
| --- | --- | --- |
| Pi Roam | its own colors | its own colors |
| Catppuccin | Latte | Mocha |
| Gruvbox | Light | Dark |
| Rosé Pine | Dawn | Rosé Pine |
| Solarized | Light | Dark |
| Crimson Noir, Dracula, Everforest Dark, Matrix, Nord, One Dark, Tokyo Night, Tokyo Night Storm | – | yes |

You can keep up to 60 themes of your own. They come after these.

## Settings

| Setting | Values |
| --- | --- |
| Color scheme | System, Light, Dark. The same setting as **Theme** under **Preferences** |
| Contrast | 50 % to 200 %, in steps of 5. Changes text and lines, not backgrounds |
| Interface font | the name of a font on your device |
| Monospace font | the name of a font on your device, for code, diffs, files and the terminal |
| Size of monospace text | 11 to 20 pixels, or Pi Roam's own |

To change the size of all text, use Pi Roam's own commands: Cmd or Ctrl with + and −, and with 0 to go back. The size of monospace text grows with it.

In Chromium-based browsers, a font field can suggest the fonts on your device. The browser asks you first. In other browsers, or if you decline, type the name.

## What a theme changes

A theme colors the whole page: backgrounds, text, lines, buttons, status colors, links and code. These parts keep their own colors:

- charts and logos
- the 16 colors programs use in a terminal, which Pi Roam works out from the page's background
- HTML widgets that an agent makes

The [Thread Sidebar](../pi-roam-thread-sidebar/README.md) plugin has a sidebar with its own colors and font. It takes the theme's sidebar colors and your interface font while you have them set, and its own look otherwise.

At 100 % contrast or more, text on the page, on buttons and on messages has a contrast of at least 4.5:1 to its background. Code colors, also on added and removed lines, and the outlines of fields have at least 3:1. The line numbers of a diff have 4.5:1 on added, removed and selected lines too. Colors that fall short are moved toward black or white until they reach it. If no text color could be read on both the background and the sidebar, the sidebar moves toward the background instead. A contrast setting below 100 % lowers these limits. Above 100 %, no text or line gets harder to see than at a lower setting.

The time beside a message is the exception. Pi Roam draws it fainter than the theme's quiet text, so on your own messages it has about 3.5:1 to 6:1 in the themes above. In Pi Roam's own light colors it has 4.3:1.

The background images that the Web UI has for Catppuccin Mocha and Matrix are not included.

## The editor

- **Background, Text and Accent** set other colors too, also those you changed before: the background and the text set the sidebar, messages and code, lines and quiet text, and the accent sets the links. Choose these three first. A background for the other mode moves you there. If you were in that mode before, its other colors stay as they are.
- **For** switches the theme between light and dark mode. The other mode starts from Pi Roam's own colors with your accents. Until you close the editor, each mode keeps the colors and codes you gave it. Only the one you see is saved.
- **Color codes** have three or six digits, such as `#1e66f5`. With a code that isn't valid, **Save theme** saves nothing and takes you to its field. The color stays what it was before you typed.
- Two themes can have the same name. Each is kept by itself.

## Theme files

**Add theme** reads the theme files of Pi and the Web UI. Several can be added at once, and each becomes the theme for its mode. Whether a theme is for light or dark mode always follows from its background, also in the editor.

A file needs a `name`, the color `accent`, and a background: `cardBg` or `pageBg` under `export`, or the color `userMessageBg`. Missing colors are filled in from the others. Your own Pi themes are usually in `~/.pi/agent/themes`.

A saved theme is a complete Pi theme file. Copy it to that folder to use it in Pi. Pi has more colors than this plugin, so some of them get the same value.

The file has the theme's name, and it comes back with that name when you add it here. For Pi, characters that a file's name can't have, such as `/` and `:`, become `-`. Pi looks for a theme by its file's name, so if you rename the file, change `name` in it too. The new name then counts here as well. A file made for Pi with a name such as `tokyo-night` is shown as `Tokyo Night`.

Files made for OMP or VS Code are not supported. T3 Code's theme files are not either.

## Storage and privacy

- Your choices and your own themes are stored with your account in Pi Roam. Other people don't see them.
- The browser keeps a copy of the current colors and fonts, so a page starts in them when you load it again. A browser without a copy starts in Pi Roam's own colors until your choice arrives.
- The copy stays after you sign out. It also colors the sign-in page, and the first moment for the next person who signs in on that browser.
- The plugin sends nothing to other servers. Theme files are read in your browser.
- Changes made in two browsers at once are both kept, unless they are to the same setting. Then the later one stays.
- Turning the plugin off keeps your choices. They are back when you turn it on again.

## Compatibility

Requires Pi Roam 1.10.0 or later. The colors and the page are tested with Pi Roam 1.10.0 and 1.12.0 in Chromium. Firefox and Safari are not tested.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| Nothing changes after you pick a theme | The theme is for the other mode. Look for the sun or the moon on its ball, and check **Color scheme** |
| A font doesn't show | Check its exact name, and that it is installed on the device with the browser, not on the Pi's |
| An open terminal keeps the old background or font size | Load the page again |
| Text is hard to read | Raise **Contrast**, or press the arrow beside it |
| The thread sidebar stays black or keeps its font | Update both this plugin and Thread Sidebar, then load the page again |
| Some parts have Pi Roam's own colors after an update | Update this plugin |
| You can't find your way back | Run `pi-roam plugin off firstpick.themes` and load the page again |
