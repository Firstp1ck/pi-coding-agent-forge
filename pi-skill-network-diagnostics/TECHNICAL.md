# Technical reference: Network Diagnostics

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A skill for connectivity, DNS, Pi-hole, port reachability, routing, firewall reachability, TLS/network timeouts, and service access failures in Pi and OMP.

## Install

```bash
pi install npm:@firstpick/pi-skill-network-diagnostics
```

Restart Pi if the skill is missing from the current session.

## OMP compatibility and commands

Verified with OMP 19.2.1 and Pi 1.6.0 on Linux. The package contains portable instructions and needs no host-specific extension or model credentials to read them. Other versions and platforms have not been verified.

```bash
omp plugin link /absolute/path/to/pi-skill-network-diagnostics
omp read skill://network-diagnostics
```

`omp plugin link` registers the local checkout. Keep that absolute path available. In OMP 19.2.1 the link is user-level and works across projects, including when the host is given `--scope project`. Start a fresh OMP session after linking or updating the checkout.

`omp read skill://network-diagnostics` displays the instructions without executing their examples or calling a model. In a session, ask OMP to load `network-diagnostics`, describe the failing connection, and confirm authorized targets and scope before any probe.

## Run the probe yourself

The probe needs Python 3 on Linux. Run it from the installed skill directory:

```bash
python3 scripts/netdiag.py example.com 443
python3 scripts/netdiag.py nas.lan 22 --dns 192.168.1.2
python3 scripts/netdiag.py app.lan 8443 --tls
```

- The port defaults to 443.
- `--dns SERVER` also asks one DNS server directly and can be repeated. That server sees the host name, so do not send private names to a public one.
- `--tls` checks the certificate on a port that is not a usual TLS port.

The probe checks at most four addresses for each name and waits four seconds for each connection. It exits with 0 when everything works, 1 when a layer or one address fails, and 2 for wrong input. It cannot see firewalls on the server or between the networks. It reports what a client on this machine experiences.

## Requirements and limitations

The package does not install diagnostic tools. The probe uses `ip`, `getent`, and, when present, `resolvectl` and `dig`. Pi-hole guidance covers version 6. Older versions use a different interface.

Instruction delivery and skill discovery do not establish that an agent follows the guidance or that a particular network diagnosis is correct. Confirm each conclusion against observed results.

## Configuration

No package-specific settings or environment variables are required. OMP manages local links under its user configuration; the package does not write DNS, firewall, route, service, or network settings.

## Safety and privacy

Begin with read-only checks. Confirm ownership or authorization for each target and agree on the probing scope before running commands. Port scans, subnet discovery, bandwidth tests, remote logins, and privileged commands require explicit authorization. Changes to DNS, firewalls, routes, services, or Pi-hole require approval before execution. The included examples are guidance, not permission to run them.

Diagnostic output can expose hostnames, addresses, network topology, query logs, and service details. Share only what is necessary and redact secrets or private identifiers before including output in an agent conversation.

## Updating and troubleshooting

Update the linked checkout in place and start a fresh OMP session. If you move it, link its new absolute path. If the skill is missing, check that the checkout still exists and run `omp read skill://network-diagnostics` from the affected project. A successful link alone does not prove the instructions are readable.

If an example command is unavailable or a Pi-hole request fails, check the installed tool or service version and access requirements before choosing an alternative. Do not install tools, use elevated privileges, change settings, or widen the target scope without authorization. See [DEVELOPMENT.md](DEVELOPMENT.md) for contributor verification.

## Example view

```text
User: Port 443 works locally but not from another host. Check DNS, routing, listeners, firewall reachability, and TLS using read-only commands first.
Agent: Proceeds layer by layer, reports the first failing boundary, and separates any corrective action that needs approval.
```
