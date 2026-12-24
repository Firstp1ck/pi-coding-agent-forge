# T3 Environment Registry Reference

The private registry stores host metadata only (addresses, usernames, OS hints, provider names, and ports). Never store passwords, keys, tokens, or pairing URLs in it, and never `source` or `eval` it.

Default location: `$XDG_CONFIG_HOME/t3-environment-setup/environments.env` (or `~/.config/t3-environment-setup/environments.env`) on Linux/macOS, and `%APPDATA%\t3-environment-setup\environments.env` on Windows. Override with `T3_ENVIRONMENTS_FILE` or `--env-file PATH` before the subcommand.

## Format

`T3_ENVIRONMENTS` lists unique lowercase names separated by commas (starts with a letter, up to 32 letters, digits, or underscores). Each host uses the prefix `T3_<UPPERCASE_NAME>_`:

| Field | Meaning | Default |
| --- | --- | --- |
| `SSH_HOST` | IP address, DNS name, or SSH alias without shell options | Required |
| `SSH_USER` | Normal account that owns T3 | Required |
| `SSH_PORT` | SSH administration port | `22` |
| `OS` | `linux`, `sailfish`, `macos`, or `windows`; verified again at setup | Required |
| `ENDPOINT` | Root HTTPS address of the T3 environment | Required |
| `T3_PORT` | Local backend port behind Tailscale Serve | `3773` |
| `STATE_DIR` | Expected target data directory; checked against the running service | `~/.t3/userdata` |
| `PROVIDERS` | Comma-separated provider names to check | Empty |
| `PRESERVE_URLS` | Other root HTTPS services to keep available | Empty |

Use bare single-line values or quotes (double quotes use JSON escapes; single quotes are literal—handy for Windows paths such as `'C:\Users\agent\.t3\userdata'`). POSIX saves use mode `0600`; verify Windows ACLs separately.
