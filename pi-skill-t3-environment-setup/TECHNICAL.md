# T3 environment setup reference

[Back to README](README.md) · [Contributor guide](DEVELOPMENT.md)

## Registry location and commands

The default registry lives in your user configuration directory (`~/.config/t3-environment-setup/environments.env` on Linux/macOS, `%APPDATA%\t3-environment-setup\environments.env` on Windows, or `T3_ENVIRONMENTS_FILE`). To share or select another registry, pass `--env-file /path/to/private/.env` before the command. Copy the private file separately when moving machines; Git and npm intentionally do not carry it.

Run the following commands from the skill directory. On Windows, replace `python3` with `py -3`.

```sh
python3 scripts/environments.py list
python3 scripts/environments.py show example
python3 scripts/environments.py probe example --client-url http://127.0.0.1:3773
python3 scripts/environments.py --env-file /path/to/private/.env list
```

`list` gives saved names, OS hints and endpoints. `show` returns connection metadata and SSH arguments as JSON. `probe` makes read-only HTTP requests, verifies HTTPS certificates and compares the target's protocol to the supplied client's protocol. It does not authenticate, pair, install software or change services. Different version strings with matching protocols can pass this check; an authenticated client connection is still required.

Save a new record:

```sh
python3 scripts/environments.py save example \
  --host device.example.ts.net --user agent --os linux \
  --endpoint https://device.example.ts.net:8443/ \
  --preserve-urls https://device.example.ts.net/
```

Use `--replace` only for an intentional update to an existing record. Saving normalizes formatting and removes comments; it retains other valid records. Keep edits single-writer. Unknown keys and duplicate records are errors rather than silently ignored data.

## Saved values

`T3_ENVIRONMENTS` lists unique lowercase names separated by commas. A name starts with a letter and contains up to 32 letters, digits or underscores. Each host uses the prefix `T3_<UPPERCASE_NAME>_` and these fields:

| Field | Meaning | Default |
| --- | --- | --- |
| `SSH_HOST` | IP address, DNS name or SSH alias without shell options | Required |
| `SSH_USER` | Normal account that owns T3 | Required |
| `SSH_PORT` | SSH administration port | `22` |
| `OS` | `linux`, `sailfish`, `macos` or `windows`; verified again at setup | Required |
| `ENDPOINT` | Root HTTPS address of the T3 environment | Required |
| `T3_PORT` | Local backend port behind Tailscale Serve | `3773` |
| `STATE_DIR` | Expected target data directory; checked against the running service | `~/.t3/userdata` |
| `PROVIDERS` | Comma-separated provider names to check | Empty |
| `PRESERVE_URLS` | Other root HTTPS services to keep available | Empty |

Use bare single-line values or quote them. Double-quoted values use JSON escapes; single-quoted values are literal. There is no shell expansion, interpolation, `export`, multiline value or inline comment syntax. On Windows, a literal single-quoted path avoids backslash escaping, for example `'C:\Users\agent\.t3\userdata'`. `STATE_DIR` is metadata, not a path the helper accesses on the controller.

Credentials, query strings and fragments are forbidden in endpoints. The example file uses placeholders. Private saved host details belong only in your ignored `.env`. POSIX saves use mode 0600; verify Windows ACLs separately. Registry output contains private host addresses and usernames, so review it before sharing it publicly.

## Backups

The backup helper runs on the target. Its state path must identify the actual running T3 data directory. The backup root must be outside that directory.

```sh
python3 scripts/backup.py inspect --state-dir /path/to/userdata
python3 scripts/backup.py create --state-dir /path/to/userdata \
  --backup-root /private/backups --preserve /path/to/service-file \
  --preserve /path/to/launcher --timeout 120
```

`inspect` blocks a restart when it finds unfinished T3 runs or cannot recognize the run schema. It cannot establish that terminals or other agents are idle. `create` backs up the main database through SQLite's backup API, checks its integrity, copies available settings, and preserves the extra files or configuration directories you select. It does not stop T3. The timeout bounds SQLite copying and integrity checking; keep preserved configuration files small and use an outer process timeout when copying external files may block.

The saved `STATE_DIR` names the `userdata` directory used by the backup helper. T3 CLI `--base-dir` instead names the T3 home that contains `userdata`. Pairing and other stateful CLI commands must use the running service's verified home. A pairing URL's HTTPS address does not select which host-side credential store receives the token.

Successful backups include a manifest and `quick_check: ok`. Failed attempts retain an `INCOMPLETE` marker so they cannot be mistaken for verified backups. The helper excludes the ownership-lock database. It rejects explicit raw SQLite/WAL files passed through `--preserve`. Preserve other durable SQLite databases through their own API backup. Backups may contain private settings and authentication state; restrict access and do not commit them.

## Checking an HTTPS port

This check shows whether a port is safe for T3 before a route is added. It reads the Serve status printed on the target and changes nothing.

```sh
ssh agent@device.example.ts.net tailscale serve status --json \
  | python3 scripts/serve_route.py --https-port 8443 --t3-port 3773
```

`configured` means the route already points to T3. `free` means no Serve route uses the port. `occupied` lists the existing routes and suggests free ports. A port published through Funnel counts as occupied. The check sees Serve routes only, not other programs that listen on the port.

## Platforms and interactive steps

- Linux and Sailfish use existing user services where available. Sailfish may lack sudo and GNU utility options; commands must match the actual host.
- macOS uses SSH/CLI and user-completed installation, approval, sign-in and pairing links. A Mac user service requires the user to remain logged in.
- Windows instructions cover PowerShell, OpenSSH, Tailscale and a normal-user logon task. Native T3 CLI background services are not documented for Windows. The logon task is not a pre-login service. Windows deployment remains untested.
- The controller can be a Linux, macOS or Windows desktop, or the T3 mobile app, independently of the target. A Remote link must be saved in the intended app. Web-client storage, SSH connections and server-to-server links do not substitute for it.

Pairing requests return complete short-lived URLs by default, labeled by host with an expiry time and timezone. On mobile, open **Settings → Environments → +**, paste the full URL into **Host**, leave **Pairing code** empty, and tap **Add environment**. Keep mobile Tailscale connected to the same tailnet. Each new client needs a fresh one-time link; existing desktop pairings do not transfer. The agent generates the links through available host access, falling back to private credential prompts or user-run commands when that access is unavailable. Pairing URLs are never saved in the registry.

When Tailscale is absent on an otherwise unreachable host, the user must install/sign in before SSH administration over Tailscale can proceed. The skill gives the appropriate vendor link rather than claiming to automate that missing access. Provider credentials stay on the target; complete the target's normal sign-in flow rather than copying another machine's tokens.

## Troubleshooting

Exit code `0` means the requested helper operation passed. Registry/probe errors and backup failures return `2`; a protocol mismatch or non-idle/unknown run state returns `3`. The port check returns `1` for an occupied port and `2` when the Serve status could not be read. Helpers do not install, restart, authenticate or pair automatically. Follow the skill with an agent to perform those operations within the user's request.

A valid HTTPS response does not prove an authenticated session. Confirm Connected and Tailscale HTTPS In use in the desktop app. If a pairing token expires, generate a fresh short-lived URL. If the selected HTTPS port is occupied, preserve the route and choose a different free port. Never reset Serve or disable certificate verification as a shortcut.

Source references: [T3 installation](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md), [T3 background services](https://github.com/pingdotgg/t3code/blob/main/docs/user/background-service.md), [T3 remote access](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md), [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve), [Linux installation](https://tailscale.com/docs/install/linux), [macOS download](https://tailscale.com/download/mac), [Windows installation](https://tailscale.com/docs/install/windows). Check current documentation and installed command help before changing version-sensitive procedures.
