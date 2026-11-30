# Technical reference: Release and documentation prompts

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Requirements and compatibility

You need Pi or Oh My Pi and a configured model provider. Delivery was verified on Linux with Pi 1.6.0 and OMP 19.2.1. Other versions and operating systems were not exercised. This bundle requires no other first-party package, extension, tool, or skill. It has no package settings or environment variables of its own.

Run the agent in the repository you want to document. Git history, the default branch, and previous release tags or markers improve the result. Missing history limits what the agent can establish. The version announcement asks it to state assumptions if prior release data is absent.

## Installation and lifecycle

For Pi, run `pi install npm:@firstpick/pi-prompts-release-docs`, then start a fresh session. Pi manages the installed package and contributes its prompt templates to slash-command completion.

For OMP 19.2.1, obtain a local checkout and run:

```bash
omp plugin link /absolute/path/to/npm-packages/pi-package-prompts-release-docs
omp plugin list
```

The link is user-level, even with `--scope project` on this OMP version. It uses OMP's plugin storage under your home directory. Keep the checkout available at the linked absolute path. Start a fresh session after linking or updating it. A successful list entry confirms the link; invoke `/summary` to confirm the prompt reaches the agent.

The documented OMP route uses a checkout; the Pi npm installation command is not an OMP installation command. Before moving or deleting the checkout, remove its link using OMP's plugin manager. To roll back, restore the desired package revision in the checkout and start a fresh session. Keep any generated project documents under version control so you can inspect or revert them separately.

## Command reference

The command names are identical on both verified hosts. `/summary-prompt` is an alias that sends the identical `/summary` template.

| Command | Arguments | Requested result |
| --- | --- | --- |
| `/announce-branch` | None | Compare against the default branch, group meaningful changes, and save an announcement of at most 800 characters to `dev/ANNOUNCEMENTS/branch_announcement_content.md`. |
| `/announce-version <version>` | First positional argument | Compare against the previous release and save an announcement of at most 800 characters to `dev/ANNOUNCEMENTS/version_announcement_content.md`. |
| `/readme-update` | None | Update `README.md` from user-relevant branch changes while preserving its structure and style. |
| `/release-new <version>` | First positional argument | Save notes to `dev/RELEASES/RELEASE_v<version>.md`, covering highlights, full changes, and any breaking changes or upgrade notes. |
| `/ship [change/context]` | All supplied arguments | Verify checks and draft release notes, conventional commit messages, deployment risks, and rollback notes. |
| `/summary` | None | Summarize recent commits and changed files, their impact, risks, and follow-ups. |
| `/summary-prompt` | None | The same template as `/summary`, under a name no extension claims. |
| `/update-wiki` | None | Update existing wiki Markdown sections and summarize the pages or sections touched. |

These are instructions to the agent. File creation, check execution, and correctness depend on the agent and its permissions. `/ship` asks for commit message drafts; it does not instruct the agent to commit or publish.

## Arguments

Use a single version token such as `/release-new 1.2.0`. The two version commands use only the first positional argument. Both tested hosts treat a quoted multiword value as one argument, for example `/announce-version "1.2.0 release candidate"`. Additional positional arguments do not enter those templates. A missing version expands to an empty value, so provide one before requesting a real release document. For release notes, choose a version suitable for a filename.

`/ship "documentation updates" scope=release` passes the joined context `documentation updates scope=release`. Quotes group words and are removed during expansion. With no arguments, the context is empty.

The four commands with no argument field have different trailing-argument behavior. In OMP 19.2.1, `/summary extra context` appends `extra context` after the fixed prompt. Pi 1.6.0 keeps the fixed body and ignores those words. This also applies to `/summary-prompt`, `/announce-branch`, `/readme-update`, and `/update-wiki`. Use these four without arguments for the same prompt on both hosts.

## Security and privacy

The bundle contains static prompts and has no credentials, network client, or background service. Your agent and model provider can receive repository content while carrying out a prompt. Apply your provider's privacy settings and your repository's rules before sharing sensitive material.

Announcement and release prompts ask for factual changes, and documentation prompts ask to preserve existing structure. These instructions are not enforcement barriers. Review generated files, verification claims, and any proposed publication. No command in this bundle authorizes bypassing project approvals.

## Troubleshooting

- If commands are missing, verify the installation or `omp plugin list`, keep the linked checkout accessible, and start a fresh session.
- OMP's `--no-extensions` option also suppresses linked prompt discovery. Omit it when using this package.
- If a command reaches an unexpected built-in or another package, inspect your installed command names. Pi runs an extension command before a prompt template with the same name. The WebUI package (`@firstpick/pi-package-webui`) registers `/summary`, so with WebUI installed use `/summary-prompt`; you do not need to remove either package. All seven original names reached these templates in both tested hosts and modes with this package linked alone, and `/summary-prompt` also reached it next to WebUI.
- If a version is missing in output or a target path, pass it as the first argument.
- If trailing context disappears in Pi, use the documented command arguments. Commands without placeholders retain their fixed body there.
- If release comparisons are incomplete, fetch the relevant history or provide the missing prior release reference to the agent.

Implementation and contributor verification belong in [DEVELOPMENT.md](DEVELOPMENT.md).
