---
name: writer-light-novel
description: Plan or draft a light novel with a strong narrator voice, quick readable scenes, volume arcs and optional illustration notes. Also for volumes in an existing series.
license: MIT
---

# Light novels

A light novel lives from its narrator and from talk between characters, in short paragraphs that read fast. It does not have to be isekai, set in a school, romantic or written for teenagers. Do not add honorifics, Japanese words, fanservice or game-like status screens unless the author wants them.

- **Narrator.** Give them opinions, blind spots and a private sense of humor. They should misjudge something the reader can see.
- **Thoughts.** Inner comment reacts, doubts or contradicts what is said aloud. When it repeats the dialogue, cut it.
- **Dialogue** carries much of a scene, but still needs hands, places and interruptions. Characters do not explain their world to people who live in it.
- **World rules** appear when a decision depends on them.
- **Volume.** Each volume solves its own problem. One or two series questions stay open. A volume that only prepares the next one disappoints.
- **Illustrations** only when wanted: a short note outside the prose with the moment, who is visible and why it matters. No image generation.

Ask for the language, audience and volume length if they are unknown and matter now. Honor content limits of the author. See [format guidance](../../references/formats.md) for the neighboring formats and the [project workflow](../../references/project-workflow.md) for saving.

## Pi adapter

`/writer new book "Letters from the Moon Station" --format light-novel --style "emotional, humorous"`

Files under `../../` belong to this skill's package. The skill is often installed as a link, so open them from its real folder: `cat "$(realpath <skill folder>)/../../references/formats.md"`.
