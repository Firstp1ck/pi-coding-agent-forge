---
name: git-branch-name-prompt
description: "Deprecated alias of git-branch-name; use git-branch-name. Generate a PR branch name from staged changes and generated commit messages."
disable-model-invocation: true
license: MIT
---

Write one branch name for the staged work. Do not create or switch a branch.

Resolve the repository root and inspect the staged diff (on Windows PowerShell use `$REPO_ROOT = git rev-parse --show-toplevel`):

```bash
REPO_ROOT="$(git rev-parse --show-toplevel)"
git -C "$REPO_ROOT" diff --cached
```

The staged diff decides. Existing commit-message drafts at `$REPO_ROOT/dev/COMMIT/staged-commit-short.txt` and `staged-commit-long.txt` can help with the wording, but they may describe an earlier commit, so ignore them when they do not match the diff. If nothing is staged, stop and leave any existing name file alone.

Format — exactly one line:

```text
<type>/<two-to-five-words>
```

- Type: use the repository's configured commit types if any; otherwise `fix|feat|perf|test|chore|refactor|docs|style|build|ci|revert`, matching the commit message for this work.
- Lowercase ASCII letters, digits and single hyphens after the slash, two to five words (so standard Git ref checks and branch automation accept it).
- Name the outcome or the feature, such as `fix/draft-lost-on-reload`, not the file that changed.

Check it before saving: `git check-ref-format --branch NAME`. Check for exact branch collisions (`git show-ref --verify --quiet refs/heads/NAME` or `git branch -a --list NAME "*/NAME"`); if one exists, choose a more specific name.

Save to `$REPO_ROOT/dev/COMMIT/staged-branch-name.txt` if `dev/COMMIT/` already exists, is git-ignored, or the user/workflow requested a saved file; otherwise reply with the branch name (and suggest adding `dev/COMMIT/` to `.gitignore` or `.git/info/exclude` if the user wants draft files saved locally).
