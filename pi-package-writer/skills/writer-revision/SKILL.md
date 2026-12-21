---
name: writer-revision
description: Critique or revise fiction at structure, scene, line or copy level while keeping the author's voice and facts. Use for drafts that feel flat, confusing, repetitive or over-explained.
license: MIT
---

# Fiction revision

First see whether the author asked for a **critique** or a **revision**. "What do you think?" and "review this" change no file. A revision goes to a new file, and the original stays.

## Critique

Lead with the one problem that costs the reader most. Prove it with quoted words, explain the effect and suggest a repair with its price. Structure and cause come before sentences: do not polish a scene that should go. Name what works so it survives the revision. Sort errors, such as an impossible timeline, apart from taste. [Review guidance](../../references/review.md) has the reading order and the finding format.

## Revision

- Change what the author named. "Tighten the dialogue" does not include a new ending.
- Work out the voice before you edit: sentence length, distance, humor, favorite constructions. Keep it even where you would write differently. A long-winded narrator can be the point.
- Do not smooth everything into short, clean, clever sentences. Do not give all characters the same wit.
- Cut an explanation before you replace it. Often the scene already does the work.
- Do not add plot, backstory or new gestures to fill a cut.

> Before: He slammed the door angrily, because he was furious that she had lied to him.
> After: He closed the door so gently that she knew she had been found out.

The second version is stronger, but it also changes his temper. Tell the author about a change like this instead of hiding it.

Then compare both versions line by line for lost facts, lost subtext and changed knowledge. Report the important changes, what you left alone on purpose, the length before and after, and later scenes that now need a look. AI-detector scores are not a measure of quality. See [style choices](../../references/styles.md) for voice and the [project workflow](../../references/project-workflow.md) for saving.

## Pi adapter

`/writer review --target "chapters/chapter-0001.md"` for a critique, `/writer revise --target "chapters/chapter-0001.md" --brief "Reduce explanation but keep the lyrical voice"` for a new version

Files under `../../` belong to this skill's package. The skill is often installed as a link, so open them from its real folder: `cat "$(realpath <skill folder>)/../../references/review.md"`.
