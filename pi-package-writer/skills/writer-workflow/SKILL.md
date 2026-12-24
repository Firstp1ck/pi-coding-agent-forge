---
name: writer-workflow
description: Start, resume or coordinate a fiction project with saved files, such as a book, chapter, scene, volume or manga. Finds the true state of the manuscript, does one bounded unit and records the next step.
license: MIT
---

# Writing workflow

Deliver the one unit the author asked for, saved where it belongs, with a checkpoint that matches the files. A scene request gives a scene. A new book starts with a premise and a direction the author agrees to, not with a whole manuscript.

## Find the real state first

Read the [project workflow](../../references/project-workflow.md) for the file layout and the approval rules. Then check the saved project before you trust its notes:

```bash
node scripts/check-project.mjs /path/to/writing/<project-id>
```

The script lists each unit with its word count, shows which files are only reserved, and reports checkpoint paths that do not exist. It changes nothing. Without Node, read the files directly and count words (for example `wc -w` on POSIX or `(Get-Content <file> | Measure-Object -Word).Words` in PowerShell).

- A file with `<!-- writer:planned -->` is a reserved name, not a chapter. The highest number is therefore not the last finished unit.
- When notes and manuscript disagree, the manuscript shows what happened. Name the conflict and ask which version the author wants.
- Read the end of the preceding unit itself, not only its recap. The recap loses voice, position and who knows what.

## Do the work

Ask only about a missing decision that changes this unit, one question at a time. Otherwise choose, say what you chose, and mark it as a proposal.

Format, genre, tone and scale are separate choices. Open [format guidance](../../references/formats.md) or [style choices](../../references/styles.md) when the task depends on them. If the author wants to learn, use [beginner coaching](../writer-beginner/SKILL.md). Do not coach someone who asked for a draft.

Fiction keeps the author's voice. Do not run a plain-language or "remove AI phrasing" pass over a manuscript unless the author asks. Fragments, repetition and ornate sentences may be deliberate.

## Save and hand over

- A review changes no file, including the checkpoint.
- New versions go to a new file. Replace a finished text only when the author asks for that.
- Proposed events stay out of the established facts until the author accepts them or they are in the manuscript.
- After saving, update `progress.md` with exact paths, the status of each unit, the next step and open decisions. Run the check again.

Report the saved paths, the measured length, choices you made for the author, and what is still open. One drafted chapter is not a finished book.

## Pi adapter

`/writer` opens the menu. `/writer new book "Title"` sets up a project under `writing/` in the current workspace, `/writer continue` resumes it, `/writer start` and `/writer coach` add guided learning.

Files under `../../` belong to this skill's package. If the skill is installed as a symlink, resolve its real directory before opening `../../references/project-workflow.md`.
