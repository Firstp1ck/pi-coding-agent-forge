# Development guide: PR Writing

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Layout

- `skills/pr-writing/SKILL.md`: title format, body size, standard and optional sections, attribution, voice, and the final checklist agents load.
- `skills/pr-writing/references/examples.md`: short annotated excerpts from merged PRs, with links to the source PRs. Agents can read these for a model to follow.

## Refreshing the research

The sample came from these queries:

```bash
gh pr list -R pingdotgg/t3code --state merged --author juliusmarminge --limit 60 --json number,title,body,additions,deletions
gh pr list -R pingdotgg/t3code --state merged --author t3dotgg --limit 50 --json number,title,body,additions,deletions
gh search prs --author badlogic --merged --owner earendil-works --json repository,number,title
```

Also re-read `CONTRIBUTING.md`, `AGENTS.md`, and `.github/pull_request_template.md` in both repos. When the template headings change, update the "The four sections" part of `SKILL.md` and the Precedence notes in `TECHNICAL.md`.

Keep excerpts in `examples.md` short and linked. Do not paste whole PR bodies.

## Local integration

In the dotfiles setup the skill is linked from `~/.dotfiles/.pi/agent/skills/pr-writing` to this package's `skills/pr-writing`. `~/.dotfiles/.config/agent-harmony/sync.py --apply` then links it into Claude Code and Codex, and T3 Code uses those provider skills. The name must stay in Pi's `enabledSkills` list for Claude and Codex to keep it model-invocable.

## Testing

There is no automated package test suite and no runtime dependency. Preserve the skill policy and reference examples byte-for-byte when changing host compatibility documentation. The existing `pi.skills` entry serves both Pi and OMP 19.2.1. Ship the entire `skills` directory and all three guide documents.

Run verification through `t3-build` with a disposable HOME, XDG directories, workspace, an environment allowlist, and NVMe-backed TMPDIR. Never load live credentials, settings, sessions, or memory. In that isolated environment:

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-pr-writing
omp read skill://pr-writing
omp read skill://pr-writing/references/examples.md
pi install /absolute/path/to/pi-skill-pr-writing
printf '%s\n' '{"type":"get_commands","id":"pr-writing-discovery"}' | pi --mode rpc --no-session
npm pack --dry-run --json --ignore-scripts /absolute/path/to/pi-skill-pr-writing
npm pack --json --ignore-scripts /absolute/path/to/pi-skill-pr-writing
```

Require OMP 19.2.1. Compare each complete delivered body against its source bytes, and assert two independent policy passages, such as collecting real verification evidence and checking attribution requirements. Verify the reference read returns the complete annotated examples. Repeat the skill read from another isolated project to confirm the user-level link works across projects. Pi's RPC response must list `skill:pr-writing` with source `skill`.

Inspect the real archive, not only the dry-run list. Require `README.md`, `TECHNICAL.md`, `DEVELOPMENT.md`, `LICENSE`, `package.json`, the skill policy, and its annotated examples. Compare every archive member byte-for-byte against the final source. Check relative Markdown links, balanced fences, and `git diff --check -- pi-skill-pr-writing`.

Capture actual OMP PTY bytes and replay them through pinned xterm.js 6.0.0 with headless Chromium for screenshot evidence. Keep raw bytes, commands, exit codes, source and package-tree hashes, and artifact SHA-256 hashes with the PNGs. Inspect the rendered instruction passages. Delivery and command discovery do not prove model compliance. A separate manual writing assessment can ask an agent to draft text for a known diff, but requires an explicitly configured provider and is outside credential-free delivery checks.
