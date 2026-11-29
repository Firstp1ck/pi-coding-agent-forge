# Technical reference: Git and PR prompts for Pi and OMP

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

Reusable prompt templates for commit messages, pull request descriptions, and branch review workflows.

## Commands and output

All seven names are the same in Pi and OMP. Three of them also have a `-prompt` alias that sends the identical template with the same arguments:

| Original command | Alias |
| --- | --- |
| `/pr` | `/git-pr-prompt` |
| `/git-branch-name` | `/git-branch-name-prompt` |
| `/git-staged-msg` | `/git-staged-msg-prompt` |

Use an alias when an extension command with the original name is installed, as described under Configuration.

| Command | Arguments | Requested result |
| --- | --- | --- |
| `/check-pr` | Author, PR branch, or PR URL | Commit walkthrough, critical findings, and suggested fixes in the conversation; no code changes |
| `/git-staged-msg` | Optional language `en` or `de`, then scope `auto`, `never`, or `required` | `dev/COMMIT/staged-commit-short.txt` and `dev/COMMIT/staged-commit-long.txt` at the repository root |
| `/git-branch-name` | None | `dev/COMMIT/staged-branch-name.txt` containing one `type/feature-name` |
| `/pr` | Optional language `en` or `de` | `dev/PR/<current-branch>.md`; no publication |
| `/pr-review-branch` | None | `dev/PR/review-<current-branch>.md`; no code changes |
| `/pr-review-implement` | Optional review file path; otherwise the latest review in `dev/PR/` | Code changes and `dev/PR/review-implementation-summary.md` |
| `/pr-update` | None | Append missing updates to `dev/PR/<current-branch>.md`, preserving existing entries |

Quote a file path containing spaces, for example `/pr-review-implement "dev/PR/review feature.md"`. `/check-pr` receives all supplied arguments. The other commands with arguments use their first or second positional value.

The fixed templates `/git-branch-name` (and its alias), `/pr-review-branch`, and `/pr-update` have no argument placeholders. OMP appends any trailing text to their instructions; Pi ignores it. Invoke these three commands without arguments for matching delivery in both hosts.

## Install

```bash
pi install npm:@firstpick/pi-prompts-git-pr
```

For OMP, link a retained checkout:

```bash
omp plugin link /path/to/npm-packages/pi-package-prompts-git-pr
omp plugin list
```

The link is user-level and available across projects. Keep the checkout at the linked path. Start a fresh OMP session after linking or updating it. A listed link confirms installation; invoke a prompt to confirm that the session discovered it. After moving the checkout, link its new absolute path and restart OMP.

## Configuration

No package settings or environment variables are required. After installation, type `/` in Pi or OMP to find the prompt templates. Your host still needs a configured model provider and permission to use the tools needed for the requested work.

`/git-staged-msg` accepts optional output preferences:

```text
/git-staged-msg [language: en|de] [scope: auto|never|required]
```

`/pr` accepts an optional output language:

```text
/pr [language: en|de]
```

If Guided Git Workflow is installed, its same-named extension commands take precedence over these templates: Pi runs `/pr`, `/git-branch-name`, and `/git-staged-msg` in that extension, and the templates never reach the model. Its `/pr` has a separate native implementation; see its [technical reference](../pi-extension-git-guided-workflow/TECHNICAL.md) for behavior and input limits. Keep both packages installed and use `/git-pr-prompt`, `/git-branch-name-prompt`, or `/git-staged-msg-prompt` when you want this package's template.

This package's `/pr` template defaults to English. It follows the repository's contribution guidance and required PR template. Otherwise, it uses a few short paragraphs without mandatory headings or bullet lists. Small changes usually need no more than 100 to 200 words. Verification notes distinguish actual results from tests that were merely added or not run; relevant risks and limitations stay in the draft.

The PR body is saved to `dev/PR/<current-branch>.md` under the repository root. `/pr` does not publish it and replies with the saved path. Review the draft before posting, including any required AI-assistance disclosure.

`/git-staged-msg` defaults to English with automatic scope selection. It resolves the Git repository root before reading staged changes and always writes its output under the root-level `dev/COMMIT` directory, including when invoked from a nested subdirectory.

## Requirements and privacy

No repository-local extensions, tools, skills, or other prompt packages are required. Git must be available for repository inspection. Reading a hosted PR may also require your agent's usual authenticated Git hosting tools. The package stores no credentials and adds no network service.

The templates contain instructions, not enforcement. Review and draft prompts tell the agent which files it may change, but host permissions govern actual tool access. `/pr-review-implement` explicitly requests edits. Repository content may be sent to your configured provider. Review output before committing, publishing, or sharing it.

## Oh My Pi compatibility

Verified on Linux with OMP 19.2.1 and Pi 1.6.0. All seven commands deliver their complete expanded instructions, including positional arguments, in both hosts. OMP interactive and print invocations were checked. Other host versions and operating systems have not been verified.

These checks establish prompt delivery. They do not establish model compliance, Git correctness, or successful PR operations. No OMP-specific prompt policy is needed. The three `-prompt` aliases were also checked on both hosts with Guided Git Workflow installed in Pi.

## Troubleshooting

- If OMP cannot find a command, check `omp plugin list`, confirm the checkout still exists, and start a fresh session. Do not launch with `--no-extensions`, which suppresses linked prompt discovery in OMP 19.2.1.
- If a command behaves differently, check for a same-named extension command or another prompt bundle. Guided Git Workflow takes precedence where installed, as described above; use the matching `-prompt` alias instead.
- If a review path contains spaces, quote the whole path. For `/git-staged-msg`, supply the language before the scope, for example `/git-staged-msg de never`.
- If Git inspection fails, check that you started in a repository and staged the intended changes. `/git-staged-msg` requires the agent to stop if it cannot resolve the repository root.

For contributor verification and packaging details, see [DEVELOPMENT.md](DEVELOPMENT.md).
