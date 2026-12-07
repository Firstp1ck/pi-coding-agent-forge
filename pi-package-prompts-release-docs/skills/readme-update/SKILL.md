---
name: readme-update
description: "Update README with meaningful branch changes while preserving structure and tone."
disable-model-invocation: true
---

Update `README.md` based on the current branch changes.

Process:
1. Detect the default branch (`main`, `master`, or upstream default) and identify user-relevant changes against it.
2. Insert updates into existing sections where they naturally belong.
3. Keep wording clear, short, and user-facing.

Rules:
- No dedicated new section for minor changes.
- Preserve README structure/style unless change requires adjustment.
- Do not add unverified claims.

Output:
- Save directly to `README.md`
- Ensure resulting README reads naturally end-to-end
