---
name: git-branch-name-prompt
description: "Deprecated alias of git-branch-name; use git-branch-name. Generate a PR branch name from staged changes and generated commit messages."
disable-model-invocation: true
---

Write one branch name for the staged work and save it. Do not create or switch a branch.

```bash
REPO_ROOT="$(git rev-parse --show-toplevel)"
git -C "$REPO_ROOT" diff --cached
```

The staged diff decides. `$REPO_ROOT/dev/COMMIT/staged-commit-short.txt` and `staged-commit-long.txt` can help with the wording, but they may describe an earlier commit, so ignore them when they do not match the diff. If nothing is staged, stop and leave an existing name file alone.

Save exactly one line to `$REPO_ROOT/dev/COMMIT/staged-branch-name.txt`, creating the directory if needed:

```text
<type>/<two-to-five-words>
```

- Type: `fix|feat|change|perf|test|chore|refactor|docs|style|build|ci|revert`, the same as the commit message for this work.
- Lowercase ASCII letters, digits and single hyphens after the slash, two to five words. Other tools reject anything else.
- Name the outcome or the feature, such as `fix/draft-lost-on-reload`, not the file that changed.

Check it before you save: `git check-ref-format --branch NAME`. If a branch with that name exists (`git branch -a --list "*NAME"`), choose a more specific one. Reply with the name.
