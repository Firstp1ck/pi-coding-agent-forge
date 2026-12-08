# Development guide: Tech Deep Dive

> Deprecated: the skill content moved to `pi-skill-research-orchestration/skills/research-orchestration/references/TECH-SELECTION.md`. The files stay in the repository for existing installs; do not add features here.

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contract

`package.json` retains Pi discovery through `pi.skills: ["./skills"]`. OMP 19.2.1 falls back to that manifest when there is no `omp` object. No separate entry point or runtime adapter is needed.

The only runtime resource is `skills/tech-deep-dive/SKILL.md`, with frontmatter name `tech-deep-dive` and OMP URI `skill://tech-deep-dive`. Preserve its complete bytes and `LICENSE` when changing delivery documentation. The instructions retain source floors, criteria scoring, the evaluation process, uncertainty disclosure, and runtime-dependent optional delegation. Loading them does not authorize operational actions or override host permissions.

The npm archive must contain exactly six files: `package.json`, `README.md`, `TECHNICAL.md`, `DEVELOPMENT.md`, `LICENSE`, and the skill file. There are no dependencies, executable helpers, supporting references, or package test suite. Do not add tests that merely repeat unchanged instruction text.

## Verify a delivery change

Use the host build launcher for every install, host fixture, packaging, check, and headless-rendering process. Run fixtures with an allowlisted private environment, isolated HOME/XDG/agent directories and unrelated project directories on NVMe scratch. Disable implicit local providers, omit inherited auth variables, and set `PYTHONDONTWRITEBYTECODE=1`. Do not use live agent state or send a model prompt.

1. Record baseline hashes for the skill and license before editing. Compare the final source and archive with that baseline.
2. With installed OMP 19.2.1, link the source package from one private project using `omp plugin link /absolute/package`. Verify the user-level symlink points to it and neither project receives local installation state.
3. From each of two unrelated private projects, run a fresh `omp read skill://tech-deep-dive` process. Compare the complete delivered instruction bytes with the baseline and separately assert important passages covering source minimums, source shortfalls, criteria scoring, and evidence gathering. Keep stdout, stderr, commands, environment, cwd, and exit status.
4. Install the source into isolated Pi 1.6.0 state with `pi install /absolute/package`. In RPC mode, request `get_commands` and confirm `skill:tech-deep-dive` appears. Do not send a research prompt.
5. Run final-version dry-run and real `npm pack --json --ignore-scripts /absolute/package` operations outside the checkout. Add `--dry-run` for the first operation. Inspect against the independent six-file list above and compare every archive member byte-for-byte with source. Reject caches or unexpected members.
6. Extract the final archive and repeat OMP linking and complete instruction delivery from both projects, then Pi installation and RPC discovery in fresh private state.
7. Capture real archived-package OMP output through a PTY, retain raw terminal bytes, and render through pinned xterm.js 6.0.0 with headless Chromium. Inspect and show enough frames to cover the long body. Record source, archive, and artifact hashes; retain failed attempts.
8. Check guide links, balanced fences, whitespace, the published install name, dependency absence, and the final diff. Run `git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'` through the launcher.

This establishes local discovery, delivery, preservation, and archive contents. It does not establish registry installation, model compliance, research quality, a technology recommendation, or broader package readiness. Independent review remains a separate gate.
