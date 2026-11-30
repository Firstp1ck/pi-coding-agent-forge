# Technical reference: Remote access for Pi Web UI

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Requirements and install

Install Pi Web UI first, then install this companion:

```bash
pi install npm:@firstpick/pi-package-webui
pi install npm:@firstpick/pi-package-remote-webui
```

Restart Pi afterward.

## Commands

- `/remote` — start or reuse Web UI, review LAN and PIN protection, then show a QR code.
- `/remote status` — show Web UI, network, and PIN status.
- `/remote refresh` — refresh the connection details and QR code.
- `/remote close` — close LAN access and clear the QR card.
- `/remote auth on` / `/remote auth off` — enable or disable PIN protection.
- `/remote --port 31500` — use another Web UI port.
- `/remote --name mobile` — name the first Web UI tab.
- `/remote --yes` — enable PIN protection and open LAN access without the normal prompts.

## PIN protection

When PIN protection is off, `/remote` asks whether to enable it before opening LAN access. Enabling it creates a random four-digit PIN for non-local browsers.

The QR code can carry the PIN to the sign-in page so a phone can connect without manual typing. The displayed PIN remains available as a fallback.

Localhost access remains available even when PIN protection is enabled. After your PIN choice, the command checks that the server is ready and still reports the expected backend before changing PIN settings or opening LAN access. A refused check leaves that operation unapplied. This checks backend type, not a unique server-instance identity.

## Network safety

Use remote access only on a trusted local network. PIN protection is a convenience gate, not hardened multi-user authentication.

Run `/remote close` when finished. Avoid direct internet exposure; use a properly secured private network or tunnel when access must cross networks.

## Limitations

This package connects a phone or tablet to Pi Web UI. It does not mirror the exact terminal screen. The browser uses Pi sessions with the same installation, settings, working folders, and saved session storage.

## Troubleshooting

- Use `/remote status` when the QR code is stale or the browser cannot connect.
- Confirm both packages are installed in the same Pi environment.
- Check the selected port and local firewall when the phone cannot reach the host.
- Re-enable PIN protection before reopening LAN access if it was turned off temporarily.

## OMP setup

Linux OMP 19.2.1 and Pi 1.6.0 are the verification targets. Both require Web UI 0.11.6 or newer (below 1.0) and Node.js 22.19 or newer. OMP must find `node` on PATH even when OMP itself is a compiled executable.

Install the companion and its Web UI peer in the same OMP environment:

```bash
omp plugin install npm:@firstpick/pi-package-webui
omp plugin install npm:@firstpick/pi-package-remote-webui
```

Start a fresh OMP session in your project, then run `/remote`. The same command names and options work in both hosts. Each command requires a server reporting the matching backend. Use a separate `--port` for Pi and OMP; a mismatch leaves the other server untouched. Servers too old to identify their backend are refused. A host startup error never falls back to the other host.

The browser uses native OMP conversations when started from OMP. Consult [Web UI's OMP reference](../pi-package-webui/TECHNICAL.md#omp-backend) for browser control limitations. Keep Pi and OMP session storage separate; this companion performs no session conversion.

## Configuration and lifecycle

`--port` selects the server for the current command; its default is 31415. `--name` names the first tab only when starting a server. `PI_WEBUI_PORT` selects the port announced to browser controls. Use `--yes` for explicit noninteractive approval; opening with it also enables PIN protection. `/remote auth on|off --yes` approves that auth change only. Unknown options, invalid ports and missing values are rejected.

After preparing supervised startup, Remote waits at most 12 seconds for the requested HTTP backend. It then confirms that readiness belongs to this start before detaching. On failure it stops its HTTP child and cancels only the provisional resources owned by that start. Existing sessions and resources adopted by another controller remain available. HTTP cleanup has a separate three-second bound. If supervisor cancellation fails, Remote retries once with the same startup handle. Each attempt can take up to 12.5 seconds. If both fail, their errors are reported alongside the startup error.

A successfully started server is detached and can outlive the terminal. `/remote close` closes LAN access and clears the terminal QR card; it does not stop the localhost server. Stop the server through Web UI when finished.

Starting a server through Remote requires Web UI's default RPC supervision. If you disabled it, restore the default before starting through `/remote`, or launch Web UI directly and use `/remote` to reuse that ready server.

A retained supervisor from an older Web UI version cannot support safe startup cancellation. Remote refuses that start without taking over or stopping its sessions. Stop the older server explicitly when safe, then retry with Web UI 0.11.6 or newer. Ordinary reuse of an already ready matching HTTP server does not require a new startup.

Web UI owns its settings and session locations. This companion adds no persistent store. Existing Web UI configuration, including its shared preferences and executable settings, still applies; see [Web UI's reference](../pi-package-webui/TECHNICAL.md).

A machine without a non-loopback IPv4 address cannot supply a LAN QR URL. Web UI can already have opened its listener when that error is reported: run `/remote close`, connect to your trusted network, and retry. `/remote refresh` does not open a listener or enable PIN protection. Keep embedded-PIN QR codes and displayed PINs private.

## Additional troubleshooting

- Check `node --version` and `omp --version` before OMP startup. A missing Node executable is reported directly.
- A backend mismatch requires another port or explicitly stopping the existing server; `/remote` will not replace it.
- If startup times out, inspect the bounded output for missing backend requirements, then check Web UI's configuration.
- OMP plugin linking needs a new session. An already open terminal does not acquire the new extension automatically.
