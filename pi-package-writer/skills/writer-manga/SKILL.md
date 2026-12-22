---
name: writer-manga
description: Write manga, comic or webtoon scripts and storyboards with drawable panels, sparse dialogue and planned page-turn or scroll reveals. Produces text, not images.
license: MIT
---

# Manga and webtoon scripts

An artist must be able to draw the script without asking what a panel shows.

**Settle first:** manga, western comic or webtoon, reading direction, and number of pages or scroll length. Without other instructions use right to left for manga, left to right for western comics and vertical scroll for webtoons, and say so.

- **One panel, one moment.** "She opens the door, sees him and runs" is three panels.
- **Only what can be seen.** "He remembers his father" is not drawable. "His thumb rubs the crack in the watch glass" is.
- **Four to six panels** on a normal page, fewer for weight. A splash page needs a reason.
- **Little text.** Aim for at most about 25 words in a balloon and two or three balloons in a panel. The first speaker stands where the reader's eye arrives first.
- **Page turns.** A reveal belongs on the first panel after a turn, the question on the last panel before it. With page 1 as a single right-to-left opening page, the turn comes after each odd page. State it if your layout differs.
- **Webtoon.** There are no pages or spreads. Use empty space and distance for time, and keep a reveal below the edge of the phone screen.
- **Silent panels** need a purpose, such as time, distance or a decision.

```text
Page 3 (page turn follows)
Panel 4, close: Her thumb stops above "Send".
  SFX: train brakes
  Dialogue: none
```

Write camera distance only where it matters. Keep positions and light consistent between panels. Then count the pages, the panels and the longest balloon. Read [format guidance](../../references/formats.md) for a longer sample and the [project workflow](../../references/project-workflow.md) for saving. An adapted script is a new file; the source chapter stays unchanged. Do not call an image service.

## Pi adapter

`/writer new book "The Last Train" --format manga`, or `/writer adapt --format webtoon --target "chapters/chapter-0001.md"`

Files under `../../` belong to this skill's package. The skill is often installed as a link, so open them from its real folder: `cat "$(realpath <skill folder>)/../../references/formats.md"`.
