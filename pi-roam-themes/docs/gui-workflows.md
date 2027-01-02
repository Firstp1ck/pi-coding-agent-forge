# GUI workflows: Themes

## Workflows found

- **Pick a theme for each mode:** press a theme's left ball and another theme's right ball, then switch the color scheme. Each mode shows its own theme, also after a reload.
- **Use both sides of a pair:** press a theme's name, then switch the color scheme. Both modes show that theme.
- **Keep to one mode:** choose Dark under Color scheme, then change the device to light. The page stays dark.
- **Make a theme:** press Create theme, type a name, choose colors, press Save theme. Its card is there after a reload and the page shows it.
- **Start from a copy:** press the copy button of a theme, change its name and a color, press Save theme. The original is unchanged.
- **Leave without saving:** open a theme's editor, change a color, press Cancel, Back or Escape. The theme and the page are as before.
- **Look at the other mode while editing:** change colors, press Light and then Dark under For. Each mode still has the colors set in it.
- **Cross to the other mode with a background:** set colors in both modes, then type a light background in the dark one. The editor shows the light mode with its own colors and the new background, and the dark mode keeps its own.
- **Leave a wrong code in one mode:** type a code that isn't a color, switch the mode, set the same color there, switch back. The wrong code is still there, and Save theme refuses it.
- **Save with a wrong color code:** type a code that isn't a color, press Save theme. Nothing is saved, the field has the focus, and a message beside it names the color.
- **Change the device's scheme while editing:** choose System, open the editor, switch the device between light and dark. The note above the preview says whether the page shows the changes.
- **Edit by keyboard:** press Enter on Edit, go through the editor with Tab, press Back or Cancel. The focus is on Edit again.
- **Go on after saving on a phone:** tap Create theme, type a name, press Save theme or Enter, then Tab. The focus is on Create theme and goes on to Add theme.
- **Add theme files:** press Add theme, choose one or more Pi theme files. Each becomes the theme for its mode.
- **Recover from a wrong file:** choose a file that isn't a theme, read the message, choose a right one. The first adds nothing and the second is added.
- **Reach the limit of own themes:** keep 60 themes, try to make another, remove one, try again. The refusal says what to do, and the second try works.
- **Save a theme to a file and add it back:** press the download button, then add the file. The name and the colors are the same, also for a name such as `night-shift` or `Blue/Green`.
- **Remove a theme:** press the remove button, cancel, press it again and confirm. Only the confirmation removes the theme, and its mode goes back to Pi Roam's colors.
- **Raise the contrast:** move Contrast from 100 % to 200 % in a theme whose text is close to its background. Text and outlines get stronger, and the arrow brings 100 % back.
- **Set fonts:** type an interface and a monospace font and choose a size, then reload. They are still set, and the arrows bring Pi Roam's own back.
- **Read a diff in a theme:** pick a theme, open Changes and a changed file. Line numbers on added and removed lines have a contrast of at least 4.5:1.
- **Read the time on a sent message:** pick a theme, send a message. The time beside it has a contrast of at least 4.5:1.

## Workflows tested

| **Workflow** | **Evaluation** |
| --- | --- |
| Pick a theme for each mode | PASS |
| Use both sides of a pair | PASS |
| Keep to one mode | PASS |
| Make a theme | PASS |
| Start from a copy | PASS |
| Leave without saving | PASS |
| Look at the other mode while editing | FIXED |
| Cross to the other mode with a background | FIXED |
| Leave a wrong code in one mode | FIXED |
| Save with a wrong color code | FIXED |
| Change the device's scheme while editing | FIXED |
| Edit by keyboard | FIXED |
| Go on after saving on a phone | FIXED |
| Add theme files | PASS |
| Recover from a wrong file | PASS |
| Reach the limit of own themes | PASS |
| Save a theme to a file and add it back | FIXED |
| Remove a theme | PASS |
| Raise the contrast | FIXED |
| Set fonts | PASS |
| Read a diff in a theme | FIXED |
| Read the time on a sent message | FAIL |

## Potential workflows

- **Save while the connection is gone:** press Save theme during an interruption, then reconnect. The theme is saved once, or the editor says that it wasn't.
