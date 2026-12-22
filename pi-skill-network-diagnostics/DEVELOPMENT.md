# Development guide: Network Diagnostics

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `network-diagnostics` skill to Pi's skill library.
- Guides agents to invoke the skill for connectivity, DNS, Pi-hole, port reachability, routing, firewall reachability, TLS/network timeouts, or service access failures.
- Bundles `skills/network-diagnostics/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Host compatibility verification

There is no runtime dependency. The package contains one skill policy and the probe script `skills/network-diagnostics/scripts/netdiag.py`. The probe uses only the Python standard library and must keep working when piped to `python3 -` over SSH.

The TCP check runs before the route check, so the kernel's neighbour entry is fresh. An open port always wins over a failed route check. When all addresses fail, `first_failure` is the failure of the address that got furthest. The tests use loopback only:

```bash
python3 -m unittest discover -s pi-skill-network-diagnostics/tests -p '*_test.py'
```

Preserve the policy bytes when changing compatibility documentation. Pi and OMP 19.2.1 both use the existing `pi.skills` manifest. Ship the full `skills` directory, all three guides, manifest, and license.

Run the following through the host's resource limiter with a disposable HOME, XDG directories, and workspace, an environment allowlist, and NVMe-backed TMPDIR. Do not load live credentials, settings, sessions, or memory. Run packaging from an empty scratch directory so the archive stays outside the checkout.

```bash
omp --version
omp plugin link /absolute/path/to/pi-skill-network-diagnostics
omp read skill://network-diagnostics
pi --version
pi install /absolute/path/to/pi-skill-network-diagnostics
printf '%s\n' '{"type":"get_commands","id":"network-diagnostics-discovery"}' | pi --mode rpc --no-session
npm pack --dry-run --json --ignore-scripts /absolute/path/to/pi-skill-network-diagnostics
npm pack --json --ignore-scripts /absolute/path/to/pi-skill-network-diagnostics
```

Require OMP 19.2.1 and compare the complete delivered policy with source. Independently assert the probe commands and the table that explains its results. Repeat the read in a second isolated project to verify user-level linking across projects. Pi's RPC response must list `skill:network-diagnostics` with source `skill`.

Inspect the actual final-version archive and compare every file byte-for-byte with source. Require all three guides, manifest, license, policy, and any future resources. Check relative Markdown links, balanced fences, and `git diff --check -- pi-skill-network-diagnostics`.

Capture actual OMP PTY output and render it with pinned xterm.js 6.0.0 in headless Chromium. Retain raw bytes, exact commands, environments, working directories, exit codes, source and archive SHA-256 hashes, and PNG hashes. Inspect and show the rendered instruction output.

These checks verify instruction delivery and discovery only. Do not execute the skill's network examples during readiness verification. Do not probe real networks, access remote hosts, change DNS, firewall or route settings, or use elevated privileges. Behavior checks of the probe use fixture-owned loopback targets. No model compliance or live diagnosis is established by these checks.
