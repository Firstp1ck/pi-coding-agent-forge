---
name: t3-environment-setup
description: Set up, update, reconnect or pair a T3 Code environment on a remote Linux, Sailfish OS, macOS or Windows host over SSH and Tailscale HTTPS, and save it as a Remote link in the user's T3 client. Windows deployment is untested.
license: MIT
compatibility: Helper scripts (`scripts/environments.py`, `scripts/backup.py`, `scripts/serve_route.py`) require Python 3.10+ (`python3`, or `py -3` on Windows).
---

# T3 environment setup

Agents run on the chosen host, and the user controls them from an existing T3 client through a saved HTTPS Remote link. Order of work: **inspect → back up → install or update → serve → pair → verify**. Skip what already works. A request for pairing links alone needs only a quick inspection and the pairing step.

A setup request covers missing prerequisites and the selected environment. It does not cover a system upgrade, firmware, a reboot, replacing existing routes, or copying provider credentials from another device.

Read [platform procedures](references/platforms.md) for the target's OS section when you reach inspection.

## Load the host

Run from this skill's directory with Python 3.10+ (`py -3` on Windows):

```sh
python3 scripts/environments.py list
python3 scripts/environments.py show example
python3 scripts/environments.py probe example --client-url http://127.0.0.1:3773
```

`probe` checks TLS, HTTP 200, the T3 descriptor and the protocol against the client. For a client without a local server, get its version from the app; do not invent a loopback URL. Use `save` for a new host and `--replace` only when an update is requested. The default registry lives in the user's config directory (`~/.config/t3-environment-setup/environments.env` on Linux/macOS, `%APPDATA%\t3-environment-setup\environments.env` on Windows), or pass `--env-file PATH` before the subcommand; its fields are in [the registry reference](references/registry.md).

The registry holds addresses, usernames, OS hints, provider names and ports. Never store passwords, keys, tokens or pairing URLs in it, and never `source` or `eval` it.

## Inspect

The controller (the user's T3 client) and the target are different machines. Your shell can be on either, or on neither. Verify the target's OS instead of trusting the saved hint.

1. **Access.** Check Tailscale on both devices, and SSH as the saved normal user. Request a missing credential through the harness's private secret tool, not in chat. Investigate a changed SSH host key; do not disable the check. If the host is unreachable and has no Tailscale, SSH cannot repair that: give the user the install and sign-in links and continue when it appears.
2. **T3.** Find the launcher, the **running** backend's version, its bind address, and who starts it: desktop app, service or manual launch. Keep that owner, because a second backend would compete for the same state.
3. **T3 home.** Find the real one from the running service. `T3CODE_HOME` and `--base-dir` name the home; `userdata` below it is the state directory. An SSH shell's defaults can differ from the service's.
4. **Providers.** Check that the service's PATH finds the provider CLIs and that they are signed in, for example with `codex login status`. Never print auth files.
5. **Baseline.** Note running containers and Serve routes, so you can show later that they still work.

## Back up before a change

Back up before changing T3, service files or Serve routes. Copy or stream `scripts/backup.py` from this skill's directory onto the target (see [platform procedures](references/platforms.md)) and run it **on the target** (`python3`, or `py -3` on Windows):

```sh
python3 /path/to/backup.py inspect --state-dir <state-dir>
python3 /path/to/backup.py create --state-dir <state-dir> --backup-root <private-dir> \
  --preserve <launcher> --preserve <service-file>
```

Save the Serve JSON beside the backup. Never copy the live database or its WAL files as a backup: the copy can be corrupt. Leave out `server-owner.sqlite`, a lock the running backend holds.

**Before every restart**, run `inspect` again. A nonzero exit, an unknown schema or an active run blocks the restart. A clean result says nothing about open terminals or other agents, so check those too. Interrupting active work needs the user's explicit permission.

## Install or update

Install missing parts with the platform procedure. For an existing T3, test the current versions first. Different nightly dates are no reason to update; an incompatible orchestration protocol is. Then run the discovered launcher (`<t3-launcher>`, for example `~/.local/bin/t3`, `t3`, or `t3.exe`) with the version the controlling app shows:

```sh
<t3-launcher> update <client-version> --base-dir <t3-home> --yes
```

An update can restart the service, so the restart rule applies. An older pin may need `--allow-downgrade`; check first that the older version can read the database. Never delete migrations or replace live data to force a downgrade. If you cannot establish compatibility, stop and explain which side is safer to update.

Verify the version in the running process, not only `t3 --version`. After a failure, read the logs and restore the previous runtime and service files. Restore a database only with the server stopped and the newer work saved.

## Serve over HTTPS

Check that T3 answers locally and, where the deployment permits, binds to loopback in its startup configuration. Then check the port from the saved endpoint:

```sh
<ssh_argv from show> tailscale serve status --json \
  | python3 scripts/serve_route.py --https-port <https-port> --t3-port <t3-port>
```

- `configured`: leave the route alone.
- `free`: add it on the target with `tailscale serve --bg --https=<https-port> http://127.0.0.1:<t3-port>`.
- `occupied`: another service uses it. Choose a free port and update the saved endpoint.

Do not run `tailscale serve reset`, use Funnel, replace port 443 blindly, or remove unrelated routes. If HTTPS needs approval by the tailnet admin, pass on the link Tailscale prints. Afterwards read the configuration again and test T3 and every preserved URL with certificate verification on.

## Pair the client

Each client needs its own one-time link; an existing desktop pairing does not cover a phone. Create the link yourself using the discovered `<t3-launcher>`, as the target's normal T3 user, when the user is ready to paste it:

```sh
<t3-launcher> auth pairing create --base-dir <t3-home> --base-url <https-endpoint> --ttl 10m --json
```

`--base-dir` is the T3 home, not the saved `STATE_DIR`: for `/srv/t3-host/userdata` pass `/srv/t3-host`. A wrong path creates a valid-looking code in a store the server does not use. `--base-url` only formats the link.

Reply with the complete `pairUrl` for each host in its own labeled code block, and its expiry with timezone. Several hosts go in one reply. Use a clipboard only when you confirmed that it reaches the user's client; the host's clipboard does not. The link is a credential: this reply is the only place for it, not logs, notes, screenshots or `.env`. If you have no access to the host, give the user this command with the verified paths. Do not enable Remote Login on a Mac only to create a link.

Tell the user where to paste it, with Tailscale connected to the same tailnet:

- **Desktop:** Settings → Environments (or Connections) → Add environment → Remote link. Paste the full URL into **Host**.
- **Mobile:** Settings → Environments → **+**. Paste the full URL into **Host**, leave **Pairing code** empty, tap **Add environment**.

Opening the URL in a browser does not save the connection in the app. A web client, a server-to-server link and desktop-managed SSH are separate too.

Prefer SSH and CLI operations on every controller, and hand links to the user for interactive sign-in or pairing steps rather than using GUI scripting, screenshots, or browser automation (especially on macOS, where TCC permissions and foreground focus-stealing apply).

## Verify and report

Setup is complete when all of this is observed, by you or confirmed by the user:

- The intended client shows **Connected**, **Tailscale HTTPS**, **In use**, and reconnects after it is reopened. Its saved profile has only the intended HTTPS/WSS route, and other connections are unchanged. Never decrypt a private catalog to check this.
- The endpoint returns 200 with certificate verification, and projects and providers load. HTTP 200 alone does not prove that sign-in works, and provider sign-in does not prove that a run works.
- The service survives the end of your SSH session. Earlier routes and containers still run.

Report what you reused and changed, the backup location, and every step that is untested or waits for the user. While pairing, sign-in or persistence is open, say that setup is not complete. Update the saved host only with values you verified.

Run OS upgrades only when requested, with [the Debian and Raspberry Pi procedure](references/platforms.md#debian-and-raspberry-pi-maintenance).
