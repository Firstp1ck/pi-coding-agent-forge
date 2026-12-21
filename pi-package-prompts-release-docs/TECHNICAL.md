# Technical reference: Release and documentation skills

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

You need Pi, OMP, Claude Code, Codex, or Antigravity with a configured model provider. This bundle requires no other first-party package, extension, tool, or skill. It has no package settings or environment variables of its own.

Skill delivery was checked on Linux on 2026-12-07. In each of the five hosts, `release-new 9.9.9` produced the path `dev/RELEASES/RELEASE_v9.9.9.md`, which shows that the host loaded the skill and passed its input. That check does not show that a model follows every instruction. Other operating systems were not checked.

Run the agent in the repository you want to document. Git history, the default branch, and previous release tags or markers improve the result. Missing history limits what the agent can establish. The version announcement asks it to state assumptions about the previous release in its reply.

## Starting a skill

Every skill is user-started only. Pi, OMP, Claude Code, and Antigravity honor the skill's `disable-model-invocation: true` setting, and Codex reads the skill's policy file that turns off implicit invocation. The agent does not start these workflows on its own because a task resembles one.

| Host | Form |
| --- | --- |
| Pi and OMP | `/skill:<name> [input]` |
| Claude Code | `/<name> [input]` |
| Codex | `$<name> [input]` |
| Antigravity | `/<name> [input]` |

The skill reads its input from the text after the command, or from the request in the message that started it. The examples below use the Pi form.

## Installation and lifecycle

For Pi, run `pi install npm:@firstpick/pi-prompts-release-docs`, then start a fresh session. Pi manages the installed package and lists its skills under `/skill:`.

For OMP, obtain a local checkout and run:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-package-prompts-release-docs
omp plugin list
```

The link is user-level, even with `--scope project`. It uses OMP's plugin storage under your home directory. Keep the checkout available at the linked absolute path. Start a fresh session after linking or updating it. A successful list entry confirms the link; start `/skill:summary` to confirm the skill reaches the agent.

The documented OMP route uses a checkout; the Pi npm installation command is not an OMP installation command. Before moving or deleting the checkout, remove its link using OMP's plugin manager. To roll back, restore the desired package revision in the checkout and start a fresh session. Keep any generated project documents under version control so you can inspect or revert them separately.

### Install on other hosts

Claude Code, Codex, and Antigravity load skills from a user skills directory. Link or copy each `skills/<name>` folder you want into that directory, for example `~/.claude/skills/release-new` for Claude Code or `~/.codex/skills/release-new` for Codex. Keep the whole folder, including `agents/openai.yaml`, which keeps Codex from starting the skill on its own. Start a new session afterwards.

A link follows updates to your checkout or installed package. A copy stays at the version you copied until you replace it.

## Skill reference

`summary-prompt` is an alias with the same instructions as `summary`.

| Skill | Input | Requested result |
| --- | --- | --- |
| `announce-branch` | None | Compare against the default branch, group meaningful changes, and save an announcement of at most 800 characters to `dev/ANNOUNCEMENTS/branch_announcement_content.md`. |
| `announce-version <version>` | Version | Compare against the previous release and save an announcement of at most 800 characters to `dev/ANNOUNCEMENTS/version_announcement_content.md`. |
| `readme-update` | None | Update `README.md` from user-relevant branch changes while preserving its structure and style. |
| `release-new <version>` | Version | Save notes to `dev/RELEASES/RELEASE_v<version>.md`, covering highlights, full changes, and any breaking changes or upgrade notes. The language and format of your existing notes take precedence. Notes of a published release stay unchanged unless you ask for that. |
| `ship [change/context]` | Optional context | Say whether the change is ready, with check results, draft release notes and commit messages, risks, and the way back. |
| `summary` | None | Summarize recent commits and changed files, their impact, risks, and follow-ups. |
| `summary-prompt` | None | The same skill as `summary`, under its older alias name. |
| `update-wiki` | None | Update existing wiki Markdown sections in local files and summarize the pages or sections touched. It does not push the wiki. |

These are instructions to the agent. File creation, check execution, and correctness depend on the agent and its permissions. `ship` asks for commit message drafts; it does not instruct the agent to commit or publish.

## Input

Use a single version token such as `/skill:release-new 1.2.0`. The skills use the version without a leading `v`, so `1.2.0` produces `dev/RELEASES/RELEASE_v1.2.0.md`. Without a version, the skill tells the agent to ask for one. For release notes, choose a version suitable for a filename.

`/skill:ship documentation updates for the release` passes the whole text as context. With no input, the context is empty.

`announce-branch`, `readme-update`, `summary`, `summary-prompt`, and `update-wiki` have no input field. Text you add after them still reaches the agent as extra context on every host.

## Upgrading from 0.1.6 or earlier

Versions before 0.1.7 shipped prompt templates instead of skills.

- In Pi and OMP, `/release-new 1.2.0` becomes `/skill:release-new 1.2.0`, and `/summary-prompt` becomes `/skill:summary-prompt`. The same applies to every other name.
- Claude Code, Codex, and Antigravity users who copied the old prompt files should remove them and install the skill folders as described above.
- Input after the command now reaches the skill on every host. Before, the prompts only worked reliably when typed alone in Claude Code, Codex, and Antigravity, and Pi ignored trailing text after the five skills without an input field.

## Security and privacy

The bundle contains static instructions and has no credentials, network client, or background service. Your agent and model provider can receive repository content while carrying out a skill. Apply your provider's privacy settings and your repository's rules before sharing sensitive material.

Announcement and release skills ask for factual changes, and documentation skills ask to preserve existing structure. These instructions are not enforcement barriers. Review generated files, verification claims, and any proposed publication. No skill in this bundle authorizes bypassing project approvals.

## Troubleshooting

- In Pi, if `/skill:<name>` is blocked or missing, open `/skills` from the Setup Skills extension and enable the skill there. Pi blocks skills that this selection excludes.
- If skills are missing, verify the installation or `omp plugin list`, keep the linked checkout accessible, and start a fresh session. OMP's `--no-extensions` option also suppresses linked discovery; omit it when using this package.
- In Claude Code, Codex, or Antigravity, check that the skill folder sits directly in the host's skills directory and contains `SKILL.md`.
- The WebUI package (`@firstpick/pi-package-webui`) registers its own `/summary` command in Pi. It no longer collides with `/skill:summary`. On a host that starts skills with a bare `/<name>`, use `summary-prompt` if another command claims `summary`.
- If a version is missing in output or a target path, pass it as the input, for example `/skill:release-new 1.2.0`.
- If release comparisons are incomplete, fetch the relevant history or provide the missing prior release reference to the agent.
- If the agent never starts one of these workflows by itself, that is intended. Start it with the command for your host.

Implementation and contributor verification belong in [DEVELOPMENT.md](DEVELOPMENT.md).
