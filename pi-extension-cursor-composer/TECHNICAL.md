# Technical reference: Cursor Composer for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

Requires Pi 0.86.0 or newer. Update Pi before installing or updating this extension.

```bash
pi install npm:@firstpick/pi-extension-cursor-composer
```

Restart or reload Pi afterward.

## Sign in

Run:

```text
/cursor-composer-setup
```

The setup can keep the Cursor key only for the current process, save it for the current workspace, or save it in Pi’s global environment file. It can also add Composer 2.5 to Pi’s model-cycling list.

Use `/cursor-composer-status` to confirm sign-in and package readiness.

## Two ways to use Composer

### Select it as the current model

After setup, open `/model` and choose:

```text
cursor-composer/composer-2.5
```

Use `/cursor-composer-add-scoped-model` if you want it included in model cycling. A reload or new session may be needed after changing the model list.

### Run one explicit Cursor task

```text
/cursor-composer Review this project and suggest a safe migration plan.
```

Useful options:

- `--plan` — ask for a plan without implementation.
- `--agent` — allow the normal Cursor agent workflow.
- `--thinking=low|medium|high` — choose reasoning effort.
- `--sandbox` — request Cursor sandboxing.
- `--no-auto-review` — disable Cursor’s local automatic review.
- `--cwd=<subfolder>` — limit the task to a workspace subfolder.

Use `/cursor-composer-models` to see the Cursor models available to the signed-in account.

## Cost and display settings

Composer cost estimates use Cursor’s published pricing. Set `CURSOR_COMPOSER_PRICE_TIER=standard` when the account uses Standard rather than the default Fast tier. Published prices can change; Cursor billing remains authoritative.

Progress is quiet by default. Set `CURSOR_COMPOSER_PROVIDER_VERBOSITY=normal` for more status detail or `debug` for troubleshooting. Set `CURSOR_COMPOSER_PROVIDER_HEARTBEAT_MS=0` to disable repeated heartbeat messages.

## Safety

Cursor local-agent runs may execute commands and edit files. Pi asks for confirmation before using the delegated Cursor tool by default.

`CURSOR_COMPOSER_REQUIRE_CONFIRMATION=false` allows unattended delegated runs. Use it only when you accept that risk. `CURSOR_COMPOSER_PROVIDER_SANDBOX=true` requests Cursor sandboxing, but sandbox availability and guarantees remain controlled by Cursor.

## Privacy and limitations

- Keep `CURSOR_API_KEY` private and out of prompts or repository files.
- The available model list depends on the signed-in Cursor account.
- Token and cost values may be estimated when Cursor does not provide final usage.
- Long prior tool output may be shortened before it is sent to Cursor to avoid repeatedly resending large logs.

## OMP compatibility and storage

The native adapter targets OMP 19.2.1 on Linux; Pi 1.6.0 remains supported through the original entry. Cursor SDK **1.5.4 or a compatible newer 1.x release** requires Node.js 22.13 or newer. You must keep the linked package and its dependencies available, then start a fresh session after linking or updating. The required `@firstpick/pi-utils` 0.3.3 is available on npm.

Version 0.2.2 removes the temporary SDK pin and the extension's unused ConnectRPC dependency. A fresh SDK 1.5.4 installation no longer pulls in the vulnerable Undici dependency chain reported in issue #14. Update the package through Pi, or update your linked copy and reinstall its dependencies, then restart your session. Existing applications may still have Undici through other packages; check their dependency trees separately.

All five `/cursor-composer*` slash commands and the separate `cursor_composer_agent` tool keep their names. Select `cursor-composer/composer-2.5` using OMP `/model` for a normal streamed conversation. Selecting that provider authorizes Cursor's local agent for your conversation, with its own tools; OMP's declared tools are not forwarded to Cursor. The standalone command is an explicit task request. The delegated tool still requires confirmation unless you deliberately disable it with the existing setting.

Native provider runs use the OMP session's workspace, including when it differs from the process directory. The same workspace supplies the fallback `.env` lookup. Calls without a session workspace use the process directory.

Authentication precedence stays: `CURSOR_API_KEY`, workspace `.env`, then `~/.pi/agent/.env`. Setup's global save target remains the Pi file, including under OMP. The status command reports the source and path, never the key. After importing a file key into the process, later resolution reports the environment source; restart to reload a changed file.

The optional scoped-model confirmation and `/cursor-composer-add-scoped-model` still change **Pi's** `~/.pi/agent/settings.json` `enabledModels` list. They preserve existing entries and unrelated settings. They do not configure OMP's active model scope. Use OMP's model controls for that. No settings or credentials are migrated between hosts.

Native setup input is masked. Escape closes setup without opening a later save or scope dialog. Session clear, switch, branch, tree navigation and shutdown cancel pending native dialogs and active SDK work. A cancelled command cannot publish its result or a late SDK error into the new session or overwrite a later command's progress. Errors from a current command remain visible. Provider abort and delegated-tool cancellation also propagate to the SDK. Native delegated tools run exclusively so their confirmation cannot overlap another tool call. Cancellation depends on the SDK honoring its cancel/dispose operations; no new timeout or automatic retry is introduced.

Verification uses synthetic SDK and loopback provider responses. It establishes request mapping, streaming, usage, rendering and cleanup; it does not establish real account authentication, Cursor sandbox guarantees, SDK provisioning, remote execution or model quality. Other host versions and platforms remain unverified.
