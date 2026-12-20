# Remote access for Pi Web UI

Open Pi Web UI from Pi or OMP so devices on a trusted local network can connect.

## What you can do

- Start Web UI for your current host, clean up failed starts, or reuse its running server.
- Open LAN access after confirmation and show a mobile QR code.
- Refuse a different or unidentified backend before opening access.
- Enable optional PIN protection and refresh the connection details.
- Close LAN access while keeping the local Web UI available.

## Install

Install the matching Web UI first, then this companion:

```bash
pi install npm:@firstpick/pi-package-webui
pi install npm:@firstpick/pi-package-remote-webui
```

For OMP, use the installation instructions in [TECHNICAL.md](TECHNICAL.md#omp-setup). Restart your host after installation.

## How to use it

Run `/remote`, review the LAN warning, and choose whether to enable PIN protection. If the server becomes unavailable or no longer identifies the expected backend while you answer the PIN prompt, the command refuses to open access. Check `/remote status` and retry with the correct host and port. Scan the QR code from a device on the same trusted network.

- `/remote status` — show server, network and PIN status.
- `/remote refresh` — redraw the QR code with current connection details.
- `/remote auth on` / `/remote auth off` — change PIN protection.
- `/remote close` — close LAN access.

## Before you start

Use Web UI 0.11.6 or newer and Node.js 22.19 or newer. OMP also requires Node on PATH. The browser has its own conversation; it does not mirror your terminal conversation.

**Use only on a trusted network.** Connected browsers can control the selected host and run its allowed tools. PIN protection is optional. A QR code may embed the PIN and sign in automatically; keep it private.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Pi Web UI](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-webui/README.md) · [Network Diagnostics](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-network-diagnostics/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
