# Technical reference: Git and PR skills

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

Reusable Agent Skills for commit messages, pull request descriptions, and branch review workflows.

## Starting a skill

Every skill is user-started only. Pi, OMP, Claude Code, and Antigravity honor the skill's `disable-model-invocation: true` setting, and Codex reads the skill's policy file that turns off implicit invocation. The agent does not start these workflows on its own because a task resembles one.

| Host | Form |
| --- | --- |
| Pi and OMP | `/skill:<name> [input]` |
| Claude Code | `/<name> [input]` |
| Codex | `$<name> [input]` |
| Antigravity | `/<name> [input]` |

The skill reads its input from the text after the command, or from the request in the message that started it. The examples below use the Pi form.

## Skills and output

| Skill | Input | Requested result |
| --- | --- | --- |
| `check-pr` | Author, PR branch, or PR URL | A verdict, commit walkthrough, critical findings, and suggested fixes in the conversation; no code changes |
| `git-staged-msg` | Optional language `en` or `de`, then scope `auto`, `never`, or `required` | `dev/COMMIT/staged-commit-short.txt` and `dev/COMMIT/staged-commit-long.txt` at the repository root |
| `git-branch-name` | None | `dev/COMMIT/staged-branch-name.txt` containing one `type/feature-name` |
| `pr` | Optional language `en` or `de` | `dev/PR/<branch>.md` and a proposed title in the reply; no publication |
| `pr-review-branch` | None | `dev/PR/review-<branch>.md` with the reviewed commit and an ID per finding; no code changes |
| `pr-review-implement` | Optional review file path; otherwise the review of the current branch | Code changes and `dev/PR/review-implementation-summary.md` with a decision of `apply`, `reject`, or `open` per suggestion |
| `pr-update` | None | Append missing updates to `dev/PR/<branch>.md`, preserving existing entries. Stops when there is no draft |

File names under `dev/PR/` use the branch as one encoded name, so `feat/example` becomes `dev/PR/feat%2Fexample.md`. Guided Git Workflow and the Web UI use the same name. `pr-update` also finds older drafts saved as `dev/PR/feat/example.md`.

`check-pr`, `git-staged-msg`, and `pr` read whitespace-separated arguments in order and keep quoted phrases together. Quote a file path containing spaces, for example `/skill:pr-review-implement "dev/PR/review feature.md"`. Text you add after a skill without an input field still reaches the agent as extra context.

Three skills also have a deprecated `-prompt` alias with identical instructions and input:

| Skill | Alias |
| --- | --- |
| `pr` | `git-pr-prompt` |
| `git-branch-name` | `git-branch-name-prompt` |
| `git-staged-msg` | `git-staged-msg-prompt` |

The aliases keep the names from earlier releases working. They are deprecated: each alias description starts with "Deprecated alias of <name>; use <name>." Use the canonical name, and fall back to an alias only on a host where another command already claims the original name.

## Install

Pi:

```bash
pi install npm:@firstpick/pi-prompts-git-pr
```

OMP, with a retained checkout:

```bash
omp plugin link /path/to/npm-packages/pi-package-prompts-git-pr
omp plugin list
```

The OMP link is user-level and available across projects. Keep the checkout at the linked path. Start a fresh OMP session after linking or updating it. A listed link confirms installation; start a skill to confirm that the session discovered it. After moving the checkout, link its new absolute path and restart OMP.

### Install on other hosts

Claude Code, Codex, and Antigravity load skills from a user skills directory. Link or copy each `skills/<name>` folder you want into that directory, for example `~/.claude/skills/pr` for Claude Code or `~/.codex/skills/pr` for Codex. Keep the whole folder, including `agents/openai.yaml`, which keeps Codex from starting the skill on its own. Start a new session afterwards.

A link follows updates to your checkout or installed package. A copy stays at the version you copied until you replace it.

## Configuration

No package settings or environment variables are required. Your host still needs a configured model provider and permission to use the tools needed for the requested work.

`git-staged-msg` accepts optional output preferences:

```text
/skill:git-staged-msg [language: en|de] [scope: auto|never|required]
```

`pr` accepts an optional output language:

```text
/skill:pr [language: en|de]
```

This package's `pr` skill defaults to English. It follows the repository's contribution guidance and required PR template. Otherwise, it uses a few short paragraphs without mandatory headings or bullet lists. Small changes usually need no more than 100 to 200 words. Verification notes distinguish actual results from tests that were merely added or not run; relevant risks and limitations stay in the draft.

The PR body is saved to `dev/PR/<branch>.md` under the repository root. `pr` does not publish it. It replies with the saved path, a proposed title, and claims that still need evidence. Review the draft before posting, including any required AI-assistance disclosure.

`git-staged-msg` defaults to English with automatic scope selection. It resolves the Git repository root before reading staged changes and always writes its output under the root-level `dev/COMMIT` directory, including when started from a nested subdirectory. With nothing staged, it stops and leaves existing message files unchanged.

## Guided Git Workflow

Guided Git Workflow registers its own `/pr`, `/git-branch-name`, and `/git-staged-msg` extension commands in Pi. Its `/pr` has a separate native implementation; see its [technical reference](../pi-extension-git-guided-workflow/TECHNICAL.md) for behavior and input limits. Because this package's skills are reached under `/skill:` in Pi, `/skill:pr` and the extension's `/pr` no longer collide. Keep both packages installed and choose the one you want.

## Upgrading from 0.1.8 or earlier

Versions before 0.1.9 shipped prompt templates instead of skills.

- In Pi and OMP, `/pr ...` becomes `/skill:pr ...`, and `/git-pr-prompt ...` becomes `/skill:git-pr-prompt ...`. The same applies to every other name.
- Claude Code, Codex, and Antigravity users who copied the old prompt files should remove them and install the skill folders as described above.
- Input after the command now reaches the skill on every host. Before, the prompts only worked reliably when typed alone in Claude Code, Codex, and Antigravity, and Pi dropped trailing text after `/git-branch-name`, `/pr-review-branch`, and `/pr-update`.

## Requirements and privacy

No repository-local extensions, tools, skills, or other packages are required. Git must be available for repository inspection. Reading a hosted PR may also require your agent's usual authenticated Git hosting tools. The package stores no credentials and adds no network service.

The skills contain instructions, not enforcement. Review and draft skills tell the agent which files it may change, but host permissions govern actual tool access. `pr-review-implement` explicitly requests edits. Repository content may be sent to your configured provider. Review output before committing, publishing, or sharing it.

## Compatibility

Skill delivery was checked on Linux on 2026-12-07 by starting one skill with an argument in each of Pi, OMP, Claude Code, Codex, and Antigravity. That check used the release-notes skill from the sibling release-docs package, which has the same format as these skills. It shows that each host loads a skill and passes its input. It does not establish model compliance, Git correctness, or successful PR operations. Other operating systems were not checked.

## Troubleshooting

- In Pi, if `/skill:<name>` is blocked or missing, open `/skills` from the Setup Skills extension and enable the skill there. Pi blocks skills that this selection excludes.
- If OMP cannot find a skill, check `omp plugin list`, confirm the checkout still exists, and start a fresh session. Do not launch with `--no-extensions`.
- In Claude Code, Codex, or Antigravity, check that the skill folder sits directly in the host's skills directory and contains `SKILL.md`. If another command claims a name, use the matching `-prompt` alias.
- If a review path contains spaces, quote the whole path. For `git-staged-msg`, supply the language before the scope, for example `/skill:git-staged-msg de never`.
- If Git inspection fails, check that you started in a repository and staged the intended changes. `git-staged-msg` requires the agent to stop if it cannot resolve the repository root.
- If the agent never starts one of these workflows by itself, that is intended. Start it with the command for your host.

For contributor verification and packaging details, see [DEVELOPMENT.md](DEVELOPMENT.md).
