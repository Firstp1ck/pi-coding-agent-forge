# Development guide: Server Audit

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

The manifest exposes `skills/server-audit/SKILL.md` through `pi.skills`. Both hosts read the same unchanged instructions. The archive includes the skill, its collector script, the license, and all three guides. There are no runtime dependencies.

## Fact collector

`skills/server-audit/scripts/server_facts.py` uses only the Python standard library and must keep working when piped to `python3 -` over SSH, so it cannot read files next to itself. Each section has `status` (`ok`, `partial`, `not-run`), a `reason` when it is not `ok`, and its data. Every command has a 15 second limit and `sudo` runs with `-n`. Add a check only when it is read-only and cannot print a secret.

```bash
t3-build python3 -m unittest discover -s pi-skill-server-audit/tests -p '*_test.py'
```

## Verify a compatibility change

Run checks from the repository root through `t3-build` on Linux hosts where it is installed. Use disposable HOME, XDG configuration, agent directories, and workspaces. Allowlist the environment, disable implicit OMP providers, and leave live credentials, settings, history, and sessions untouched.

1. Compare the skill and license bytes with the pre-change revision.
2. Link the package with actual OMP 19.2.1 in the isolated environment. Read `skill://server-audit` from two separate workspaces, using a fresh process for each read. Compare the complete body with the source. Independently check the fact collection commands, the lockout-safe order and the report section.
3. Install the local package with Pi 1.6.0 in a separate disposable environment. Start RPC mode without a session and verify `get_commands` discovers `skill:server-audit`.
4. Run a final-version packaging dry-run and create the real archive outside the checkout. Compare every archive member byte-for-byte with source, confirm all guides ship, and repeat OMP delivery and Pi discovery against the extracted archive.
5. Check Markdown relative links, balanced fences, and whitespace. Capture actual OMP PTY output and inspect start and end screenshots for the long instruction body. Retain raw bytes, exact arguments, environment, status, source hashes, and archive hashes.

```bash
t3-build npm pack --dry-run --json --ignore-scripts ./pi-skill-server-audit
t3-build npm pack --json --ignore-scripts --pack-destination /path/to/scratch ./pi-skill-server-audit
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```

These checks verify instruction availability and packaging. They do not verify model compliance, an operational audit, privileged commands, scans, or changes to accounts, firewalls, services, or packages. Do not execute the skill's audit examples as compatibility tests.
