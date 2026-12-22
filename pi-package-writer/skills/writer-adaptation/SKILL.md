---
name: writer-adaptation
description: Adapt a story to another medium or length, such as prose to manga, webtoon script or short story. Keeps cause and emotion, and lists what was cut or changed.
license: MIT
---

# Fiction adaptation

Deliver a new file in the target form plus a short change list. The source stays untouched.

1. Fix the target: medium, length in pages, episodes or words, language, and what must not change. Read [format guidance](../../references/formats.md) for the source and the target.
2. List the beats the story cannot lose: who learns what and when, each decision, each turn in feeling. Keep the order in which the reader learns things unless the author accepts a change.
3. Count before you draft. A manga page holds about four to six panels and a webtoon episode has its own rhythm. If the beats do not fit the budget, name the cuts instead of squeezing.
4. Rebuild each beat with the tools of the target. A thought can become a look, an object, a silence or one caption. Do not move narration into speech bubbles, and do not follow the source paragraph by paragraph.
5. Ask before a cut, merger or new event that changes the meaning. Smaller changes go on the list.

Example change list entry: "Her two-page memory of the fire is now one panel of the scorched door frame. The reader learns the cause in scene 4 instead of here."

Check every beat from step 2 against the draft and check the real page or word count. The result is text. Do not generate images or publish. Save the script as the [project workflow](../../references/project-workflow.md) describes.

## Pi adapter

`/writer adapt --target "chapters/chapter-0001.md" --format manga --brief "A 20-page episode with two silent pages"`

Files under `../../` belong to this skill's package. The skill is often installed as a link, so open them from its real folder: `cat "$(realpath <skill folder>)/../../references/formats.md"`.
