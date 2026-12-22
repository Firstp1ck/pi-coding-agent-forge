# Server Audit

Review a Linux server for avoidable exposure and practical ways to make it safer.

## Helpful when

- You are preparing a new server.
- You want to check remote access and open services.
- The server has not had a security review recently.

## What to share with Pi

- The server’s purpose and who should access it
- Available configuration or command output
- Changes you are allowed to make

## Try asking

> Audit this server’s remote access, users, firewall, open ports, and exposed services. Show the most important risks first.

## What you’ll get

- A simple security overview
- Findings ordered by seriousness, with who can reach each exposed service
- Fixes in an order that keeps your remote access, with a check for each
- A list of what could not be checked

## Keep in mind

The audit should start read-only. Firewall, account, package, and service changes require explicit approval.

The bundled collector only reads. Its output names users, ports and services on your server, so review it before sharing it.

## Install

```bash
pi install npm:@firstpick/pi-skill-server-audit
```

Restart Pi if the skill does not appear in your current session.

### Use with OMP

Link a local checkout of this package:

```bash
omp plugin link /path/to/pi-skill-server-audit
```

Keep that checkout available. OMP stores the link for your user, so the skill is available across projects. Start a fresh OMP session, then ask:

> Use server-audit to review the SSH configuration I provide. Report risks and proposed fixes only. Do not run commands or change the server.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Network Diagnostics](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-network-diagnostics/README.md) · [Vulnerability Scanner](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-vulnerability-scanner/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
