---
name: pr-update
description: "Merge latest branch changes into existing PR draft without removing prior content."
disable-model-invocation: true
---

Read the existing local draft at `dev/PR/<current-branch>.md`. Compare it with the combined diff against the intended PR base (default branch if unknown). Use recent commits to find what changed since the draft.

Preserve the author's text and append only missing information under the relevant existing heading or paragraph. Describe the final behavior. If a later commit reversed an earlier claim or a new run superseded a result, append a correction beside the original entry that makes clear which result belongs to the current head. Carry forward older evidence with its original revision or context.

Use the target repo's template and the `pr-writing` skill when available. Keep the attribution footer last. Save the local draft and briefly report what you added. If the draft is already current, say so.
