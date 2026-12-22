# Development guide: Refactoring Advisor

> Deprecated: the skill body moved to `pi-skill-code-quality/skills/code-quality/references/refactoring.md`. The files stay in the repository for existing installs; do not add features here.

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `refactoring-advisor` skill to Pi and OMP's skill libraries.
- Plans preserve existing work and make migration and data-recovery limits explicit.
- Bundles `skills/refactoring-advisor/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Portable guidance contract

The skill uses canonical project inputs and actual roles rather than fixed workspace paths or host agent names. Preserve read-only review boundaries, task authorization, current evidence, and existing user changes. Relative documentation links must resolve in the published archive. Static structure checks do not establish model compliance; evaluate realistic tasks when changing decision rules.

OMP 19.2.1 uses the existing `pi.skills` manifest fallback. No separate OMP entry or adapter is needed. Preserve the complete skill bytes and frontmatter. This instruction-only package has no runtime dependencies, supporting resources, build scripts, or package test suite. Ship the skill, all three guides, manifest, and license.

## Isolated contributor verification

Run from the repository root. On hosts with a resource limiter, run the verification shell through that launcher. Use its NVMe-backed `TMPDIR`, disposable HOME/XDG directories and workspaces, and an environment allowlist. Never load live authentication, configuration, sessions, or memory.

```bash
PACKAGE="$PWD/pi-skill-refactoring-advisor"
SCRATCH=$(mktemp -d)
mkdir -p "$SCRATCH/home" "$SCRATCH/project-a" "$SCRATCH/project-b"
env -i HOME="$SCRATCH/home" \
  XDG_CONFIG_HOME="$SCRATCH/home/.config" \
  XDG_CACHE_HOME="$SCRATCH/home/.cache" \
  XDG_DATA_HOME="$SCRATCH/home/.local/share" \
  TMPDIR="$TMPDIR" PATH="$PATH" TERM=dumb LANG=C.UTF-8 \
  PYTHONDONTWRITEBYTECODE=1 PACKAGE="$PACKAGE" SCRATCH="$SCRATCH" \
  bash --noprofile --norc <<'VERIFY'
set -eu
cd "$SCRATCH/project-a"
omp --version
omp plugin link "$PACKAGE"
omp read skill://refactoring-advisor > "$SCRATCH/omp-a.txt"
cd "$SCRATCH/project-b"
omp read skill://refactoring-advisor > "$SCRATCH/omp-b.txt"
pi --version
pi install "$PACKAGE"
printf '%s\n' '{"type":"get_commands","id":"refactoring-discovery"}' | pi --mode rpc --no-session > "$SCRATCH/pi-commands.jsonl"
npm pack --dry-run --json --ignore-scripts "$PACKAGE"
npm pack --json --ignore-scripts "$PACKAGE"
VERIFY
```

Confirm OMP 19.2.1 and Pi 1.6.0 for the verified baseline. Assert both OMP outputs contain the entire skill body. Independently check its rule that a plan or review does not authorize edits and its warning that a Git revert is not a data rollback. Project B must resolve the skill without linking again. Check the successful Pi RPC response includes `skill:refactoring-advisor` with source `skill`.

Compare the skill SHA-256 and bytes with the pre-change revision. Inspect the real final-version archive as well as the dry-run listing. Compare every shipped file byte-for-byte with source. Check relative Markdown links inside the archive, balanced fences, and whitespace:

```bash
git diff --check -- pi-skill-refactoring-advisor
```

Capture actual OMP PTY output, retaining raw bytes, exact argv, environment, working directory, exit codes, source hashes, package tree, and archive hash. Render with the repository's pinned xterm.js 6.0.0 renderer in headless Chromium, inspect the PNGs, and retain artifact hashes. This proves instruction delivery and discovery, not model compliance or refactoring quality.
