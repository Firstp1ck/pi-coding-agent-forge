---
name: deployment-automation
description: Deploy, update and roll back Docker Compose stacks. Use for image upgrades, compose-file changes, health checks, failed deploys, restart loops or restart planning. Records the running images first, so a failed update has a way back.
license: MIT
compatibility: Requires Docker Compose v2. The optional snapshot script (`scripts/compose_snapshot.py`) requires Python 3 (`python3`, or `py -3` on Windows).
---

# Deployment Automation

A deployment is done when the new version answers a real request, and it is safe when the way back was prepared before the change. Reviewing or planning a deployment runs nothing that changes the host. Starting, stopping, pulling and pruning need approval for this stack.

## Update a stack

Work on the machine that runs Docker. Run the script from this skill's directory.

1. **Read the change.** Compare the versions in the release notes for migrations and removed settings. Check the result with `docker compose config --quiet`. The full output of `config` prints secrets.
2. **Back up data** when the update can migrate it. An older image often cannot read a migrated database, so without a backup there is no rollback. Say this before the update.
3. **Record the running images** (`python3`, or `py -3` on Windows):

   ```bash
   python3 scripts/compose_snapshot.py --project-directory DIR
   ```

   It tags each image, writes an override file and prints the exact `rollback` command. Exit 1 means the snapshot has gaps, listed under `warnings`. Copy changed compose and env files too, or note the Git commit.
4. **Pull, then start and wait:**

   ```bash
   docker compose pull
   docker compose up -d --wait --wait-timeout 180 SERVICE...
   ```

5. **Verify** with a request that uses the changed part and its database. Then check that `RestartCount` stays at the same value and read the logs since the start.
6. **On failure**, save the logs, run the `rollback` command and verify again. If data was migrated, restore the backup first.

When you write a compose service, pin the image to a specific version tag instead of `latest`, prefer named volumes over bind mounts unless the service or backup workflow requires bind mounts, set `TZ=Etc/UTC` unless the application expects a local timezone, and set `restart: unless-stopped` or `always`. Limit log size with `max-size` and `max-file` on the `json-file` driver so logs do not fill the disk, and set memory and CPU limits for critical services. A version tag can still move when an image is rebuilt, so record the running images before an update anyway.

## Traps

- **There is no way back without step 3.** After `pull`, a tag such as `latest` or `16` points to the new image. The old one is untagged, and `docker image prune` deletes it. The compose file still looks the same, so going back to "the old file" starts the new image.
- `--wait` checks the healthcheck. A service without one counts as ready when its container runs, so its success proves little.
- `--wait` exits 1 when a one-shot service finishes, even with code 0, and it stops waiting for the others. Name the long-running services.
- `docker compose images` shows the images of existing containers, so it does not change after a pull.
- `docker compose restart` does not apply changes to the compose file or environment. Use `up -d`.
- A healthcheck runs inside the container. `curl` is missing in many images, and then a healthy service is reported as unhealthy.
- `depends_on` waits for a healthy service only with `condition: service_healthy`.
- Ports published as `8080:80` listen on all interfaces (and on Linux hosts, bypass `ufw` and `firewalld` input rules). Use `127.0.0.1:8080:80` behind a reverse proxy.

## Deleting things

`down -v`, `volume prune` and `system prune --volumes` delete data. `image prune -a` deletes the rollback images. None of them is routine cleanup. List what would go (`docker system df -v`, `docker volume ls -f dangling=true`), name it, and ask. Do not add `--remove-orphans` without saying which containers it removes.

## Report

Say first whether the new version runs. Then give the versions or digests before and after, the request that proved it, and the rollback command. List what you did not check.
