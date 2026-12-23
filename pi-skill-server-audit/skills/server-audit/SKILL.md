---
name: server-audit
description: Audit the security of a Linux server or host. Use for SSH hardening, firewall and open-port reviews, exposed services, user and sudo checks, or host hardening. Collects effective settings read-only, then reports ranked findings with fixes that do not lock anyone out.
license: MIT
compatibility: Targets Linux hosts. `scripts/server_facts.py` needs Python 3 on the target host (when Python 3 is absent on a minimal target, run the equivalent read-only `sshd -T`, `ss`, firewall, and user checks manually).
---

# Server Audit

The result is a short list of real exposures on this host, each with the evidence, who can reach it, and a fix that is safe to apply. An audit is read-only. Changing SSH, firewall, accounts, packages or services needs approval for that change.

## Collect the facts

Run from this skill's directory (from Windows PowerShell to a remote Linux host, pipe with `Get-Content -Raw scripts\server_facts.py | ssh HOST python3 - --sudo`; if Python 3 is missing on a minimal target, inspect `sshd -T`, `ss -tulnp`, firewall rules, and `/etc/passwd` manually):

```bash
python3 scripts/server_facts.py                       # this host
python3 scripts/server_facts.py --sudo                # root checks through sudo -n, never prompts
ssh HOST python3 - --sudo < scripts/server_facts.py   # another host, nothing is copied there
```

It returns JSON for SSH, listening sockets, firewall, Docker ports, users and failed units. Each section is `ok`, `partial` or `not-run` with a reason. Report `partial` and `not-run` as unchecked, never as fine. If you only have pasted output, use it and say what it cannot show.

The script does not check file permissions, so run a read-only search for SUID binaries and world-writable files on the root filesystem:

```bash
find / -xdev -type f -perm -4000 2>/dev/null
find / -xdev -type f -perm -o+w 2>/dev/null
```

Check any unexpected hit against package ownership (`pacman -Qo`, `dpkg -S` or `rpm -qf`), because an unowned SUID binary or world-writable file is a stronger risk signal than a standard package file. Without root, `find` silently skips folders it cannot read, so say whether you ran it as root. Because `-xdev` stays on one filesystem, also list the mounted filesystems that you did not check, for example a separate `/home`.

## Judge exposure

A finding needs a path: someone who should not reach something can. Ask or infer what the host is for and which ports should be reachable from where, then report the differences.

- **Effective SSH settings come from `sshd -T`.** `sshd_config` can include drop-in files, the first value wins, and unset options have defaults, so a grep of the main file can report the opposite of the truth. `Match` blocks need `sshd -T -C user=NAME,host=HOST,addr=ADDR`.
- **Password login has two switches.** With `PasswordAuthentication no`, `KbdInteractiveAuthentication yes` plus PAM can still accept a password.
- **Docker-published ports bypass ufw and firewalld input rules.** `0.0.0.0:5432->5432` is reachable even when the firewall lists only 22. Bind it to `127.0.0.1` or a private address, or filter in the `DOCKER-USER` chain.
- **A listening socket is not yet exposure.** Combine bind address, host firewall, and any router or cloud firewall you cannot see. Say which of these you did not check. Check IPv6 separately.
- **Membership in `docker` equals root.** So does a `NOPASSWD` rule for a program that can start a shell or write files.
- Logs: use `journalctl -u sshd` or `-u ssh`. `/var/log/auth.log` does not exist on every distribution.

Rank by who can reach it and what they gain. Unauthenticated access to data or a root shell from the internet is critical. A preference such as a different SSH port is not a finding. `Protocol 2` is obsolete, current OpenSSH has no such option.

## Propose fixes that keep access

For SSH and firewall changes, give the steps in this order:

1. Confirm that key login works for a named user with sudo, before turning off passwords or root login.
2. Keep the current session open. For a remote firewall change, schedule an automatic rollback first.
3. Put SSH changes in a drop-in that sorts before the ones that set the same option. Then run `sshd -t`, and `sshd -T` to see that the value applies.
4. Reload, do not restart. Open a second new session, and only then close the first.

Name what a setting breaks. `AllowTcpForwarding no` stops tunnels, and remote editors depend on them. `MaxAuthTries 3` rejects users whose agent offers many keys.

## Report

Open with an overall health rating and the number of critical findings, then the most serious exposure and whether action is needed now. Suggested urgency (unless the user or organization defines its own SLA): critical immediately with no grace period, high within 24 hours, medium within a week, low when convenient. An unverified or failed fix does not resolve the exposure. For each finding give the severity, the evidence (setting or socket), who can reach it, the fix and how to check it. Then a short **What's Good** section with what is already well configured, without a full inventory of ports and settings unless the user asked for one. End with what was not checked.
