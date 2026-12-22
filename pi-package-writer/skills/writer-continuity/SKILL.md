---
name: writer-continuity
description: Check a story for contradictions in chronology, place, objects, injuries, world rules and who knows what, with cited passages. Also keeps the continuity notes of a novel or series up to date.
license: MIT
---

# Continuity and story memory

Report contradictions the text proves, with both passages, and say which parts you read. The check is read-only unless the author asks for note updates or repairs.

1. State the range and read all of it in order, in sections when it is long. Notes and recaps help you find passages. They prove nothing.
2. Keep a working table while you read: scene, time, place, who is present, injuries, objects that change hands, and **who learns what, and how**. Knowledge errors are the ones a quick read misses.
3. Compute times and distances. "Three days later" and "last Tuesday" can only clash when you add them up.
4. Sort each find: contradiction, unexplained gap, or possibly intended, such as an unreliable narrator, a lie or a flashback. Only the first is an error.
5. Follow setups to their payoff. List promises that stay open, apart from threads the author left open on purpose.
6. Suggest the smallest repair and name later scenes it touches. When two versions conflict, the author decides which one counts.

Finding format:

> **Contradiction, chapter 7.** Ilse mentions the hidden letter ("the one behind the clock"). She first hears of it in chapter 9, when Jonas shows it to her. Smallest repair: Jonas mentions the clock in chapter 6. This weakens the reveal in chapter 9.

When you find nothing, say what you checked. After excerpts, do not say that the book is consistent. If you maintain notes, add only facts with a location, and keep open questions separate. The [project workflow](../../references/project-workflow.md) names the files, [review guidance](../../references/review.md) the wider critique.

## Pi adapter

`/writer review --brief "Audit character knowledge and the missing-key timeline"`

Files under `../../` belong to this skill's package. The skill is often installed as a link, so open them from its real folder: `cat "$(realpath <skill folder>)/../../references/project-workflow.md"`.
