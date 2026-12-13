# UI Comparison reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Choosing a comparison

| View | What you can inspect |
| --- | --- |
| Overview | The same page across all matching apps, with the reference first. |
| Old ↔ New | Original and updated screenshots for one app or the entire group. |
| App ↔ App | Two apps on the same page at the same size, theme and design variant. |
| Theme ↔ Theme | Contrast, visibility and unexpected movement between themes. |
| Viewport ↔ Viewport | How content wraps and controls move as the window changes size. |
| Variant ↔ Variant | Two named alternatives, such as compact and spacious layouts or two historical revisions. |

Select a page and the available filters. In a two-way comparison, use the left and right selectors to pick the two sides. In a paired report, select Old or New to compare apps or conditions at the same stage.

Open a screenshot and use **‹** and **›** or the **←** and **→** keys to browse the filtered results in order. The counter shows your position. Moving past either end wraps around. Each Old/New pair counts as one result, and browsing keeps your selected version.

Use **Old** and **New** or **Shift+←** and **Shift+→** to switch versions. With just one pair, the plain arrow keys also switch versions. Click the image to toggle actual size. At actual size the arrow keys scroll the image. Press **Escape** to close.

**Highlight changes** shows optional outlines over the updated images. The original images stay intact.

## Requirements and limits

- Build reports with Python 3.9 or newer. Open the saved HTML locally in a modern browser with JavaScript enabled. Viewing needs no server, account or network connection.
- Supply PNG, JPEG or WebP screenshots, or provide access to an environment where your agent can capture the UI. For meaningful comparisons use the same language, test data, permissions and scroll position unless that difference is the subject.
- Independent review requires a separate agent that can inspect images. With permission to edit, the main agent evaluates findings, applies confirmed fixes and asks for one focused recheck. The default limit is two review rounds. A self-review is identified separately.
- You can request a report without source edits. A current-only report works when no historical screenshots exist. Screenshots alone cannot verify interactions or saved state.

## Storage and privacy

Choose a local output folder if you want to keep the report in a specific place. Keep the original captures for future comparisons. You can move the HTML on its own. Anyone who gets it can extract all embedded images and labels. Check every view before sharing.

## Troubleshooting

- **A comparison is missing.** The viewer only offers comparisons with matching evidence. Check that the same page was captured in both apps with identical labels for the other settings. Old ↔ New requires a real baseline.
- **A size warning appears.** Recapture at the same viewport, zoom and display scale. Give different viewport sizes distinct labels.
- **The gallery is too large.** Split by page or workflow and retain both sides of each comparison together.
- **No independent review was possible.** Check whether the agent can delegate and the reviewer can read the original images. A saved gallery still supports manual inspection.
