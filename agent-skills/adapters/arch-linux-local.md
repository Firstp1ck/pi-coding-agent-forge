Diagnose Arch Linux and Arch-based systems (EndeavourOS, CachyOS, Manjaro and others) from system evidence and the official ArchWiki, online first with an offline fallback - pacman, signatures, boot and initramfs, systemd, networking, audio, GPU, Bluetooth, filesystems. Not for Hyprland config or for hardening a server.

Find the cause on the system first, then use the wiki to explain it and choose the fix. A wiki page shows what usually goes wrong, not what went wrong here.

## Target and sources

Identify the distribution from `/etc/os-release` on the target and compare the running kernel (`uname -r`) with the installed one. After a kernel upgrade without a reboot, modules for the running kernel are gone. For something that worked before, check what changed in the failing unit's log and `/var/log/pacman.log`.

- Official: `wiki.archlinux.org`, and `archlinux.org` for news and package pages. The wiki describes current Arch, so check the page date and recent news after a package rename.
- On a derivative, read [the distribution notes](references/arch-based-distros.md) and its linked file before you name a package, repository, init system or initramfs tool. Use that distribution's own documentation where it differs from Arch: [EndeavourOS](references/distros/endeavouros.md), [CachyOS](references/distros/cachyos.md), [Manjaro](references/distros/manjaro.md), [Garuda](references/distros/garuda.md), [Artix](references/distros/artix.md), [BlackArch](references/distros/blackarch.md).
- More search terms are in [query expansions](references/query-expansions.md).

---

The local copy is the English HTML of the `arch-wiki-docs` package in `/usr/share/doc/arch-wiki/html/en/`. It is as old as the package. Other distributions' documentation is not in it.

If you cannot run the helper, search `*.html` in that directory with the host's file search for one literal term. Do not follow links out of it or load external resources. Open at most five pages and read the page content, not the contents list.

---

## Safety

Diagnosis is read-only. Ask before you install, remove or upgrade packages, change units or files in `/etc`, rebuild an initramfs, touch the bootloader or delete a lock file. The full list is in the [safety rules](references/safety-rules.md) and the [troubleshooting policy](references/troubleshooting-policy.md).

- Never suggest `pacman -Sy <package>` as a general install step. Partial upgrades are unsupported. Use `checkupdates` to see pending updates.
- Fix signature errors through the keyring or clock. Do not lower `SigLevel`.
- Look for `.pacnew` files when a service fails after an upgrade.
- Give the way back for anything that affects boot, such as the fallback kernel, a live USB or a snapshot.
