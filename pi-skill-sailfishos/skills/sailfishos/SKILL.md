---
name: sailfishos
description: Operate, diagnose or develop for Sailfish OS phones, including BusyBox shell, pkcon/RPM/SSU packages and repositories, devel-su, systemd user services, Sailjail, Qt/QML apps, AppSupport, SSH and SDK builds. Not for the Android side of other phones or desktop Linux.
license: MIT
compatibility: Readable by Agent Skills-compatible harnesses on a device or connected host. Helpers require POSIX sh and common device utilities; package queries require pkcon.
metadata:
  version: "0.1.0"
---

# Sailfish OS operations

Sailfish looks like desktop Linux until a command behaves differently: Bash may be BusyBox, package queries can succeed with no result, and a service restart can end a phone call. Check the real device first, then use only what it has.

## Start with the inventory

Decide where the command runs: phone, SDK build target, emulator or your computer. An inventory of the computer says nothing about the phone.

```sh
# On the phone
/bin/sh <skill-directory>/scripts/inspect.sh
# From a computer, for a host that is already set up in SSH; nothing is copied to the phone
# (On Windows PowerShell: Get-Content -Raw <skill-directory>\scripts\inspect.sh | ssh -o BatchMode=yes HOST /bin/sh -s)
ssh -o BatchMode=yes HOST /bin/sh -s < <skill-directory>/scripts/inspect.sh
```

It shows the OS, shell links, tools, repositories with credentials redacted, storage and some service states. It changes nothing, and exits 1 if the system is not Sailfish OS. The output still contains the user name, versions and mounts, so read it before sharing it.

Do not assume the user is `defaultuser` or `nemo`, or that a tool, repository or version from another phone exists here. For a question that needs no device, answer from the references and say what was not checked on the phone.

## Shell and root

- A file named `/bin/bash` may be BusyBox rather than GNU Bash. Write POSIX `sh`. Do not use arrays, `[[ ]]`, `shopt`, brace expansion, `grep -P`, `find -printf` or `date -d` without checking.
- Each shell tool call may run in a separate process. Put dependent `cd`, `export` and commands into one call, and do not expect root to persist.
- Do not install Bash or coreutils only to make a snippet work, and never replace `/bin/sh` or root's shell.
- For authorized root work, give `devel-su` the program directly: `devel-su /bin/sh /absolute/path/script ARG`. Do not treat `devel-su -c` as standard su syntax. For a shell expression, write `devel-su /bin/sh -c 'command'`.
- `devel-su` asks for a password. If nobody can type it, stop after one failure and give the user the exact command. Do not ask for the password in chat or change PAM or Polkit.

More differences and paths: [shell and paths](references/shell-and-paths.md).

## Packages and repositories

```sh
/bin/sh <skill-directory>/scripts/package-available.sh PACKAGE [PACKAGE ...]
# On Windows PowerShell: Get-Content -Raw <skill-directory>\scripts\package-available.sh | ssh -o BatchMode=yes HOST /bin/sh -s -- PACKAGE
ssh -o BatchMode=yes HOST /bin/sh -s -- PACKAGE < <skill-directory>/scripts/package-available.sh
```

Exit 0: every name is installed or available. 3: at least one is missing. 2: invalid name. 1: the query failed, so availability is unknown. A zero pkcon exit status with empty Results is not availability proof; the helper handles that. It reads cached metadata, which can be old. A query can start PackageKit; that is not a fault.

Before an install, repository or OS change, read [packages and repositories](references/packages-and-repositories.md). In short:

- Use `pkcon` on the phone and read its list of removals before confirming. A direct RPM install skips dependency solving.
- Change repositories with `ssu`. Do not edit the repository files it generates.
- Chum and OpenRepos are community services. A downloaded RPM does not mean that its repository is active.
- An install request is not a request for an OS upgrade.

## Services, apps and builds

- Lipstick, audio and most app services belong to the user's systemd manager: `systemctl --user` as the phone user, not as root. An inactive unit is an observation, not yet a fault.
- Reproduce an app problem under Sailjail. Starting the binary directly bypasses the sandbox and can hide a permission problem. Do not fix it with recursive `chmod` or by disabling the sandbox.
- Find the launcher command in the RPM's files and its `.desktop` entry. Never `eval` the `Exec` line.
- An AArch64 binary for desktop Linux or Android does not have to match the phone's glibc and Qt. Build with the SDK target for the installed release.

Read [services and diagnostics](references/services-and-diagnostics.md) or [apps and development](references/apps-and-development.md) for the part you need.

## Changes that can cost the device or the connection

OS upgrades and downgrades, release, domain or RnD changes, flashing, reset, partitions, encryption, bootloader, kernel, forced RPM operations, database rebuilds, permanent power settings and bulk deletion need the exact target, current official instructions, a backup, enough storage and battery, and a way back. Do not skip mandatory stop releases.

A restart of network, USB, UI, modem or audio can cut the SSH session or a call. Name that effect and the way to reconnect, and do it only when the request covers it.

Do not print SSU credentials, environment values, SSH keys, accounts, contacts, messages or AppSupport app data.

## Report

After a change, read back the state and repeat what the user originally wanted to do. Keep three groups apart: verified on this phone, prepared but not run, and taken from documentation. Include commands, paths, failures and checks you left out. The evidence for documented claims is in [sources](references/sources.md). What to record per device is in [capability checks](references/capability-checks.md).
