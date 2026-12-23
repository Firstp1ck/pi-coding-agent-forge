---
name: writer-novel
description: Plan or draft a novel or short story at scene, chapter or book scale. Covers structure, subplots, length and endings for prose fiction.
license: MIT
---

# Novels and short fiction

Match the amount of story to the length. In German, "Roman" means a novel. It says nothing about romance.

**Short story:** one situation, one change, few people. Start close to the moment that forces a decision. If the draft summarizes years, it is the plan of a novel. The ending can shift what the beginning meant. It needs no twist and no moral.

**Novel:**

- Name the question that carries the book and what the ending owes the reader.
- Let the structure follow the material. Three acts are one option among many, and percent marks are not a reason for an event.
- A chapter changes a situation, a relationship, or what someone knows. If it can be removed without consequence, merge or cut it.
- A subplot must put pressure on the main line or show it from another side.
- Vary the chapters. When each one opens with weather or waking up and closes with a quiet realization, the reader sees the machine.

Settle length, genre, audience, language and viewpoint, and whether the author wants a plan or a draft. Estimate the length before drafting and tell the author what fits. A chapter of 3,000 words carries about two or three real scenes. Draft one unit at a time, with the `writer-prose` skill if it is available, and check it against the intended reader effect and the author's voice. Measure it with `wc -w` (or `(Get-Content <file> | Measure-Object -Word).Words` in PowerShell), and do not report an estimate as a count.

Ask before a structural change that makes finished chapters wrong, and save revisions as separate files. See [format guidance](../../references/formats.md) for other forms and the [project workflow](../../references/project-workflow.md) for saving and resuming.

## Pi adapter

`/writer new book "The Glass Orchard" --format novel`, or `--format short-story` for a compact work

Files under `../../` belong to this skill's package. If the skill is installed as a symlink, resolve its real directory before opening `../../references/formats.md`.
