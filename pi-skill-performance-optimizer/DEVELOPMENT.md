# Development guide: Performance optimizer

> Deprecated: the skill content moved to `pi-skill-performance-boost` (default mode and `references/profiling.md`). The files stay in the repository for existing installs; do not add features here.

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contract

The existing `pi.skills` entry discovers `skills/performance-optimizer/SKILL.md`. OMP 19.2.1 falls back to the Pi manifest, so this package needs no separate OMP entry or adapter. Preserve the package identity, Pi installation path, skill frontmatter, complete policy text, and safety guidance.

The skill contains its own profiling examples and trade-off template. There are no supporting resource files, runtime dependencies, build scripts, or package test suite. The npm archive must include the entire `skills` directory, all three guides, the manifest, and license. Do not add runtime code to an instruction-delivery change.

## Isolated contributor verification

Run from the repository root. Set `PACKAGE` to the absolute package path before changing directories. On hosts with a resource limiter, run the whole verification shell through that launcher so its children share the resource budget. Use its NVMe-backed `TMPDIR` and an environment allowlist. Never reuse real host authentication, agent settings, sessions, or workspaces.

```bash
PACKAGE="$PWD/pi-skill-performance-optimizer"
SCRATCH=$(mktemp -d)
mkdir -p "$SCRATCH/home" "$SCRATCH/project-a" "$SCRATCH/project-b"
env -i HOME="$SCRATCH/home" \
  XDG_CONFIG_HOME="$SCRATCH/home/.config" \
  XDG_CACHE_HOME="$SCRATCH/home/.cache" \
  XDG_DATA_HOME="$SCRATCH/home/.local/share" \
  TMPDIR="$TMPDIR" PATH="$PATH" TERM=dumb LANG=C.UTF-8 \
  PACKAGE="$PACKAGE" SCRATCH="$SCRATCH" bash --noprofile --norc <<'VERIFY'
set -eu
cd "$SCRATCH/project-a"
omp --version
omp plugin link "$PACKAGE"
omp read skill://performance-optimizer > "$SCRATCH/omp-a.txt"
cd "$SCRATCH/project-b"
omp read skill://performance-optimizer > "$SCRATCH/omp-b.txt"
pi --version
pi install "$PACKAGE"
printf '%s\n' '{"type":"get_commands","id":"performance-discovery"}' | pi --mode rpc --no-session > "$SCRATCH/pi-commands.jsonl"
npm pack --dry-run --json --ignore-scripts "$PACKAGE"
npm pack --json --ignore-scripts "$PACKAGE"
VERIFY
```

Confirm OMP reports 19.2.1 and Pi reports 1.6.0 for the verified baseline. Compare both OMP read outputs with the entire skill file, including two independent passages: the profile-first cardinal rule and the prohibition on sacrificing correctness for speed. The second project must resolve the skill without another OMP link. Confirm the Pi RPC response succeeds and includes `skill:performance-optimizer` with source `skill`.

Compare the skill bytes and SHA-256 against the pre-change revision. Inspect the actual final-version archive, not just the dry-run listing. Compare every archive file byte-for-byte with source, check all relative guide/resource links resolve inside the archive, and verify balanced Markdown fences and whitespace. From the repository root:

```bash
git diff --check -- pi-skill-performance-optimizer
```

Capture actual OMP PTY output in a disposable home. Retain exact argv, working directory, environment allowlist, exit status, raw bytes, source and package-tree hashes. Render raw captures headlessly with the repository's pinned xterm.js 6.0.0 renderer, inspect the PNGs, and retain artifact hashes. Instruction delivery and Pi discovery do not establish model compliance, live profiling results, or optimization quality.
