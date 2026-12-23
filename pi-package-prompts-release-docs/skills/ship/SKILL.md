---
name: ship
description: "Prepare a change for shipping with verification, release notes, commits, and risks."
argument-hint: "[change/context]"
disable-model-invocation: true
license: MIT
---

Tell the user if this change is ready to ship, and prepare the texts for it. Do not commit, tag, push, publish or deploy. Input is optional context after the command. Without it, use the current branch with its uncommitted work.

Read the project's release and contribution rules first. They decide the required checks, the commit style and the format of the notes.

Lead with one line: **Ready**, **Ready with open points** or **Not ready**, and the reason. Then:

- **Verification:** each required check with its command and result, marked passed, failed or not run. Reuse an earlier result only if nothing relevant changed since. Do not weaken a check to make it pass. Any failed required check means Not ready. Also look for what checks do not catch: debug code, secrets, unrelated files, missing migrations, version numbers that disagree.
- **Release notes:** what users can do now or what works again, in a few short bullets. If nothing changes for them, say so.
- **Commit message(s):** in the repository's convention, otherwise as Conventional Commits, with the outcome in the subject and the reason in the body. If the work contains independent changes, propose the split with the files for each commit.
- **Risks & rollback:** what can go wrong for whom, how it would be noticed, and the exact way back. Say clearly if there is no way back, for example after a data migration or a published package. Leave out risks that apply to every release.

End with the next step that needs the user's approval.
