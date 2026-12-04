# Platform procedures

Use the installed command's help and current vendor documentation when a release differs. Run remote commands through SSH as the normal T3 user. Do not assume the remote login shell is Bash: send a script to `sh -s`/`bash -s` explicitly, or use encoded PowerShell. Pass registry values as arguments or quote them for the receiving shell. Do not paste a secret into a command string.

## Linux and Sailfish OS

Inspect `/etc/os-release`, `uname -m`, `df -h`, `tailscale version`, `tailscale status --json`, `tailscale serve status --json`, T3's launcher/runtime and `systemctl --user cat t3code.service`. Check `loginctl show-user <normal-user> -p Linger`. Inspect the unit's PATH and data-dir overrides; a successful interactive `codex` command does not prove the service can find it.

For a missing Tailscale install, follow [Linux installation](https://tailscale.com/docs/install/linux). Review/download the official installer or use the distro's supported repository. Start the existing `tailscaled` service where applicable. Run `tailscale up` only if sign-in is needed, preserving existing flags and routes, then hand the printed login URL to the user. Do not log out or re-enroll a working device. If permission is needed, use narrowly scoped elevation; do not change the daemon's operator policy unnecessarily.

For missing T3, follow [T3 installation](https://github.com/pingdotgg/t3code/blob/main/docs/user/install.md). Review the official `https://t3.codes/install.sh` script, then run it as the normal user. `T3CODE_VERSION=<verified-client-version>` pins an initial install; use the user's existing release channel when no exact pin is needed. Do not replace a working custom runtime. Probe architecture and runtime requirements first; Sailfish is a Linux ARM64 target, not Android. Unsupported binaries or missing shared libraries require diagnosis, not silently overwriting system libraries.

After installing a missing CLI, use `~/.local/bin/t3 service install` only if no desktop/other owner already runs the target backend. It creates a systemd user service. Where necessary, an administrator can run `loginctl enable-linger <normal-user>` so it survives SSH logout. Keep T3 itself unprivileged. Verify enabled/active state and reconnection after ending the administration session. If systemd user services are unavailable, retain the existing supervisor or report the persistence gap.

Inspect `server-runtime.json` beneath the actual state directory and check its PID belongs to T3. Compare `serverVersion` to the desired version after an update. Inspect listening sockets using available tools: `ss` on Debian, `netstat` on Sailfish when `ss` is absent. Sailfish BusyBox may lack GNU `find -printf`, `ps etimes`, `timeout` and `sudo`; use Python for bounded subprocesses and file listing. Use existing `devel-su` administration when necessary, requesting its credential privately. Never assume the SSH password is also the elevation password.

Bind a new service to loopback using its supported options. When preserving an existing unit, an appropriate drop-in may set `T3CODE_HOST=127.0.0.1` and `T3CODE_PORT=<port>`; confirm that version honors these variables. Preserve other environment variables and drop-ins. Apply and restart only after the idle/backup gates in SKILL.md.

Run the shipped Python backup helper **on the target** after transferring that helper through SSH/SCP or streaming a reviewed copy. Do not run it locally against a nonexistent remote path:

```sh
python3 backup.py inspect --state-dir "$HOME/.t3/userdata"
python3 backup.py create --state-dir "$HOME/.t3/userdata" \
  --backup-root "$HOME/.t3/backups" \
  --preserve "$HOME/.local/bin/t3" \
  --preserve "$HOME/.config/systemd/user/t3code.service"
# Also preserve the drop-in directory when it exists.
```

Check free space before backing up, especially on phone storage or Pi SD cards. Save `tailscale serve status --json` in a user-private file beside the verified backup. That JSON contains private hostnames; do not add it to public artifacts. Reuse the existing HTTPS route if it already matches. Otherwise, with suitable privilege:

```sh
tailscale serve --bg --https=<requested-free-port> http://127.0.0.1:<t3-port>
```

Verify with `curl --fail --silent --show-error --max-time 15 --output /dev/null --write-out '%{http_code} %{ssl_verify_result}\n' <https-endpoint>`. `200 0` proves HTTP and TLS, not authenticated app operation. The registry `probe` command also validates the descriptor and protocol.

## macOS target or controller

Never use computer use or GUI automation on the Mac. SSH/CLI administration is allowed. Give the user direct installation, sign-in, system-approval and Remote link URLs, and wait for the corresponding completion when required. Never launch a foreground app yourself.

Inspect `sw_vers`, `uname -m`, disk space, the Tailscale binary and current identity, and T3's real launcher/runtime. App-installed Tailscale may expose its CLI at `/Applications/Tailscale.app/Contents/MacOS/Tailscale`. Reuse that install rather than adding a second variant. If missing, give [the macOS download link](https://tailscale.com/download/mac) for installation and required system-extension approval, or use the official supported CLI installation within the authorized scope. Hand the sign-in URL to the user. HTTP port proxying through Serve is supported by the Mac app variants; file serving has additional variant restrictions. Use [Serve documentation](https://tailscale.com/docs/reference/tailscale-cli/serve) for the installed variant and permissions.

Install a missing T3 CLI using the official Unix installer as the normal user. Apple Silicon has a standalone CLI; check current release assets for Intel Macs before promising one. Where no supported binary exists, offer the desktop app from [T3 releases](https://github.com/pingdotgg/t3code/releases) or a separately scoped source build. Do not pretend a Linux binary will run.

Inspect `t3 service status`, existing launchd jobs and the reported plist. Typical CLI service configuration is `~/Library/LaunchAgents/com.t3tools.t3code.service.plist`; actual service status is authoritative. If an idle server is desktop-managed, preserve it rather than installing a competing CLI service. macOS user services require a logged-in user. Installation over SSH with no logged-in GUI session can fail at launch even when the files are installed. Report this and give the user the login/start step; do not mark it persistent until verified.

Use `python3 backup.py` for SQLite backups when Python is available. If absent, use an installed SQLite CLI's `.backup` and `PRAGMA quick_check`, with an external process timeout; never a raw copy of the live database. Preserve settings, plist and launcher, and confirm the backup excludes the ownership-lock database. Inspect `lsof -nP -iTCP:<port> -sTCP:LISTEN` and runtime metadata for the real backend. Use `t3 service install` only for an absent CLI-owned service; `t3 service restart` follows the same idle and backup gates.

For a Mac controller, always hand over the target's HTTPS pairing URL. The user adds it in **Settings → Environments/Connections → Add environment → Remote link**. A Safari visit or a clipboard command on the SSH server does not save the Mac app connection. Ask the user to verify Connected and HTTPS In use.

## Windows target or controller (deployment untested)

Use PowerShell commands on a Windows target, not POSIX shell paths. The registry and backup helpers are portable Python; use `py -3` with Python 3.10+. Verify `$PSVersionTable`, OS version, architecture, free disk, OpenSSH access, Tailscale identity, running T3 processes, tasks/services and the service account. If remote administration is missing, give the user the prerequisite instructions; do not guess a usable SSH endpoint. Any new firewall rule should be limited to the intended Tailscale administration peer/network, not broaden an existing policy.

If Tailscale is missing, use [the Windows installer](https://tailscale.com/docs/install/windows). Existing package-manager installs may be repaired through the same manager. Check `Get-Service Tailscale`, `Get-Command tailscale -ErrorAction SilentlyContinue`, and `C:\Program Files\Tailscale\tailscale.exe` before declaring it absent. Have the user complete interactive sign-in. Use an Administrator shell only for operations that require it. Serve proxies the loopback T3 port; do not expose that backend through a broad Windows Firewall rule.

T3's official PowerShell installer is `https://t3.codes/install.ps1`; download/review it and invoke it as the normal T3 user. An initial exact version can be selected through `$env:T3CODE_VERSION`. Discover the resulting executable with `Get-Command t3` and the installer's output; releases commonly use `$env:USERPROFILE\.local\bin\t3.exe`. Verify the path rather than hardcoding it. For desktop installation, give the [release link](https://github.com/pingdotgg/t3code/releases) or use the supported `winget install T3Tools.T3Code` flow when in scope.

Current documented T3 CLI background services are Linux/macOS only. Do not call `t3 service install` on Windows or claim a native T3 service exists. Reuse an existing supervisor. Otherwise explain the choice: a desktop-owned backend or a normal-user Scheduled Task. A logon task runs while that user is logged in and is not an always-on pre-login service. For a requested unattended pre-login deployment, resolve the service-account and secret-storage design before proceeding.

For a new logon task, inspect an existing `T3Code-Remote` task first and never overwrite it blindly. After backup/idle checks, use the discovered executable and verified port:

```powershell
$user = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$t3 = (Get-Command t3 -ErrorAction Stop).Source
$action = New-ScheduledTaskAction -Execute $t3 `
  -Argument 'serve --host 127.0.0.1 --port 3773' -WorkingDirectory $env:USERPROFILE
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'T3Code-Remote' -Action $action `
  -Trigger $trigger -Principal $principal -Settings $settings
Start-ScheduledTask -TaskName 'T3Code-Remote'
```

Use this only when the logon-task behavior meets the user's requirements. Check `Get-ScheduledTaskInfo`, process ownership, `server-runtime.json` and `Get-NetTCPConnection -LocalPort <port>`. Export an existing task with `Export-ScheduledTask` before changes. Pass export/plist/launcher files through `backup.py create --preserve`. Verify user-only ACLs with `Get-Acl`; Python's Unix-style mode bits do not establish Windows ACL protection. With no Python, an installed SQLite CLI's `.backup` is an alternative, but its subprocess must have a timeout and the backup must pass quick_check.

Configure `tailscale serve --bg --https=<free-port> http://127.0.0.1:<port>` with the required elevation. Test via `curl.exe --fail --max-time 15 <https-endpoint>` or the Python probe, never PowerShell's legacy `curl` alias or a certificate-bypass switch. Pair as the normal user using the discovered T3 executable. Give Windows controllers the same copyable URL and Remote link instructions. Report Windows deployment as untested until run on a real Windows target.

## Debian and Raspberry Pi maintenance

Only when the user requested system updates, capture running services/containers and disk space, refresh indexes, then simulate before applying. Run long operations in uniquely named, bounded systemd transient services so SSH disconnects do not terminate package operations. For example, with authorized sudo:

```sh
sudo systemd-run --unit=<unique-refresh-unit> --property=RuntimeMaxSec=15min \
  --property=TimeoutStopSec=120 /bin/sh -c \
  'set -eu; export DEBIAN_FRONTEND=noninteractive; apt-get -o DPkg::Lock::Timeout=60 update; apt-get -s --with-new-pkgs --no-remove upgrade'
```

Inspect `systemctl show <unit> -p ActiveState -p Result -p ExecMainStatus` and its journal. Review proposed changes, then start a separate 45-minute bounded service using `apt-get -o DPkg::Lock::Timeout=60 --with-new-pkgs --no-remove upgrade -y`. Do not use `autoremove` or `dist-upgrade`. If a bound is hit, diagnose package state before another run; do not clear locks or kill dpkg blindly. Measure a stalled operation rather than repeatedly waiting.

If `rpi-eeprom` remains held back, inspect holds and simulate `apt-get -s --no-remove install --only-upgrade rpi-eeprom`. With no conflicting administrative hold, upgrade that package separately in another bounded service. Do not clear an intentional hold without authorization. Updating the package is separate from staging firmware with `rpi-eeprom-update -a`. Do not flash or reboot as an incidental setup step.

Finish with `dpkg --audit`, `apt-get check`, available-update/hold checks, SSH, Tailscale, Docker, T3, all previously running containers, and preserved service URLs. Report reboot markers and pending firmware separately. Missing memory-cgroup support is a reported limit, not permission to change kernel arguments or reboot.
