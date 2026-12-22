# Network Diagnostics

Work out why a device or service cannot connect, one safe check at a time.

## Helpful when

- A website, server, or port cannot be reached.
- Names resolve incorrectly or not at all.
- A firewall, route, certificate, or local service may be involved.

## What to share with Pi or OMP

- What is trying to connect to what
- The error and when it started
- Relevant device, network, and service details

## Try asking

> This computer can find the server name but cannot connect to port 443. Diagnose it step by step and explain each result simply.

## What you’ll get

- A likely cause based on evidence
- The first layer that fails: name, route, connection or certificate
- Clear next steps and what each one proves

## Keep in mind

Diagnosis begins with a bundled read-only probe. It makes single connections to the service you name and does not scan. Changes to firewalls, routes, or services need your approval.

Authorize the target and scope before any probing, port scan, remote login, or privileged action. Loading the skill does not authorize its example commands. The output lists addresses and DNS servers from your network, so review it before sharing it.

## Install

```bash
pi install npm:@firstpick/pi-skill-network-diagnostics
```

Restart Pi if the skill does not appear in your current session.

### Use with OMP

With OMP 19.2.1 installed, link a local checkout of this package:

```bash
omp plugin link /absolute/path/to/pi-skill-network-diagnostics
```

Keep the checkout available. The link is user-level and makes the skill available across projects. Start a fresh OMP session, then ask:

> Load network-diagnostics and help plan read-only checks for a service on a host I administer. Ask me to confirm the target and probing scope before running commands.

To check that OMP can read the instructions without running any diagnostics:

```bash
omp read skill://network-diagnostics
```

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Linux server audit](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-server-audit/README.md) · [T3 environment setup](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-t3-environment-setup/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
