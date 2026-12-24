---
name: git-staged-msg-prompt
description: "Deprecated alias of git-staged-msg; use git-staged-msg. Generate short + long conventional commit messages from staged diff and save both files."
argument-hint: "[language: en|de|<lang>] [scope: auto|never|required]"
disable-model-invocation: true
license: MIT
---

Write two commit messages for the **staged changes only** and save them. Do not commit, stage or unstage anything.

Input is the text after the command, or the request in the invoking message. It may be empty.

- First argument, language: `en` (default) or `de` as primary languages, or any other language code/name requested. The Conventional Commit type stays English.
- Second argument, scope: `auto` (default) adds a scope when one component clearly owns the change, `never` omits it, `required` always sets one. Scopes are lowercase and match those in `git log`.

## Read the staged diff

Resolve the repository root and inspect the staged diff (on Windows PowerShell use `$REPO_ROOT = git rev-parse --show-toplevel`):

```bash
REPO_ROOT="$(git rev-parse --show-toplevel)"
git -C "$REPO_ROOT" diff --cached --stat
git -C "$REPO_ROOT" diff --cached
```

Stop and leave existing message files alone when Git fails or nothing is staged. A file can have staged and unstaged edits, so take its content from this diff, not from the working tree. If the diff contains a credential, stop and name the file without printing the value.

## Write or return both messages

Use absolute paths from the repository root, because the command may run in a subdirectory. Save to `$REPO_ROOT/dev/COMMIT/staged-commit-short.txt` and `$REPO_ROOT/dev/COMMIT/staged-commit-long.txt` when `dev/COMMIT/` already exists, is git-ignored, or the user/workflow requested saved files; otherwise return both messages in chat (or ask before creating `dev/COMMIT/` and suggest adding `dev/COMMIT/` to `.gitignore` or `.git/info/exclude`).

`staged-commit-short.txt`

```text
<type>[(<scope>)]: <summary>
```

`staged-commit-long.txt`

```text
<type>[(<scope>)]: <summary>

- <type>: <change 1>
- <type>: <change 2>
```

- The first line is identical in both files, imperative, without a final period, and at most 72 characters. The blank line matters: without it Git treats the bullets as part of the subject.
- Types: match the repository's configured commit types if any; otherwise standard Conventional Commits (`fix|feat|perf|test|chore|refactor|docs|style|build|ci|revert`). The subject's type is the one that explains why the commit exists. A fix with its test and docs is `fix`.
- The subject names the outcome for whoever uses the code. `fix(search): find whole words past the match cap`, not `fix(search): update search.ts`.
- One bullet per meaningful change, also imperative, with the reason when the diff shows it. Do not list files, guess motives or claim that tests passed.
- No code fences or other text in the files.

Verify that the first line is at most 72 characters (for example by counting characters directly, or `head -n 1 ... | tr -d '\n' | wc -m` on POSIX / `(Get-Content ... -First 1).Length` in PowerShell). Reply with the subject and any saved paths. If the staged changes serve two unrelated purposes, say so in one sentence.
