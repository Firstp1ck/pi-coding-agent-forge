# Technical reference: Benchmark Guard

[Back to README](README.md)

## What is checked

- The local policy rejects unsupported tools, unusual paths, some system commands, common secret patterns, calls over 64 KiB and shell commands over 20,000 characters. File tools take simple relative paths without hidden directories. Widget creation, editing, state, inspection and opening can be reviewed; running arbitrary scripts in a live frame is excluded.
- Every remaining call goes to the judge. The deadline is 45 seconds. Only a single completed `ALLOW` from the configured provider and model is accepted. Separate calls do not share approvals.
- The reviewer has no view of file contents unless included in the proposal. It is instructed to deny execution of unseen scripts and external downloads. That may stop a Blender or web build; this is **not** an unmodified one-shot benchmark. Measure reviewer overhead separately.
- Path checks are lexical. They cannot confine symlinks or shell processes. Commands and page scripts can have side effects not visible from tool names. A judge can make mistakes. This hook is not a process monitor or network firewall.

## Reviewer profile

The Pi Roam server user owns `~/.config/pi/benchmark-judge/reviewer.json` and the `agent/` profile beside it. Configure the absolute `pi` executable path, provider, model, authorized session ID and goal there. The guard shows the **Session ID** only in a session's own settings, also when it is inherited. Elsewhere it shows a **Place ID** and names the place it belongs to; with that ID in the profile every call is denied. If the browser refuses the copy button the clipboard, press Tab until the Session ID is selected, then copy it with the browser's own shortcut (Ctrl+C). Restrict access to both the file and the profile; they are not part of the benchmark checkout. An unmatched session, missing profile, unavailable model or invalid verdict denies the call while the guard is active.

## Install from an npm tarball

If the running Pi Roam cannot find npm, use the npm CLI on the Pi Roam host to download the published package and register the extracted folder. Keep that folder: Pi Roam runs the plugin from there and does not manage updates for it.

```sh
base="$HOME/.local/share/pi-roam-plugins"
mkdir -p "$base"
plugin_dir=$(mktemp -d "$base/pi-roam-benchmark-guard.XXXXXX")
artifact=$(npm pack --silent --pack-destination "$plugin_dir" @firstpick/pi-roam-benchmark-guard)
tar -xzf "$plugin_dir/$artifact" --strip-components=1 -C "$plugin_dir"
pi-roam plugin install "$plugin_dir"
```

To replace this copy later, remove the old folder source in **Plugins** before installing the new one. This keeps plugin data but avoids loading the same ID from two locations.

See the [development guide](DEVELOPMENT.md) for contributor setup and validation.
