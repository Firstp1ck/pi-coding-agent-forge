# GUI Testing for Pi

Let Pi start your desktop app somewhere out of sight, click through it, and look at screenshots to check its own work.

> **Status:** in development. The design is complete, but nothing is implemented yet. The commands below describe the planned behavior.

## What you can do

- Run your app in a private environment: a Docker container, your own Linux server or Raspberry Pi over SSH, or a cloud sandbox. It never opens on your desktop.
- Let Pi find buttons and fields by name, click and type, and take screenshots to judge the result.
- Test Linux, Windows, and macOS apps, depending on which environment you choose.
- Set everything up with one command that checks your system and fixes what it can.
- Keep your code on your own machine: remote environments are wiped after every session.

## Install

Once published:

```bash
pi install npm:@firstpick/pi-extension-gui-testing
```

## How to use it

1. Run `/gui-setup` and pick an environment. For a server from your SSH config, pick it from the list.
2. Approve any fixes setup proposes. When everything is already in place, setup finishes without questions.
3. Ask Pi to check your app, for example: "Start the app, open the settings dialog, and make sure the Save button works."

## Before you start

- With Docker on your own computer, the container can read your whole project by default, including `.env` files and keys, while setup commands run with network access. If your setup runs install scripts you don't trust, use `copy` mode or turn network access off (see [TECHNICAL.md](TECHNICAL.md#security-and-privacy)).
- Remote and cloud environments receive a copy of your project for the length of a session. Files such as `.env`, keys, and credentials are left out by default. You can add specific files back with `sync.allow`, so only do that on purpose.
- The Docker environment needs Docker 29 or newer in its standard (rootful) mode. Rootless Docker is not supported yet.
- Cloud sandboxes cost money. Setup asks you to acknowledge this, and Pi warns you when usage looks unusual.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for all commands and options, configuration files, where data is stored, privacy rules, limitations, and troubleshooting.

## Related packages

[Extended GUI review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-review-extended/README.md) · [UI Comparison](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-ui-comparison/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
