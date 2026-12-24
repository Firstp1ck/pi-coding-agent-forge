---
name: explainer-video
description: Create captioned MP4 walkthroughs, short release clips and YouTube feature demos for software projects, including thumbnail, chapters and soundtrack. Renders locally with headless Chromium and FFmpeg from an editable storyboard.
license: MIT
compatibility: Needs Node.js 22+, headless Chromium (or Chrome/Edge/Brave), and FFmpeg with libx264.
---

# Explainer video

Deliver a playable MP4 that makes sense on mute: a viewer who has never seen the product learns what it does and how to do one thing with it. The renderer makes no voice track, so the captions carry the explanation.

## Decide what to show

1. Read the project and run or read the workflow in the revision you will film. Every action and result on screen must exist there. Mark previews as previews, and disclose invented data or a simulated result in the film or description.
2. Run each command you show against a test fixture first. `--dry-run` does not reliably prevent installs, deletions, network requests or paid actions.
3. Name the film after the product and the task: "Project name: Review a change". The sample document or account belongs in the demonstration, not in the title.
4. Choose the length. One action takes 20 to 40 seconds, an episode of a feature series about three minutes, unless the user decides otherwise.
5. For an episode, fill in the [brief and timing template](references/episode-template.md) beside the storyboard. For a series, list the features and group them by task. If the user wants to approve a pilot, deliver only that one first.

## Stage it

Start from the [minimal example](examples/walkthrough/storyboard.json) or the [complete Stockroom episode](examples/stockroom/storyboard.json), and replace its fictional interface with real captures or an accurate recreation. Take colors, type and vocabulary from the project.

These defaults suit a technical walkthrough. The user's own visual direction replaces them.

- **Keep the whole app in view** with `framing: "full-app"` and the same dimensions in every state. Guide the eye with timed `spotlights` and `spotlightOutline: true` around the exact row, control or result.
- **One short caption at a time,** in clear space next to the action, with at most ten words. The validator warns above ten and fails above fourteen. Use `captionMotion: "continuous"` and `captionEase: "fast-slow"`, so the caption glides quickly and then rests. `captionStyle: "two-line"` keeps number and instruction on fixed lines.
- **Keep captions off the action.** Declare dialogs and results as `avoid` rectangles. The caption must stay clear during the glide too.
- **Time follows the content.** A query fills, a result appears, a dense list gets a longer hold.
- **Mark a new task** with a step `section`. It covers the screen for a few seconds and also opens and closes the film. Add `focusFade: 0.35` to the first action after it.
- **End on the result,** with readable credits above it. A film that stops on a settings page feels unfinished.

Say what something does, not what it is called: "**Check what will change** before it happens." Read the [writing guide](references/writing.md) before you write captions, the [storyboard reference](references/storyboard.md) for coordinates and timing, and the [visual guide](references/style.md) for section cards and close-ups.

## Render and look

You need Node.js 22+, headless Chromium and FFmpeg with libx264 (check that `node`, a Chromium-family browser, and `ffmpeg` are available before rendering). From this skill's directory:

```bash
node scripts/validate.mjs path/to/storyboard.json
node scripts/render.mjs path/to/storyboard.json --no-video --check-layout --report out/layout.json
node scripts/render.mjs path/to/storyboard.json --no-video --sheet out/sheet.png --sheet-mode shots
node scripts/render.mjs path/to/storyboard.json --out out/visual.mp4
```

Set `"format": "episode"` for a long storyboard, so the shot and motion checks fit it. Do not use `--force` to pass a validation error.

The checks find overflow and overlap. They do not see a wrong highlight or a dull film. So look at the contact sheet for repetition, then at decoded frames around cuts, glides, dialogs and section cards:

- Does the outline enclose the full text, including the first and last character? See [text alignment](references/style.md#checking-text-alignment).
- Can you read the caption at reduced size, and does it stand still long enough?
- Can a stranger say after each step what changed?

## Deliver

`render.mjs` writes a silent visual master. For a YouTube film, add soundtrack, chapters and description with the assembly command, and follow the [publishing guide](references/youtube.md) for thumbnail, music and credits:

```bash
node scripts/assemble.mjs path/to/storyboard.json --visual out/visual.mp4 --audio score.wav --out out/youtube.mp4 --sheet out/final-sheet.png
```

Use only original or licensed music. Rendering a film does not include uploading it.

Hand over the MP4 with its runtime, the storyboard and sources, and one timestamp worth checking. Say which steps you verified in the product, which data is invented, and which checks did not run. For feedback on a long film, add a labeled excerpt with the opening, one section change and the ending.
