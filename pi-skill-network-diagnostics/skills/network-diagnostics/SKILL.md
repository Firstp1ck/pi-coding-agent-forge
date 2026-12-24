---
name: network-diagnostics
description: Diagnose why a device, site or service cannot be reached. Use for connectivity, DNS, Pi-hole, closed ports, routing, firewall, TLS or timeout problems. Finds the first failing layer with a read-only probe and separates observed facts from suspected causes.
license: MIT
compatibility: Probe script (`scripts/netdiag.py`) requires Python 3 (`python3`, or `py -3` on Windows). Name, TCP, and TLS checks work on Linux, macOS, and Windows; detailed route/neighbour/systemd-resolved inspection uses Linux tools when available.
---

# Network Diagnostics

The result names the first layer that fails, the evidence for it, and the one check or fix that follows. Say what you observed and what you only suspect. Diagnosis changes nothing: DNS, firewall, route and service changes need approval.

## Probe first

Run from this skill's directory (`python3`, or `py -3` on Windows):

```bash
python3 scripts/netdiag.py HOST PORT
python3 scripts/netdiag.py HOST PORT --dns SERVER_IP   # compare the answer of one DNS server
```

It checks name, route and link, TCP, then TLS, and returns JSON with `first_failure`. It opens single connections to the port you give and scans nothing. `--dns` sends the name to that server, so do not name a public server for a private host.

One machine sees one side. When it works here and fails for the user, run the probe where it fails: `ssh CLIENT python3 - HOST PORT < scripts/netdiag.py` (on Windows PowerShell: `Get-Content -Raw scripts\netdiag.py | ssh CLIENT python3 - HOST PORT`). Port scans, sweeps and remote logins need the user's authorization for that target.

## Read the result

| Observation | What it shows | Next |
|---|---|---|
| `tcp-refused` | The host is up. Nothing listens on that address and port, or a firewall rejects. | On the server: `ss -tlnp` (Linux), `lsof -nP -iTCP -sTCP:LISTEN` (macOS), or `netstat -ano` / `Get-NetTCPConnection -State Listen` (Windows). A bind to `127.0.0.1` looks exactly like this from outside. |
| `tcp-timeout` | Packets are dropped, or the answer takes another path. | Compare a port known to be open on the same host, then the firewalls on both sides. |
| `next_hop_neighbour: FAILED` | The gateway or a host in the same network does not answer. | Power, cable, VLAN, wrong address. A firewall on the target does not cause this. |
| One address works, one fails | Often broken IPv6 or a stale record. Clients appear slow or fail at random. | Fix or remove the bad address. |
| `system` and `uncached` differ | A cached answer or a hosts-file entry. | Linux: `resolvectl flush-caches`, `getent hosts NAME`; macOS: `dscacheutil -flushcache` / `scutil --dns`; Windows: `ipconfig /flushdns` / `Resolve-DnsName NAME`. |

A failed ping proves little, because many hosts drop ICMP. When ping or a normal traceroute stops because ICMP is filtered, trace over TCP: `traceroute -T -p 443 HOST` on Linux (usually as root), `traceroute -P tcp -p 443 HOST` on macOS, or `Test-NetConnection -TraceRoute` / `tracert` on Windows. A silent hop in the middle is not a fault if later hops answer, because intermediate routers often drop or rate-limit probe replies. An open port does not prove that the service works, so finish with a real request.

## DNS traps

- On Linux with systemd-resolved, `nameserver 127.0.0.53` in `/etc/resolv.conf` is the local stub. The real servers are per interface in `resolvectl status`, and the probe lists them. On macOS check `scutil --dns`; on Windows check `Get-DnsClientServerAddress`. A VPN can own some domains only.
- `dig` reads `/etc/resolv.conf` (or the specified server). Applications also use the hosts file and OS name services, so compare with the system resolver (`getent ahosts NAME` on Linux, `dscacheutil -q host -a name NAME` on macOS, or `Resolve-DnsName NAME` on Windows).
- Several DNS servers on one client are alternatives, not an order. A second public server lets clients skip Pi-hole without a visible error.
- Negative answers are cached too. A record that was just created can stay NXDOMAIN until the zone's negative TTL ends.
- A browser with DNS over HTTPS ignores all of this.

## Pi-hole

Find the version with `pihole version`. Version 6 replaced `/admin/api.php` with `/api`: `POST /api/auth` with `{"password": "..."}` returns `session.sid`, send it as the `X-FTL-SID` header, and end with `DELETE /api/auth`. `GET /api/dns/blocking` tells if blocking is paused. The installed version documents itself at `http://pi.hole/api/docs`. Keep the password and session ID out of commands you print.

To see if a name is blocked, ask Pi-hole directly and compare it with another resolver. `0.0.0.0` or `::` from Pi-hole only is a block. If Pi-hole blocks correctly but ads appear, the client does not use it: check the client's resolvers, IPv6 DNS from the router, and DNS over HTTPS.
