---
name: backup-manager
description: Check whether backups are complete, recent and restorable. Use for backup health checks, restore tests, coverage gaps, retention and 3-2-1 reviews, backup script audits, or NAS, Git and database backups. Reports what was proven by a restore and what is only assumed.
license: MIT
---

# Backup Manager

The question is always the same: if this disk fails today, what is lost and how long does recovery take? Answer that per data set, with evidence. Checks are read-only. Pushes, deletions, retention runs and restores into live data need approval.

## Work from what must survive

Start with the data, not with the backup jobs, because a job list cannot show what nobody backs up. For each data set find: where it lives, each copy, the age of the newest good copy, how much loss is acceptable, and the last successful restore. If the user has no such list, build it from the host (mounts, databases, Compose volumes, home directories, system/service configuration such as `/etc` on Linux/macOS or app data directories on Windows, secrets needed to decrypt the backups) and offer to save it.

## Levels of evidence

State for each copy which level you reached. A lower level never stands for a higher one.

1. **Exists**: a job or a file is there.
2. **Recent**: the newest content is within the acceptable loss. If nobody named one: under 24 h is fresh, up to 72 h is acceptable once you checked that the job still runs, older is stale. A recent timestamp alone can come from a job that wrote an empty or partial archive, so compare size and count with the previous run.
3. **Intact**: checked against a reference made at backup time: `restic check --read-data`, `borg check --verify-data`, checksum manifest verification (`sha256sum --quiet -c MANIFEST` on Linux, `shasum -a 256 -c MANIFEST` on macOS, `Get-FileHash` in PowerShell), `git fsck --full`. Hashing a file without a stored reference proves only that it can be read.
4. **Restored**: written to an isolated directory or a separate database and compared with the source or opened by the application.

Only level 4 supports the sentence "we can restore this". Test the newest copy and one old one.

## Traps

- **Sync and mirrors are not backups.** RAID, Syncthing, OneDrive and `rsync --delete` copy a deletion or encryption by malware to every place. At least one copy needs versions and must not be writable from the machine it protects. If a cloud folder such as OneDrive is synced to a NAS, still check when that sync last succeeded and whether recent files arrived, because a stalled sync leaves the NAS copy behind without warning.
- **Copying the files of a running database gives a broken backup.** Use its dump tool or a snapshot, and restore the dump to test it. A SQLite file with a WAL needs `.backup` or `VACUUM INTO`.
- **A pipeline hides failures.** In `pg_dump | gzip > file` the exit code is the one of `gzip`. Use `set -o pipefail`, write to a temporary name, check it, then rename.
- **Pruning after a failed or incomplete backup** can remove the last good copy. Retention runs only after a clean check.
- **A warning followed by "backup OK"** hides an incomplete backup. A run that misses an expected source, or whose offsite copy is on the same disk as the live data, has failed: log it as failed, exit non-zero and never report OK.
- **An unmounted target** turns the backup into files on the local disk. Checking only that something is mounted (such as `mountpoint -q` on Linux) does not prove it is a separate disk: compare the underlying physical devices for source and target (on Linux: `findmnt -no SOURCE --nofsroot --target DIR` and `lsblk -nso NAME,TYPE DEVICE`; on macOS: `df` and `diskutil info`; on Windows: `Get-Volume` / `Get-Partition` / `Get-Disk`).
- A Git remote contains only pushed refs. Uncommitted and ignored files, LFS objects, issues and settings of the forge are missing. `git push --mirror` also deletes refs on the target.
- The encryption key is stored only on the machine that is backed up.
- A silent job: failure is noticed only if something reports missing success, for example a systemd timer with `OnFailure=` plus a check of the age.
- `tar`, `cp -a` and `rsync -a` store symbolic links that point outside the backed-up tree as links only, so a restore misses their target files even when a test on the same host still resolves the link. Find them (for example `find DATA -type l`), then either back up each target as its own data set or dereference it (`tar -h`, `rsync -L`), and test the restore where the original target cannot be reached or check that no restored link points outside.

## Restore test

Restore into a new empty directory with enough space, never over the source. Compare against the source (for example `diff -r` or `rsync -rcn --delete --itemize-changes SOURCE/ RESTORED/` on Linux/macOS, or `robocopy SOURCE RESTORED /L /E /NJH /NJS` / PowerShell hash comparison on Windows), and explain every difference, since the source may have changed after the backup. Check owners and permissions when they matter. Measure the time. Delete only the directory you created.

Take credentials from the tool's own configuration or environment. Do not put a token in a command line, where it lands in the process list and the transcript.

## Report

Lead with the overall health (**Healthy**, **At Risk** or **Critical**) and the most important data that could not be restored today. Then one row per data set: copies, last backup, integrity result, highest level reached, 3-2-1 met or what is missing, gap. Always raise an alert for `git fsck` errors, an unreachable backup destination, remote forge API, or storage host, and fewer than two copies. Give at most three next steps, starting with the one that removes the largest loss. Do not write "Healthy" when the restore was not tested.
