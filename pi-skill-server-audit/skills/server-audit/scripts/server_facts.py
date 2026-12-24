#!/usr/bin/env python3
"""Collect read-only security facts from a Linux host as JSON.

Each section reports status "ok", "partial" or "not-run" with a reason, so a missing tool or
missing privilege never looks like a clean result. Nothing is changed and no secret is read.

  python3 server_facts.py                 facts for this host
  python3 server_facts.py --sudo          use `sudo -n` for checks that need root (never prompts)
  ssh HOST python3 - --sudo < server_facts.py

Exit codes: 0 all sections ok, 1 at least one section partial or not run, 2 wrong usage.
"""
import argparse
import ipaddress
import json
import os
import re
import shutil
import subprocess
import sys

SSH_KEYS = ("port", "listenaddress", "permitrootlogin", "passwordauthentication",
            "kbdinteractiveauthentication", "pubkeyauthentication", "permitemptypasswords", "usepam",
            "authenticationmethods", "maxauthtries", "allowusers", "allowgroups", "denyusers",
            "x11forwarding", "allowtcpforwarding", "gatewayports")
TIMEOUT = 15
PATH_DIRS = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"


def run(args, sudo=False, return_code=False):
    """Return (stdout, None) or (stdout, reason); when return_code=True return (rc, stdout, reason)."""
    binary = shutil.which(args[0], path=PATH_DIRS)
    if not binary:
        err = f"{args[0]} is not installed"
        return (None, "", err) if return_code else ("", err)
    need_elevate = sudo and not (hasattr(os, "geteuid") and os.geteuid() == 0)
    prefix = []
    if need_elevate:
        sudo_bin = shutil.which("sudo", path=PATH_DIRS)
        doas_bin = shutil.which("doas", path=PATH_DIRS) if not sudo_bin else None
        if sudo_bin:
            prefix = [sudo_bin, "-n"]
        elif doas_bin:
            prefix = [doas_bin, "-n"]
        else:
            err = "sudo/doas is not installed"
            return (None, "", err) if return_code else ("", err)
    command = prefix + [binary, *args[1:]]
    try:
        r = subprocess.run(command, capture_output=True, text=True, timeout=TIMEOUT, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        err = f"{args[0]} took longer than {TIMEOUT} s"
        return (None, "", err) if return_code else ("", err)
    except OSError as e:
        err = str(e)
        return (None, "", err) if return_code else ("", err)
    if r.returncode:
        lines = (r.stderr or r.stdout).strip().splitlines()
        err = lines[-1] if lines else f"{args[0]} exited {r.returncode}"
        return (r.returncode, r.stdout, err) if return_code else (r.stdout, err)
    return (0, r.stdout, None) if return_code else (r.stdout, None)


def section(status, reason=None, **data):
    return {"status": status, **({"reason": reason} if reason else {}), **data}


def reach(address):
    """Who can connect to this bind address, before any firewall."""
    host = address.split("%")[0].strip("[]")
    if host in ("*", "0.0.0.0", "::", ""):
        return "all-interfaces"
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        return "unknown"
    ip = getattr(ip, "ipv4_mapped", None) or ip
    if ip.is_loopback:
        return "loopback"
    if ip.is_multicast:
        return "multicast"
    if ip in ipaddress.ip_network("100.64.0.0/10") if ip.version == 4 else ip in ipaddress.ip_network("fd7a:115c:a1e0::/48"):
        return "vpn-or-cgnat"
    if ip.is_link_local or ip.is_private:
        return "private"
    return "public"


def parse_sshd(text):
    found = {}
    for line in text.splitlines():
        key, _, value = line.partition(" ")
        if key.lower() in SSH_KEYS:
            found.setdefault(key.lower(), []).append(value.strip())
    return {k: v[0] if len(v) == 1 else v for k, v in found.items()}


def parse_ss(text):
    rows = []
    for line in text.splitlines():
        parts = line.split(None, 6)
        if len(parts) < 6:
            continue
        address, _, port = parts[4].rpartition(":")
        process = re.search(r'\(\("([^"]+)"', parts[6]) if len(parts) > 6 else None
        rows.append({"proto": parts[0], "address": address, "port": port, "reach": reach(address),
                     "process": process[1] if process else None})
    return rows


def parse_docker(text):
    rows = []
    for line in text.splitlines():
        name, _, ports = line.partition("\t")
        for host, port, target in re.findall(r"(\[?[0-9a-fA-F.:]+\]?):([\d-]+)->([\d-]+/\w+)", ports):
            rows.append({"container": name, "address": host, "port": port, "target": target, "reach": reach(host)})
    return rows


def ssh(sudo):
    out, error = run(["sshd", "-T"], sudo)
    if error and not out:
        return section("not-run", f"{error}. `sshd -T` prints the values that apply and usually needs root; "
                                  "a grep of sshd_config misses drop-in files and defaults.")
    return section("ok", settings=parse_sshd(out),
                   note="Match blocks are not included. Check them with sshd -T -C user=NAME,host=HOST,addr=ADDR.")


def sockets(sudo):
    out, error = run(["ss", "-H", "-tulnp"], sudo)
    if error:
        return section("not-run", error)
    rows = parse_ss(out)
    unnamed = sum(r["process"] is None for r in rows)
    if unnamed:
        return section("partial", f"{unnamed} sockets without a process name, which needs root", listening=rows)
    return section("ok", listening=rows)


def firewall(sudo):
    tried, found = [], {}
    for name, args in (("firewalld", ["firewall-cmd", "--list-all-zones"]), ("ufw", ["ufw", "status", "verbose"]),
                       ("nftables", ["nft", "list", "ruleset"]), ("iptables", ["iptables", "-S"])):
        if name == "iptables" and "nftables" in found:
            continue
        out, error = run(args, sudo)
        if error:
            tried.append(f"{name}: {error}")
        elif name == "firewalld":
            zones = [z for z in re.split(r"\n(?=\S)", out.strip()) if "(active" in z.splitlines()[0]
                     or re.search(r"^\s*(interfaces|sources): \S", z, re.M)]
            found[name] = "\n".join(zones)
        else:
            found[name] = out.strip()[:20000]
    if not found:
        return section("not-run", "; ".join(tried))
    blocked = any("not installed" not in t for t in tried)
    return section("partial" if blocked else "ok", "; ".join(tried) or None, rules=found)


def docker(sudo):
    out, error = run(["docker", "ps", "--format", "{{.Names}}\t{{.Ports}}"], sudo)
    if error:
        return section("not-run", error)
    return section("ok", published=parse_docker(out),
                   note="Docker adds its own forwarding rules, so ufw and firewalld input rules do not block these ports.")


def users(sudo):
    try:
        entries = [line.split(":") for line in open("/etc/passwd").read().splitlines() if line.count(":") == 6]
    except OSError as e:
        return section("not-run", str(e))
    admins = {}
    for group in ("sudo", "wheel", "docker"):
        out, error = run(["getent", "group", group])
        if not error and out.strip():
            admins[group] = [u for u in out.strip().split(":")[-1].split(",") if u]
    data = {"uid0": [e[0] for e in entries if e[2] == "0"],
            "login_shell": [e[0] for e in entries if not re.search(r"(nologin|false|sync|shutdown|halt)$", e[6])],
            "admin_groups": admins}
    sudoers_paths = [p for p in ("/etc/sudoers", "/etc/sudoers.d") if os.path.exists(p)]
    if not sudoers_paths:
        return section("ok", nopasswd=[], note="no /etc/sudoers or /etc/sudoers.d on this host", **data)
    rc, out, error = run(["grep", "-rhE", "^[^#]*NOPASSWD", *sudoers_paths], sudo, return_code=True)
    # grep exits 0 on match, 1 on no match, >=2 (or None) on error/permission failure.
    if rc not in (0, 1):
        return section("partial", f"sudoers not readable ({error}), NOPASSWD rules unknown", **data)
    return section("ok", nopasswd=out.strip().splitlines(), **data)


def services(_):
    out, error = run(["systemctl", "--failed", "--no-legend", "--plain"])
    if error:
        return section("not-run", error)
    return section("ok", failed=[line.split()[0] for line in out.splitlines() if line.strip()])


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--sudo", action="store_true", help="use sudo -n where root is needed")
    sudo = p.parse_args().sudo
    facts = {f.__name__: f(sudo) for f in (ssh, sockets, firewall, docker, users, services)}
    print(json.dumps(facts, indent=1))
    return 0 if all(s["status"] == "ok" for s in facts.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
