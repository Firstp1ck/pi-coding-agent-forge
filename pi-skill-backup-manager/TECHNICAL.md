# Technical reference: Backup Manager

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for backup health checks, restore testing, NAS/Gitea backup integrity, 3-2-1 strategy review, backup script audits, or verifying repositories and archives can be restored safely.

## Install

```bash
pi install npm:@firstpick/pi-skill-backup-manager
```

## OMP compatibility

OMP 19.2.1 can link a local checkout with `omp plugin link /path/to/pi-skill-backup-manager`. The link is stored in your OMP user configuration and is available across projects. Keep the checkout at that path. The skill is instruction guidance; delivery does not guarantee that an agent follows it. Review proposed commands and approve mutations separately. Pi installation remains available as shown above.

## Requirements and safety

Depending on the target, checks may require Git, SSH, `rsync`, `sha256sum`, or your backup tool, such as restic or Borg. Confirm availability before relying on the included examples.

Use HTTPS for API access and pass credentials through protected environment/configuration, never copied chat or command output. Inventory and checksum checks can be read-only; temporary-tree deletion, restore writes, remote pushes, and force pushes are mutating actions and require explicit approval. Perform restore tests in isolated storage and verify the restored result before replacing production data.

## Example view

```text
User: Audit this NAS and repository backup plan using read-only checks. Do not push, delete, or restore anything; give me an isolated restore-test plan.
Agent: Reviews coverage and prerequisites without mutation, then proposes a separately approved restore test.
```
