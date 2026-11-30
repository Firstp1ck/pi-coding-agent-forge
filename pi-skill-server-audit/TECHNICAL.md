# Technical reference: Server Audit

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for Linux server security reviews, SSH hardening, firewall/open-port audits, user/permission checks, exposed services, or host hardening requests. Produces severity-rated findings and practical remediation steps.

## Install

```bash
pi install npm:@firstpick/pi-skill-server-audit
```

## Configuration

No required configuration.

## OMP compatibility

Instruction discovery and delivery are verified with OMP 19.2.1 on Linux. Pi 1.6.0 discovery is also verified. This package contains portable skill instructions and does not need an extension adapter or extra dependencies.

```bash
omp plugin link /path/to/pi-skill-server-audit
omp read skill://server-audit
```

Use the absolute path to the package directory containing its manifest. The link belongs to your OMP user and applies across projects. It does not copy the checkout, so keep the directory available at that path. Start a fresh OMP session after linking. The read command displays the instructions without starting an audit or contacting a model provider.

If the skill is missing, confirm the checkout still exists, repeat the link command, and start another fresh session. Use `omp read skill://server-audit` to check delivery. The skill name is `server-audit`; the npm package name stays `@firstpick/pi-skill-server-audit`.

## Safety and limits

The instructions describe Linux audit commands, including privileged checks, network scans, and remediation. Reading them does not authorize those operations. Define the target and allowed checks before an audit. Start read-only, and require explicit approval before firewall, account, package, or service changes. Share only the configuration and logs needed for the review, with secrets and private identifiers removed.

Instruction availability does not prove that a model follows the guidance or that a server is secure. Compatibility verification does not run an audit, privileged command, scan, or system change. Review suggested commands before executing them and verify remediation against your server's requirements.

## Example view

```text
User: Audit this Linux server’s SSH, users, listeners, firewall exposure, permissions, and update posture using read-only checks first.
Agent: Produces severity-rated findings and separates remediation that requires approval.
```
