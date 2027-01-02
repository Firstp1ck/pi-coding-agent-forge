# Benchmark Guard

A Pi Roam plugin for giving a coding model an independent, tool-free reviewer. In a guarded session, every supported tool call needs an explicit `ALLOW` before it runs. A local refusal, `DENY`, missing configuration, a timeout or an invalid response blocks the call. **No request goes to a human.**

![A guarded session: one command ran, the reviewer denied the other](docs/screenshots/denied-dark.png)

This is a Linux prototype, not an OS sandbox. Use it with a disposable workspace and a separate, restricted OS account or container. The plugin is opt-in; merely installing it does not guard a session.

## Before enabling it

The reviewer receives the configured goal, tool name and complete proposed arguments, which can include code, commands, paths or private data. A cloud provider will receive this material. Pattern checks cannot catch every secret. Do not use a sensitive project. Each review can cost money and time. Code Mode is reviewed once for the script and again for each nested tool. Repeated attempts incur new reviews. There is no total cost cap.

Review runs in a separate Pi CLI process on the Pi Roam host, not through the agent-to-agent inbox. The plugin does not pass the session transcript, tool outputs or Roam login to the CLI. Each invocation uses a dedicated profile, stdin, an isolated working folder, no CLI session persistence, no extensions, no MCP and no tools. This does not override the provider's data retention policies.

## Setup for a future benchmark

Start Pi Roam first. This plugin requires Pi Roam 1.x (1.10.0 or later), not the Pi terminal agent. Once the package is published, run:

```sh
pi-roam plugin install npm:@firstpick/pi-roam-benchmark-guard
```

If Pi Roam reports that npm is unavailable, see the [folder install option](TECHNICAL.md#install-from-an-npm-tarball). Before publication, run `pi-roam plugin install "$PWD"` from this package directory instead. Use only one source per plugin ID. Check **Plugins** in Pi Roam to see that Benchmark Guard is loaded.

Use Linux with Pi CLI 1.11.0 and Node.js 26.15.1 or newer on the Pi Roam host. Install only when your existing runs are idle. Download the [example reviewer profile](reviewer.example.json) to your current directory before following the steps below.

1. Create a fresh private session with a dedicated empty working folder. Before prompting, add **Benchmark Guard** under that session's **Settings → + New**. Do not add it globally. The configuration applies to descendants and only one session ID is authorized by the reviewer file at a time.
2. Open the guard from the session's own settings and copy the **Session ID** shown there with the button beside it. If the guard belongs to a project, the project's settings show a **Place ID** instead, which the profile does not accept. Set up the following dedicated profile as the Pi Roam server user. If a profile already exists, review it instead of overwriting it.

```bash
judge="$HOME/.config/pi/benchmark-judge"
install -d -m 700 "$judge" "$judge/agent"
cp -n reviewer.example.json "$judge/reviewer.json"
chmod 600 "$judge/reviewer.json"
command -v pi
```

3. Edit `reviewer.json` there. Use the absolute executable path printed above, the session ID, a concise task goal and an exact provider/model pair supported by your CLI account. The [example](reviewer.example.json) suggests GPT-6.3 Astra via `openai-codex`. It is not a preconfigured login. Use a different model from the worker. No API key belongs in this file.
4. Sign in yourself to the chosen provider using the dedicated profile. For example, from outside the benchmark folder:

```bash
(cd "$judge" && HOME="$judge" PI_CODING_AGENT_DIR="$judge/agent" pi auth login openai-codex)
```

5. Try a disposable session first. Before configuring a matching ID, ask the model to run `pwd`: check for a Benchmark Guard refusal and no execution. Once configured, try an in-scope file write. An approved call has its normal result, and a denied call returns a reason category, not the judge's prose. No human approval card should appear. For a clean benchmark start a new guarded session and change the ID before sending the benchmark prompt.

**Stop the run before disabling the guard.** Removing the configuration or unloading the plugin removes its checks. A disabled plugin cannot block tools. To move to another benchmark, stop the first and update the profile ID and goal.

See the [technical reference](TECHNICAL.md) for configuration, privacy and limitations.
