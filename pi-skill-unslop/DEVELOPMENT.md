# Development guide: Unslop

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `unslop` skill to Pi's skill library and OMP's linked skill catalog.
- Bundles a single file, `skills/unslop/SKILL.md`. There are no scripts, references, fixtures, or assets.
- The source attribution is in the README and technical reference. The skill file has no trailing `Source` section.
- OMP falls back to the existing `pi.skills` manifest field. No separate `omp` manifest or runtime adapter is needed.
- The archive includes the skill, README, advanced reference, contributor guide, and license. It adds no tools and performs no automatic file modifications.

## Frontmatter divergence from upstream

Upstream uses `description: Cut AI tells from any writing. Must always apply.` This package replaces it with a longer description that names the artifacts agents should apply it to, because Pi matches skills on description text and the four-word upstream version rarely triggers. The `license` and `compatibility` fields follow the convention in `pi-skill-project-readme`.

Preserve the approved body below the frontmatter during compatibility work. Review upstream changes separately rather than changing writing policy as part of a host port.

## Syncing with upstream

```bash
curl -fsSL https://raw.githubusercontent.com/cursor/plugins/main/pstack/skills/unslop/SKILL.md \
  | diff - skills/unslop/SKILL.md
```

The frontmatter differs locally. Inspect any body differences against the approved package revision before deciding to port an upstream change.

Bump the patch version for a sync that only touches wording. Bump the minor version when upstream adds or removes a numbered pattern, since that changes what the skill does.

## Local host verification

There is no package test suite, helper, reference, or fixture. Delivery verification requires no model inference or real prose-file edits.

In a disposable user configuration and workspace, link the package and read it with installed OMP 19.2.1:

```bash
omp plugin link /absolute/path/to/pi-skill-unslop
omp read skill://unslop
```

Keep the linked checkout available. The link is user-level across projects, including when OMP 19.2.1 receives `--scope project`. Start a fresh session after linking or updating. Repeat the read from a second workspace with the same isolated user configuration to check that scope. Compare the complete delivered body with `skills/unslop/SKILL.md`, including pattern 13's punctuation rule and pattern 27's instruction to state concrete facts. These checks do not establish model compliance or prose quality.

For Pi 1.6.0, install the absolute local package path into a disposable configuration, then start `pi --mode rpc --no-session`. Send `{"type":"get_commands"}` and confirm the response includes `skill:unslop` with the packaged skill path. Stop the process without submitting a prompt. Preserve the existing `pi.skills` field and skill bytes.

On hosts with `t3-build`, run all verification, install, packaging, and headless rendering commands through it before an allowlisted private environment. Use disposable HOME, XDG, agent, and workspace directories on NVMe scratch. Disable implicit local providers and keep inherited credentials out. Never use live configuration, sessions, history, or memory for these checks.

## Archive and documentation checks

From the package directory, use a disposable output directory:

```bash
npm pack --dry-run --json
npm pack --json --pack-destination /absolute/path/to/disposable-output
```

Compare the dry-run member list with the actual tar archive. Extract it outside the checkout and compare every shipped file with source, including the complete skill and license. Repeat OMP linking and full-body delivery from both workspaces using a fresh private user configuration pointed at the extracted package. Repeat Pi command discovery from the archive as well.

Run Markdown whitespace checks, check local links and balanced fences, and confirm both guides ship. Capture genuine OMP PTY output and inspect headless terminal screenshots. Retain exact commands, allowlisted environment, stdout/stderr, exit codes, original policy hashes, and source/archive/artifact hashes, including failed attempts. There is no source or archive suite to run in this package.
