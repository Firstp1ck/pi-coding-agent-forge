# Technical reference: Feature System Prompt for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-extension-feature-system-prompt
```

## What it changes

The extension decides whether a request is feature work before the main agent begins.

- Clear questions, reviews, research, troubleshooting, and bug fixes stay lightweight.
- Requests that add a capability receive a short instruction to load `feature-development-workflow`.
- Short follow-up messages can continue the previous feature decision when the connection is clear.
- Delegated Pi child sessions skip this parent-only routing pass and follow the bounded task contract supplied by their parent.
- Extension-generated custom messages are not classified as new user requests. They leave your previous request's classification available for later follow-ups.

The complete feature workflow is not copied into every conversation. Pi loads it only when the request needs it.

## Requirements

Install and enable `feature-development-workflow`. Complex feature handling also requires the skill’s packaged complex-feature reference.

Reload Pi after changing the extension, skill, or settings.

## Failure behavior

If classification is unavailable or unclear, Pi receives a short fallback telling it to decide from the request and repository evidence. The full feature workflow is loaded only when that decision supports it.

If the enabled skill or a required reference cannot be read in a parent session, feature implementation stops with a configuration message. The extension does not silently continue with a partial policy. Pi child sessions are identified by the runtime's child marker and skip this check because their inherited skill catalog may be intentionally stripped.

## T3 Code compatibility

When Pi runs inside T3 Code, required implementation and review work can use T3 Code's own delegated agents. A missing native Pi subagent integration alone is not a reason to ask you for a workflow waiver or another implementation approval.

Required worker outcomes, independent reviews and safety controls still apply. If T3 delegation cannot provide a mandatory outcome, the agent must stop at that step rather than skip it.

After updating the extension, start a fresh Pi provider session in T3 Code so it loads the updated instructions. This change does not alter T3 permission modes or other safety extensions.

## Privacy and limitations

Classification uses the active conversation model only for ambiguous requests. It runs separately without tools and receives bounded request context.

The extension routes guidance; it does not grant permission, make product decisions, or replace runtime safety controls.


## Compatibility

Pi retains its existing installation, request classification and child-session behavior. The OMP entry supports OMP 19.2.1. OMP plugin links are user-level and apply across projects; keep the linked checkout and start a fresh session after updates. Remove the link through OMP's plugin controls to roll back to an earlier checkout.

This version requires `@firstpick/pi-utils` 0.3.3 or newer. Version 0.3.3 is currently a local repository prerequisite and is not published. A fresh registry installation and dependent publication remain blocked until that version is published. No additional classifier service or fallback model is configured.

## OMP skill selection

OMP's native skill settings decide which skills are admitted. A skill excluded with `--no-skills`, native ignore settings or hidden from the model does not become available merely because its files exist. Disabling native skill slash commands alone does not disable the loaded skill catalog.

When `pi-extension-setup-skills` is loaded in the interactive terminal, its `/firstpick-skills` choice also applies. The session choice overrides the exact model profile, which overrides the global default. Both extension load orders have the same result. In RPC, ACP and print modes that selector is inactive, so native availability determines routing. Unreadable shared profile settings fail closed only while the selector is active.

OMP retains the original system instructions and adds feature guidance separately. Session switches, branches, tree navigation, cleared sessions and shutdown discard the previous routing decision. Empty or revived starts leave the last real user decision alone. Requests are never classified from missing user text.

## OMP cancellation and troubleshooting

The classifier uses the currently selected model and its configured authentication. It has no tools, skills, repository files, conversation history or persistent classifier session. It does not try another model or provider. Classification has a 15-second total deadline, including credential resolution.

Canceling the parent request cancels classification when OMP reports the request as idle. A stale or superseded response cannot restore a decision. If classification fails, times out or returns invalid output, the next agent request receives the same short fallback as Pi and the prior decision is cleared.

If feature work receives a configuration error, enable the workflow in OMP's native catalog and, when active, `/firstpick-skills`. Restore a readable skill and complex-feature reference, then restart or reload. If ambiguous requests repeatedly receive fallback guidance, check the selected model's ordinary availability. The extension does not record request text or classifier results on disk.

For contributor contracts and local verification, see [DEVELOPMENT.md](DEVELOPMENT.md).
