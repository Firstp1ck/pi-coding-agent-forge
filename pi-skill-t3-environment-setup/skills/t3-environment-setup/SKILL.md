---
name: t3-environment-setup
description: Set up or reconnect T3 Code environments on remote hosts using a saved .env registry, SSH administration, Tailscale HTTPS, and Remote link. Use for Linux, Sailfish OS, macOS, and Windows host setup; Windows deployment is untested.
---

# T3 environment setup

Run agents on the selected host and control them from the user's existing T3 client through a saved HTTPS Remote link. Reuse working installations. A setup request covers installing missing prerequisites and configuring the selected environment; it does not imply a system-wide upgrade, firmware update, reboot, replacement of existing routes, or copying provider credentials from another device.

## Load a saved host

Resolve this skill's directory once. Helpers live in `scripts/`; the default registry is `.env` at the package root, two directories above this skill. All commands also accept `--env-file PATH` before the subcommand. Use `python3` on Unix or `py -3` on Windows, with Python 3.10+.

```sh
python3 scripts/environments.py list
python3 scripts/environments.py show example
python3 scripts/environments.py probe example --client-url http://127.0.0.1:3773
```

These commands run from the skill directory. `probe` checks verified TLS, HTTP 200, a T3 descriptor, and the controlling client's protocol when a client URL is supplied. A failed probe reports the failed check; it does not install or change anything. For a remote-only client without a local server, obtain its protocol/version from the app rather than inventing a loopback URL.

For a new host, use `save`; see [the registry reference](../../TECHNICAL.md). The registry contains addresses, usernames, OS hints, provider names and service ports only. Never store passwords, SSH private keys, API tokens, Tailscale auth keys, pairing credentials or pairing URLs. Never `source`, `eval`, or execute the `.env`. Pass helper output as data, quote paths, and use argument arrays for SSH. Do not overwrite a saved record unless updating it is requested.

## Inspect before changing anything

Identify the **controller** OS/version and the **target** OS/architecture independently. Shell location does not identify the client. The stored OS is a hint; verify it on the target. Read [platform procedures](references/platforms.md) for the relevant OS only.

1. Check Tailscale on both devices: installation, daemon/service state, signed-in identity, target membership, DNS name, reachability, tailnet policy and HTTPS availability. Inspect `tailscale status --json` and `tailscale serve status --json`, reporting only needed fields. Verify SSH access as the saved normal user. Request missing credentials through the harness's private secret tool; do not ask for passwords in chat or save them in the registry. Investigate changed SSH host keys instead of disabling verification.
2. If Tailscale, SSH, or T3 is missing/broken, repair that prerequisite using the platform procedure and current official documentation. If Tailscale is absent and there is no alternative reachable administration address, give the user installation/sign-in links and resume after the device becomes reachable. Do not claim SSH can bootstrap an unreachable machine.
3. Inspect the installed T3 launcher/version, **running** backend version, actual T3 home and its state directory, bind address, service owner/startup mechanism, service configuration/drop-ins, free disk, and provider CLIs in the service's PATH. Distinguish the T3 home (`T3CODE_HOME`/`--base-dir`) from its `userdata` subdirectory; carry the verified home into every stateful CLI operation rather than trusting an SSH shell's defaults. T3 can be managed by the desktop app, a service, or a manual launcher. Reuse its owner and avoid starting a competing backend. Check enabled provider authentication, including `codex login status` when available. Never print provider auth files. Preserve existing containers and application routes as a baseline.
4. Before any T3 restart/update, check active runs through available T3 tools and process/service evidence. Where the state database is available, run `scripts/backup.py inspect --state-dir <actual-state-dir>` **on the target**. Nonzero status, unknown schema or active runs block a restart until resolved. A database check alone does not establish that terminals or unrelated agent processes are idle. Recheck immediately before restarting; do not interrupt active work without explicit authorization.

## Preserve state and test compatibility

For an existing installation, make a backup before changing T3, service files or Serve routes. Run `scripts/backup.py create` on the target with its real state directory and an explicitly private backup root. Preserve the launcher, service files/drop-ins or launchd plist/Scheduled Task export using repeated `--preserve PATH`. Save the Serve JSON alongside the backup without dumping secrets into chat. See the platform reference for commands.

The helper uses SQLite's backup API and verifies `PRAGMA quick_check`. It backs up `statev2.sqlite` and selected settings, with a bounded deadline. Do not copy the live database or WAL files as an SQLite backup. Do not back up `server-owner.sqlite`: it is an ephemeral ownership lock held for the backend's lifetime and can block online backup. Verify any other durable database separately with the same API. On Windows, verify the backup directory's ACL restricts access to the intended user. Retain old runtimes for recovery.

Test the installed versions first. Compare orchestration protocol versions and complete an authenticated Remote link connection. Different nightly dates alone do not require an update or downgrade. When the current combination works, keep it unless the user requests an exact pin. If the protocol is incompatible, use the client version shown by the actual controlling app:

```sh
~/.local/bin/t3 update <client-version> --base-dir <actual-t3-home> --yes
```

Check that CLI version's help before adding flags. An explicitly requested older pin may need `--allow-downgrade`; assess database compatibility first. Never delete migrations or replace live data to force a downgrade. If compatibility cannot be established, stop the version change and explain the safer client/host update choice. An update can restart a service. For a manual/desktop-managed server, preserve its launch method and restart only when idle and authorized. Verify the version in runtime metadata and the actual running process, not only `t3 --version`. On failure, inspect logs and restore the prior runtime/service configuration; restore a database only after stopping the server and protecting any post-backup work.

## Configure HTTPS without taking over another service

Read the existing Serve JSON first. Derive the requested HTTPS port from the saved endpoint and verify its hostname matches the target's Tailscale DNS name. Check local T3 health before proxying it. Bind the backend to loopback where the existing deployment permits, and persist that setting in its actual startup configuration.

If the exact route already proxies to the intended backend, leave it. If the port/path is occupied by another service, preserve it and use a separate free HTTPS port, updating the endpoint record within the user's setup scope. Do not run `tailscale serve reset`, use Funnel, replace port 443 blindly, or remove unrelated routes.

```sh
# Run with the platform's required elevation. Substitute verified ports.
tailscale serve --bg --https=<https-port> http://127.0.0.1:<t3-port>
```

If HTTPS/MagicDNS needs tailnet-admin approval, give the user the approval link Tailscale prints. Re-read Serve configuration and verify both the T3 route and every preserved URL. Never bypass certificate verification to declare success.

## Pair the real client

When the user asks to connect a client or requests pairing links, generate fresh credentials and return complete, ready-to-paste pairing URLs by default. Use available host access yourself; do not make the user run commands or assemble an endpoint and code when you can produce the URL. Existing desktop pairings do not authorize a new mobile client: create a fresh one-time link for each new client and host. Keep Tailscale connected on the receiving device to the same tailnet.

Generate as the target's normal T3 user, only when the user is ready:

```sh
~/.local/bin/t3 auth pairing create --base-dir <actual-t3-home> --base-url <https-endpoint> --ttl 10m --json
```

Use the installed CLI's equivalent if flags differ. `--base-dir` is the verified T3 home, not the saved `STATE_DIR`: for state `/srv/t3-host/userdata`, pass `/srv/t3-host`. `--base-url` only formats the link and does not select its credential store. If SSH is unavailable on an already working Mac, give the user this command with its verified paths to run in their terminal, then have them paste its returned URL into the controlling app. Do not enable Remote Login or alter the Mac merely to mint a credential. Capture the one-time credential without logging full output. Provide the returned short-lived `pairUrl` directly in a copyable reply, its expiry, and separate endpoint/code only if needed. This is an intentional one-time handoff to the user. Do not persist it in `.env`, notes, reports, screenshots, shell history or committed files. Revoke an unused credential when practical, or let its short TTL expire.

Return each host's actual `pairUrl` in its own labeled copyable code block, followed by its expiry with an explicit timezone. Never return a placeholder or an old token. When several hosts are requested, provide their URLs together without requiring a confirmation between hosts. If host access is unavailable, request missing credentials privately or give the exact host-side command as a fallback.

On desktop, open **Settings → Environments → Add environment → Remote link**. Some versions call the section **Connections**. Paste the full pairing URL into **Host** to fill both fields, then add the environment. On mobile, open **Settings → Environments → +**, paste the complete URL into **Host**, leave **Pairing code** empty, and tap **Add environment**. Do not open that URL in a browser as a substitute for saving the connection.

**On macOS, do not use computer use, GUI scripting, screenshots or browser automation to operate the Mac app.** Administer a Mac target through SSH/CLI and give the user installation/sign-in/pairing links for interactive steps. This also applies when a Mac controls a Linux or Windows target. On other controllers, use app controls only if the available tools truly operate that app; otherwise give the same manual link flow. A server clipboard is not the user's client clipboard. Do not use clipboard transfer unless it is confirmed to reach the client.

An automated web-client test is useful compatibility evidence, but its saved connections are separate from the desktop or mobile app. Server-to-server linked environments and desktop-managed SSH are also different mechanisms; neither replaces the requested Remote link. Confirm the saved connections in the intended client after handing over the URLs.

## Verify and report

Confirm in the intended client, directly when supported or through user confirmation:

- Both the environment and its saved route show **Connected**, **Tailscale HTTPS**, **In use**. Each new record has only the intended HTTPS/WSS route; preserve unrelated connections.
- Saved connections reconnect after reopening settings or reconnecting. Use actual saved-profile evidence when accessible; do not decrypt private catalogs merely to inspect them.
- From the controller, the endpoint returns HTTP 200 with certificate verification enabled. T3 authentication, remote project/provider loading and running host version agree with the target. Do not claim a provider inference run was tested if only authentication was checked.
- Existing HTTPS services, SSH, Tailscale, service persistence and previously running containers remain healthy. Report missing provider sign-ins, untested platform steps, reboot requirements and any manual step still pending.

Update host metadata in `.env` only with non-secret values established by this run. Report what was reused or changed and the verified backup location. Do not mark setup complete while pairing, authentication or persistence remains unresolved.

## Optional system maintenance

Run OS upgrades only when requested. On Debian/Pi, follow [the maintenance procedure](references/platforms.md#debian-and-raspberry-pi-maintenance): refresh indexes, simulate, then use `apt-get --with-new-pkgs --no-remove upgrade` in a bounded transient systemd service. Treat bootloader flashing and rebooting separately. A working connection does not require a firmware update.
