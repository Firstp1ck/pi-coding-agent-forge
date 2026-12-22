# Development guide: Paper Summarizer

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `paper-summarizer` skill to Pi's skill library.
- Guides agents to invoke the skill for academic or technical papers, arXiv/PubMed/IEEE/ACM links, PDFs, methodology review, limitations, practical implications, or extracting findings for engineering decisions.
- Bundles `skills/paper-summarizer/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Host compatibility verification

There is no automated package suite or runtime dependency. The package currently contains one skill policy and no supporting resource files. Preserve its bytes when changing compatibility documentation. The existing `pi.skills` manifest serves Pi and OMP 19.2.1. Ship the full `skills` directory, all three guides, the manifest, and license.

Run checks through the host's resource limiter with a disposable HOME, XDG directories, and workspace, an environment allowlist, and NVMe-backed TMPDIR. Do not load live credentials, settings, sessions, or memory. In that isolated environment:

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-paper-summarizer
omp read skill://paper-summarizer
pi --version
pi install /absolute/path/to/pi-skill-paper-summarizer
printf '%s\n' '{"type":"get_commands","id":"paper-summarizer-discovery"}' | pi --mode rpc --no-session
npm pack --dry-run --json --ignore-scripts /absolute/path/to/pi-skill-paper-summarizer
npm pack --json --ignore-scripts /absolute/path/to/pi-skill-paper-summarizer
```

Require OMP 19.2.1 and compare the complete delivered policy with the source. Independently assert the instruction to tie each finding to its location in the paper and the instruction to disclose abstract-only reading. Repeat the read in a second isolated project to confirm user-level linking across projects. Pi's RPC response must list `skill:paper-summarizer` with source `skill`.

Inspect the actual final-version archive and compare every file byte-for-byte with source. Require all three guides, the manifest, license, policy, and any future bundled resources. Check relative Markdown links, balanced fences, and `git diff --check -- pi-skill-paper-summarizer`.

Capture actual OMP PTY output and render it with pinned xterm.js 6.0.0 in headless Chromium. Retain raw bytes, exact commands, exit codes, source and archive SHA-256 hashes, and PNG hashes beside the screenshots. Inspect the instruction output in the rendered images. This verifies delivery and discovery without external inference. It does not assess a model's compliance, summary accuracy, PDF extraction, or live access to papers.
