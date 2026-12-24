---
name: arch-linux-local
description: Diagnose Arch Linux and Arch-based systems (EndeavourOS, CachyOS, Manjaro and others) from system evidence and the offline ArchWiki - pacman, signatures, boot and initramfs, systemd, networking, audio, GPU, Bluetooth, filesystems. Not for Hyprland config or for hardening a server.
license: MIT
---

# Arch Linux Local Troubleshooting

Find the cause on the system first, then use the wiki to explain it and choose the fix. A wiki page shows what usually goes wrong, not what went wrong here.

## 1. Collect evidence

Identify the distribution from `/etc/os-release` and host package/bootloader evidence. If you cannot inspect the machine or `/etc/os-release` is unclear, ask which Arch-based distribution is running (or state standard Arch Linux as an explicit assumption). Run the first `archwiki_search` now too, before any web search. Then read the log for the failing unit or the failing boot. For something that worked before, ask what changed:

```bash
journalctl -b -1 -p warning..alert --no-pager     # previous boot, for a crash or hang
grep -E '\[ALPM\] (upgraded|installed|removed)' /var/log/pacman.log | tail -60
```

Compare the running kernel (`uname -r`) with the installed one. After a kernel upgrade without a reboot, modules for the running kernel are gone, which looks like broken Wi-Fi, USB or a failed mount.

On a derivative, read `references/arch-based-distros.md` and the matching file in `references/distros/` before naming a package, repository or initramfs tool. EndeavourOS uses dracut by default, so `mkinitcpio` advice from the wiki can be wrong there.

## 2. Find the passage

With the wiki tools: `archwiki_search` (`limit: 5`, snippets off), then `archwiki_extract` with an exact heading from `archwiki_sections`. Ask for 40 to 80 headings, and for 2 to 5 sections with 4000 to 8000 characters. Use `archwiki_related` when the problem spans several subsystems. Without them, the same pages are HTML files:

```bash
rg -il 'signature is unknown trust' /usr/share/doc/arch-wiki/html/en
```

The offline copy is as old as its package (`pacman -Q arch-wiki-docs`). For a recent breakage or a package rename, check the online wiki or Arch news as well. If the package is missing or its folder is empty, say so, give `sudo pacman -S arch-wiki-docs` (or `/archwiki-local-setup`, which needs root or sudo without a password), and stop the local troubleshooting. Use the online wiki only if the user prefers that. After an update of the package, run `/archwiki-smoke-test`.

An extract with `truncated: true` or a non-zero `omittedSectionCount` is partial, so say so when it lowers your confidence. Read the rest before saying that the page has no answer.

## 3. Propose the fix

- Never suggest `pacman -Sy <package>` as a general install step. Partial upgrades are unsupported and can break libraries. Use `checkupdates` to see pending updates without touching the database.
- Fix signature errors through the keyring or clock. Do not lower `SigLevel`.
- Look for `.pacnew` files when a service fails after an upgrade.
- Give the way back for anything that affects boot: the fallback kernel, a live USB, or the snapshot to restore.

Diagnosis is read-only. Ask before installing, removing or upgrading packages, changing units or files in `/etc`, rebuilding an initramfs, touching the bootloader, or deleting a lock file.

## Answer

Lead with the cause and the evidence for it. Say whether it is confirmed by a log line or only likely, and give the check that would settle it. Then give the fix, how to verify it, and the source:

```txt
Source: /usr/share/doc/arch-wiki/html/en/Pacman/Package_signing.html - Signature is unknown trust
```
