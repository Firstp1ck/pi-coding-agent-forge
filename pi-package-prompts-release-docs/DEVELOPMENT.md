# Development guide: Release and documentation skills

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package structure and host discovery

`skills/` contains seven canonical skills and one generated alias, `summary-prompt`. Each skill folder holds:

- `SKILL.md` — frontmatter (`name`, `description`, optional `argument-hint`, and `disable-model-invocation: true`) followed by the workflow instructions.
- `agents/openai.yaml` — the Codex policy with `policy.allow_implicit_invocation: false`.

`package.json` declares `"pi": {"skills": ["./skills"]}`. There are no runtime dependencies or build step. The npm name still contains `prompts` for continuity with the 0.1.x prompt-template releases, which shipped `commands/*.md`.

## Input contract

Skills do not substitute placeholders. `announce-version`, `release-new`, and `ship` take the text after the command, or the request in the invoking message. The two version skills name it `<version>` and use it, without a leading `v`, at every place the old `$1` appeared. The other four canonical skills have no input field; hosts still deliver trailing text alongside the skill. Do not reintroduce `$ARGUMENTS`, `$@`, `$1`, or `${...}` placeholders.

Preserve the contracts when you edit a skill: the 800-character announcement limits, output paths, headings, the rule that internal work stays out of announcements, and the instructions against invented changes. Keep existing skill names and policies intact when changing host documentation.

## Alias

The alias was added because WebUI registers `/summary` as an extension command and Pi dispatched extension commands before prompt templates. Skills are reached under `/skill:` in Pi and OMP, so that collision no longer applies there. The alias is kept so the existing name keeps working and as a fallback on hosts that start skills with a bare `/<name>`.

`skills/summary-prompt/SKILL.md` is byte-identical to `skills/summary/SKILL.md` except for its `name:` line and its `Deprecated alias of summary; use summary.` description prefix. `scripts/sync-skill-aliases.mjs` owns the map. Edit only `summary`, then run `npm --prefix pi-package-prompts-release-docs run sync:aliases`.

## Contributor verification

Run from the repository root through the host's resource limiter on hosts that provide it:

```bash
npm --prefix pi-package-prompts-release-docs test
npm pack ./pi-package-prompts-release-docs --dry-run --json
git diff --check -- pi-package-prompts-release-docs
```

`npm test` runs `node scripts/sync-skill-aliases.mjs --check`, and `prepack` runs `npm test`. The check fails when:

- the alias is missing or differs from `summary` anywhere other than the `name:` line and the deprecation prefix of its `description:`;
- a skill's frontmatter `name` does not match its folder, or `description` is missing;
- `disable-model-invocation: true` is missing;
- `agents/openai.yaml` differs from the exact Codex policy text;
- a `$ARGUMENTS`, `$@`, `$N`, or `${...}` placeholder remains;
- `package.json` `pi` is not `{"skills":["./skills"]}` or `files` does not include `skills`.

The npm `files` list must ship `skills`, `scripts`, README, TECHNICAL, DEVELOPMENT, and LICENSE. Create an actual archive in disposable scratch and inspect its contents before release:

```bash
package_path="$PWD/pi-package-prompts-release-docs"
pack_dir="$(mktemp -d)"
npm pack "$package_path" --pack-destination "$pack_dir" --json
tar -tzf "$pack_dir"/firstpick-pi-prompts-release-docs-*.tgz
```

Confirm all eight skill folders appear. Also check relative documentation links and balanced Markdown fences. There are no first-party dependency ranges to update.

## Skill delivery verification

On 2026-12-07 on Linux, `release-new 9.9.9` was started in each of Claude Code, Codex, Pi, OMP, and Antigravity. Each produced the path `dev/RELEASES/RELEASE_v9.9.9.md`, which proves the host loaded the skill and passed its input. That run used live hosts rather than isolated homes and does not prove model compliance with the rest of the workflow.

To repeat it, use a throwaway repository and preferably disposable host homes, install or link the package, start `release-new` with an unusual version in each host, and check the resulting path. Do not run skills that commit, publish, or edit a real wiki during verification. When changing a skill body, compare it with the previous Git revision to catch accidental policy changes.

## Compatibility limits

The delivery check covered one skill per host on Linux. Other operating systems, combined-package collisions on hosts that use bare `/<name>` commands, and full model execution of each workflow need their own verification.
