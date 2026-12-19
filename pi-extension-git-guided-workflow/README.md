# Guided Git workflow for Pi

Use native Pi commands to generate Git text safely, or start a careful commit-and-push flow in Pi's terminal interface or a compatible WebUI.

> **OMP 19.2.1:** Guided Git generation is unsupported on OMP 19.2.1 because extensions cannot obtain the session’s allowed model choices. See [compatibility details](TECHNICAL.md#omp-1921-compatibility).

## What you can do

- Generate commit messages and branch names from staged changes with `/git-staged-msg` and `/git-branch-name`.
- Write a pull-request description with `/pr` and review the saved draft before posting it.
- Initialize, stage, commit, and push through a guided terminal flow, or publish a no-remote repository.
- Save generation and workflow defaults with `/git-guided-workflow-setup`.
- Start Guided Git in a compatible WebUI with the same workflow command.

## Install

Requires Pi 0.86.0 or newer.

```bash
pi install npm:@firstpick/pi-extension-git-guided-workflow
```

Restart Pi and any connected WebUI tabs after installation.

## How to use it

Open Pi inside the repository you want to work with. To use the guided flow, run:

```text
/git-guided-workflow
```

In Pi's native terminal interface:

1. Choose a direct entry. A directory outside Git can be initialized on `main`; an existing repository is never renamed.
2. Keep the current index or choose **Stage all changes**, which stages everything immediately. When only staged changes exist, this step is skipped. When there is nothing to commit but your branch has commits that aren't on the remote yet, or no remote exists, the workflow goes straight to Push. Starter files are created and staged only when you select them.
3. Write a message, generate candidates, explicitly reuse `dev/COMMIT/` files, or choose the one-file default when it is safe. Choosing a message goes straight to the commit review. The generated long candidate starts with the short summary, followed by `feat:`, `fix:`, and other relevant change bullets.
4. Review the exact message and staged summary, then choose **Commit staged changes**. Pi posts a short note in the main window with the new commit's short ID, subject, branch, and size.
5. Review the shown destination, then choose **Continue and push** to push the exact commit. It never force-pushes and never retries automatically. After a successful push, Pi posts a note naming the remote branch, how many new commits it received, and the pushed commit. When no remote exists, you may explicitly select Public or Private and publish once through system `gh`.

Run `/git-guided-workflow-setup` to edit native-only defaults in a bordered popup with its own background. Press `Ctrl+S` to save or Escape to cancel. Saving does not switch Pi's active model or reasoning effort. Until setup is saved, generation uses the active model and manual entry remains available.

In a compatible WebUI, the same command asks that WebUI to open its Guided Git workflow for the originating tab. The browser keeps its staging, isolated generation profile, artifact checks, commit, push, and optional pull-request controls. The saved generation model runs independently without changing the tab's active model or reasoning effort.

You can also generate artifacts directly:

```text
/git-staged-msg en auto
/git-branch-name
/pr en
```

The commands write under `dev/COMMIT/` and `dev/PR/`; they do not stage, commit, switch branches, push, or create a pull request.

Run `/pr` on your feature branch and review the saved draft before posting it. It explains why the change is needed and what changed in a few plain paragraphs, without mandatory report headings. A repository PR template can supply the structure instead. Verification is marked as not supplied because this command does not run checks or read your conversation. If the draft still claims checks ran, `/pr` makes one correction request using the same evidence, without repeating chunk analysis.

## Before you start

This extension runs Git with your user permissions. Review staged changes and displayed destinations carefully. The guided TUI never force-pushes, but a normal push still changes a remote repository.

Set up Git authentication before pushing. Guided Git uses your normal Git credential helpers, but cannot accept a username, password, or token through a terminal prompt. If authentication fails, follow the [push authentication recovery steps](TECHNICAL.md#push-cannot-read-a-username-or-password) before using direct Push entry to send your existing commit.

Manual, reused, and deterministic messages never need a model. Model generation sends the required complete, bounded Git or repository context directly to the selected model provider only after you select generation or invoke a generation command. Direct commands use the active Pi model. Native and browser setup profiles run independently without changing the parent session's model or reasoning effort. If native setup includes a fallback, the overlay identifies both providers and warns that one eligible provider failure will resend the same evidence once. Cancellation, invalid output, invalid settings, repository drift, Git errors, and artifact errors never trigger fallback. That content may contain private code, commit text, filenames, or a pull-request template. Do not generate unless sharing that content with the selected provider is acceptable.

Commit and PR generation can use several model requests for larger changes, which can take longer and cost more. Both report the request count before analysis starts and refuse context above 16 MiB rather than silently truncating it. Commit generation can add one correction or presentation rewrite; review any warning before using the result.

See [generation limits and privacy](TECHNICAL.md#native-generation-and-privacy) for chunk sizes, request bounds, fallback behavior, and cancellation, and [output guidance](TECHNICAL.md#generated-output-guidance-and-checks) for formatting and validation.

Git hooks and signing remain enabled for guided commits. Hooks can change the worktree or index while a commit is being created. Generated files are labeled as unverified for the current index until you select and review one. Push and GitHub publication can have uncertain outcomes; the workflow will not retry or clean them up automatically.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, limits, WebUI compatibility, safety, and troubleshooting. Contributors can use [DEVELOPMENT.md](DEVELOPMENT.md).

## Related packages

[Manual Git review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-aur-review/README.md) · [Git and PR skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-git-pr/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
