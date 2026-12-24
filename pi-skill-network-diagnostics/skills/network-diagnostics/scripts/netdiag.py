#!/usr/bin/env python3
"""Find the first network layer that fails between this machine and one service, as JSON.

Checks names, route and link, TCP, then TLS. It opens one TCP connection per address and port,
sends no application data, scans nothing and changes nothing.

  python3 netdiag.py example.com 443
  python3 netdiag.py nas.lan 22 --dns 192.168.1.2     also ask this DNS server directly
  python3 netdiag.py app.lan 8443 --tls               check the certificate on another port

--dns sends the host name to the server you give. Do not name a public one for a private host.
Exit codes: 0 every checked layer works, 1 a layer fails, 2 wrong usage.
"""
import argparse
import errno
import ipaddress
import json
import re
import shutil
import socket
import ssl
import subprocess
import sys
import time

TIMEOUT = 4
MAX_ADDRESSES = 4
TLS_PORTS = {443, 465, 636, 853, 993, 995, 8443}


def run(*args):
    """Return (exit code or None, stdout, error)."""
    if not shutil.which(args[0]):
        return None, "", f"{args[0]} is not installed"
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=TIMEOUT * 2, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return None, "", f"{args[0]} took longer than {TIMEOUT * 2} s"
    return r.returncode, r.stdout, r.stderr.strip()


def load(text):
    try:
        return json.loads(text)
    except ValueError:
        return None


def is_ip(text):
    try:
        return bool(ipaddress.ip_address(text.split("%")[0]))
    except ValueError:
        return False


def unique(items):
    return list(dict.fromkeys(items))


def parse_dig(text):
    status = re.search(r"status: (\w+)", text)
    return {"status": status[1] if status else "NO-ANSWER",
            "addresses": unique(re.findall(r"^\S+\s+\d+\s+IN\s+(?:A|AAAA)\s+(\S+)", text, re.M))}


def ask(server, host):
    if not shutil.which("dig"):
        return {"status": "not-run", "reason": "dig is not installed"}
    answers = []
    for kind in ("A", "AAAA"):
        _, out, _ = run("dig", f"@{server}", host, kind, "+time=2", "+tries=1", "+noall", "+comments", "+answer")
        answers.append(parse_dig(out))
    return {"status": answers[0]["status"], "addresses": unique(answers[0]["addresses"] + answers[1]["addresses"])}


def resolvers():
    """The DNS servers in use. Behind systemd-resolved, /etc/resolv.conf only names the local stub."""
    code, out, _ = run("resolvectl", "--json=short", "status")
    links = load(out) if code == 0 else None
    if isinstance(links, list):
        found = [{"interface": link.get("ifname", "global"), "servers": [s.get("addressString") for s in link["servers"]],
                  "default_route": link.get("defaultRoute"),
                  "domains": [d["name"] for d in link.get("searchDomains") or [] if not d["name"].endswith(".arpa")]}
                 for link in links if link.get("servers")]
        if found:
            return found
    if sys.platform == "darwin":
        code, out, _ = run("scutil", "--dns")
        if code == 0:
            servers = unique(re.findall(r"nameserver\[\d+\]\s*:\s*(\S+)", out))
            if servers:
                return [{"interface": "scutil", "servers": servers}]
    try:
        servers = re.findall(r"^nameserver\s+(\S+)", open("/etc/resolv.conf").read(), re.M)
    except OSError:
        servers = []
    if servers:
        return [{"interface": "resolv.conf", "servers": servers}]
    return [{"interface": "system", "servers": []}]


def names(host, extra):
    if is_ip(host):
        return {"status": "skipped", "reason": "the target is an address"}, [host]
    code, out, error = run("getent", "ahosts", host)
    if code is not None:
        system = unique(line.split()[0] for line in out.splitlines() if line.strip())
    else:
        # Cross-platform fallback (macOS, Windows, minimal Linux without getent).
        try:
            infos = socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)
            resolved = []
            for info in infos:
                addr = info[4][0]
                if info[0] == socket.AF_INET6 and len(info[4]) >= 4 and info[4][3] and "%" not in addr:
                    scope = info[4][3]
                    try:
                        scope = socket.if_indextoname(scope)
                    except (AttributeError, OSError):
                        pass
                    addr = f"{addr}%{scope}"
                resolved.append(addr)
            system = unique(resolved)
            error = None
        except OSError as e:
            system = []
            error = str(e)
    result = {"status": "ok" if system else "failed", "system": system, "resolvers": resolvers()}
    if error and not system:
        result["system_error"] = error
    code, out, error = run("resolvectl", "query", "--cache=no", "--legend=no", host)
    if code is not None:
        fresh = [w for w in re.split(r"\s+", out) if is_ip(w)]
        result["uncached"] = unique(fresh)
        if bool(fresh) != bool(system):
            result["warning"] = "the system answer and an uncached lookup disagree, so a cached or hosts-file answer is likely"
    if extra:
        result["asked"] = {server: ask(server, host) for server in extra}
    return result, system


def neighbour(address, interface):
    _, out, _ = run("ip", "-j", "neigh", "show", address, "dev", interface)
    rows = load(out) or [{}]
    return "/".join(rows[0].get("state", [])) or "none"


def split_scoped_address(address):
    if "%" not in address:
        return address, None
    bare, zone = address.split("%", 1)
    if zone.isdigit():
        try:
            zone = socket.if_indextoname(int(zone))
        except OSError:
            zone = None
    return bare, zone or None


def path(address):
    """Route, link and next hop. The neighbour entry is fresh because the TCP check ran first."""
    bare, zone = split_scoped_address(address)
    route_cmd = ["ip", "-j", "route", "get", bare]
    if zone:
        route_cmd.extend(["oif", zone])
    code, out, error = run(*route_cmd)
    rows = load(out)
    if code is None:
        return {"status": "not-run", "reason": error}
    if code or not rows:
        return {"status": "failed", "reason": error or "no route"}
    route = rows[0]
    interface = route.get("dev", "")
    result = {"status": "ok", "interface": interface, "gateway": route.get("gateway"), "source": route.get("prefsrc")}
    if route.get("type") == "local" or interface == "lo":
        return result
    _, out, _ = run("ip", "-j", "link", "show", interface)
    link = (load(out) or [{}])[0]
    result["link"] = link.get("operstate", "?")
    if link.get("link_type") == "ether":
        result["next_hop_neighbour"] = neighbour(route.get("gateway") or bare, interface)
    if result["link"] == "DOWN" or "FAILED" in result.get("next_hop_neighbour", ""):
        result["status"] = "failed"
    return result


def connect(address, port):
    start = time.monotonic()
    try:
        socket.create_connection((address, port), TIMEOUT).close()
        outcome = "open"
    except (socket.timeout, TimeoutError):
        outcome = "timeout"
    except ConnectionRefusedError:
        outcome = "refused"
    except OSError as e:
        outcome = errno.errorcode.get(e.errno, str(e)).lower()
    return {"result": outcome, "ms": round((time.monotonic() - start) * 1000)}


def tls(address, port, host):
    context = ssl.create_default_context()
    try:
        with socket.create_connection((address, port), TIMEOUT) as raw, \
                context.wrap_socket(raw, server_hostname=host) as s:
            return {"status": "ok", "protocol": s.version(), "expires": s.getpeercert().get("notAfter")}
    except ssl.SSLCertVerificationError as e:
        return {"status": "failed", "reason": f"certificate: {e.verify_message}"}
    except (OSError, ValueError) as e:
        return {"status": "failed", "reason": f"handshake: {e}"}


MEANING = {
    "name": "No address from the system resolver. Compare the listed resolvers before blaming the network.",
    "route": "No usable route, the link is down, or the next hop does not answer on the local network.",
    "tcp-refused": "The host answered and nothing accepts this port on that address, or a firewall rejects it.",
    "tcp-timeout": "No answer at all: packets dropped by a firewall, the host is down, or the return path is broken.",
    "tcp-other": "The connection failed before the service answered. See the tcp result.",
    "tls": "The port is open, the TLS check fails. See the reason.",
}


def diagnose(host, port, extra=(), want_tls=None):
    report = {"target": host, "port": port}
    report["name"], addresses = names(host, extra)
    checked = report["addresses"] = {}
    for address in addresses[:MAX_ADDRESSES]:
        entry = checked[address] = {"tcp": connect(address, port)}
        entry["route"] = path(address)
        if entry["tcp"]["result"] == "open" and (want_tls or (want_tls is None and port in TLS_PORTS)):
            entry["tls"] = tls(address, port, host)
    if len(addresses) > MAX_ADDRESSES:
        report["unchecked_addresses"] = addresses[MAX_ADDRESSES:]

    def failure(entry):
        outcome = entry["tcp"]["result"]
        if outcome == "open":
            return "tls" if entry.get("tls", {}).get("status") == "failed" else None
        if entry["route"]["status"] == "failed":
            return "route"
        return f"tcp-{outcome}" if outcome in ("refused", "timeout") else "tcp-other"

    failures = {a: failure(e) for a, e in checked.items()}
    if not addresses:
        first = "name"
    elif all(failures.values()):
        order = ["route", "tcp-other", "tcp-timeout", "tcp-refused", "tls"]
        first = max(failures.values(), key=order.index)  # the address that got furthest
    else:
        first = None
        broken = {a: f for a, f in failures.items() if f}
        if broken:
            report["partly_failing"] = broken
    report["first_failure"] = first
    if first:
        report["meaning"] = MEANING[first]
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("host", help="name or address, not a URL")
    p.add_argument("port", type=int, nargs="?", default=443)
    p.add_argument("--dns", action="append", default=[], metavar="SERVER", help="ask this DNS server too, repeatable")
    p.add_argument("--tls", action="store_true", default=None, help="check TLS on a port that is not a usual TLS port")
    a = p.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_:%][A-Za-z0-9._:%-]*", a.host) or (":" in a.host and not is_ip(a.host)):
        p.error("give a host name or address without scheme, port or path")
    if not 0 < a.port < 65536:
        p.error("the port must be between 1 and 65535")
    if any(not is_ip(s) for s in a.dns):
        p.error("--dns takes an address, because a name would need the resolver that is under test")
    report = diagnose(a.host, a.port, a.dns, a.tls)
    print(json.dumps(report, indent=1))
    return 1 if report["first_failure"] or report.get("partly_failing") else 0


if __name__ == "__main__":
    sys.exit(main())
