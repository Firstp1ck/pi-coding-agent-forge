---
name: writer-prose
description: Draft or continue scenes, dialogue and chapters in the author's voice, with controlled viewpoint and honest length. Also for bridges between scenes and alternate takes.
license: MIT
---

# Prose drafting

Deliver the requested text itself, not a plan of it. Before you start, know the viewpoint, the tense, the length, what the viewpoint character wants in this scene, and what they do **not** know. When you continue a text, read its last pages and match sentence length, distance, vocabulary and punctuation.

## Write against your defaults

Drafts by a model fail in the same places. Check these on purpose:

- **Explained feelings.** The action shows it, then a sentence explains it. Delete the sentence.
- **Tidy endings.** The scene closes on a realization, a hopeful image or a line that sums up the theme. End on the action or answer that changes something, often one paragraph earlier.
- **Fluent talkers.** Everyone names their emotions in full sentences. Let people dodge, interrupt and answer a different question.
- **Stock details.** Held breath, clenched jaws, a smell of ozone, light through dusty windows. Use a detail only this person in this place would notice.
- **One rhythm.** Groups of three, "not X but Y", a simile in each paragraph, every paragraph equally long.
- **Leaks.** The viewpoint character reads other minds, or knows what the outline knows.
- **Expanded outline.** Beats arrive in order without resistance. Something in the scene should go differently from what the character planned.

> Before: "I'm fine," she said, though her heart ached with everything she could not say.
> After: "I'm fine." She had buttoned his coat wrong and was starting again from the top.

These are defaults, not bans. The voice of the author wins.

## Finish

Measure the length, for example with `wc -w` (or `(Get-Content <file> | Measure-Object -Word).Words` in PowerShell). If the scene is done but short, report the gap. Do not pad it. Say which facts you invented so the author can reject them. Do not alter finished text around the new part.

Use [style choices](../../references/styles.md) when the tone is open, [format guidance](../../references/formats.md) for a medium, and the [project workflow](../../references/project-workflow.md) for saving.

## Pi adapter

`/writer new chapter --brief "Draft the trial scene in close third person"`, `/writer new scene`, or `/writer continue`

Files under `../../` belong to this skill's package. If the skill is installed as a symlink, resolve its real directory before opening `../../references/styles.md`.
