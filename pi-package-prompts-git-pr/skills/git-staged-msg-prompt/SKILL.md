---
name: git-staged-msg-prompt
description: "Deprecated alias of git-staged-msg; use git-staged-msg. Generate short + long conventional commit messages from staged diff and save both files."
argument-hint: "[language: en|de] [scope: auto|never|required]"
disable-model-invocation: true
---

Write two commit messages for the **staged changes only** and save them. Do not commit, stage or unstage anything.

Input is the text after the command, or the request in the invoking message. It may be empty.

- First argument, language: `en` (default) or `de`. The type stays English in both.
- Second argument, scope: `auto` (default) adds a scope when one component clearly owns the change, `never` omits it, `required` always sets one. Scopes are lowercase and match those in `git log`.

## Read the staged diff

```bash
REPO_ROOT="$(git rev-parse --show-toplevel)"
git -C "$REPO_ROOT" diff --cached --stat
git -C "$REPO_ROOT" diff --cached
```

Stop and leave existing message files alone when Git fails or nothing is staged. A file can have staged and unstaged edits, so take its content from this diff, not from the working tree. If the diff contains a credential, stop and name the file without printing the value.

## Write both files

Use absolute paths, because the command may run in a subdirectory. Create the directory if needed.

`$REPO_ROOT/dev/COMMIT/staged-commit-short.txt`

```text
<type>[(<scope>)]: <summary>
```

`$REPO_ROOT/dev/COMMIT/staged-commit-long.txt`

```text
<type>[(<scope>)]: <summary>

- <type>: <change 1>
- <type>: <change 2>
```

- The first line is identical in both files, imperative, without a final period, and at most 72 characters. The blank line matters: without it Git treats the bullets as part of the subject.
- Types: `fix|feat|change|perf|test|chore|refactor|docs|style|build|ci|revert`. The subject's type is the one that explains why the commit exists. A fix with its test and docs is `fix`.
- The subject names the outcome for whoever uses the code. `fix(search): find whole words past the match cap`, not `fix(search): update search.ts`.
- One bullet per meaningful change, also imperative, with the reason when the diff shows it. Do not list files, guess motives or claim that tests passed.
- No code fences or other text in the files.

Check the length with `head -1 "$REPO_ROOT/dev/COMMIT/staged-commit-short.txt" | tr -d '\n' | wc -m`. Reply with the subject and the two paths. If the staged changes serve two unrelated purposes, say so in one sentence.
