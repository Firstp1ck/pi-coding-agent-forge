# Technical reference: Server Audit

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A skill that audits a Linux host read-only and proposes ranked fixes.

## Install

```bash
pi install npm:@firstpick/pi-skill-server-audit
```

## Collect facts yourself

The skill includes a read-only collector. It needs Python 3 on the audited host and nothing else. Run it from the installed skill directory:

```bash
python3 scripts/server_facts.py
python3 scripts/server_facts.py --sudo
ssh HOST python3 - --sudo < scripts/server_facts.py
```

- Without `--sudo`, checks that need root are reported as partial or not run.
- `--sudo` uses `sudo -n`. It never asks for a password, so it works only when sudo is already unlocked or allowed without one.
- The last form checks another host over SSH without copying a file to it.

The output covers effective SSH settings, listening sockets, firewall rules, published Docker ports, users with login shells, admin groups and failed services. It exits with 0 when every section was checked and with 1 when at least one was partial or not run. A result of 0 does not mean that the server is secure.

Firewalls outside the host, such as a router or cloud rules, are not visible to it. `Match` blocks in the SSH configuration are not evaluated.

## Configuration

No required configuration.

## OMP compatibility

Instruction discovery and delivery are verified with OMP 19.2.1 on Linux. Pi 1.6.0 discovery is also verified. The package contains portable instructions and one Python script. It needs no extension adapter or extra packages.

```bash
omp plugin link /path/to/pi-skill-server-audit
omp read skill://server-audit
```

Use the absolute path to the package directory containing its manifest. The link belongs to your OMP user and applies across projects. It does not copy the checkout, so keep the directory available at that path. Start a fresh OMP session after linking. The read command displays the instructions without starting an audit or contacting a model provider.

If the skill is missing, confirm the checkout still exists, repeat the link command, and start another fresh session. Use `omp read skill://server-audit` to check delivery. The skill name is `server-audit`; the npm package name stays `@firstpick/pi-skill-server-audit`.

## Safety and limits

The instructions describe read-only collection, optional privileged checks and remediation. Reading them does not authorize those operations. Define the target and allowed checks before an audit. Start read-only, and require explicit approval before firewall, account, package, or service changes. Share only the configuration and logs needed for the review, with secrets and private identifiers removed.

Instruction availability does not prove that a model follows the guidance or that a server is secure. Compatibility verification does not run an audit, privileged command, scan, or system change. Review suggested commands before executing them and verify remediation against your server's requirements.

## Example view

```text
User: Audit this Linux server’s SSH, users, listeners, firewall exposure, permissions, and update posture using read-only checks first.
Agent: Produces severity-rated findings and separates remediation that requires approval.
```
