# PATCH.md

Package a code change in Pi or OMP as a repeatable, reviewable patch with checks and rollback guidance.

## Helpful when

- A change must be applied consistently in more than one place.
- You need to detect whether the target has changed.
- A patch should be easy to review or undo.

## What to share with Pi

- The intended change, target app or files, and its configuration location
- How success should be checked
- Any version, safety, or rollback requirements

## Try asking

> Create a PATCH.md package for these changes. Include a clear plan, change checks, verification, and a safe rollback path.

## What you’ll get

- A complete patch package saved in the app's configuration directory when patching an app.
- Checks for unexpected file changes, with apply, verify, and rollback instructions.
- A native approval dialog bound to the exact plan you reviewed.

## Keep in mind

Applying a patch can change many files. Review the plan and target paths before approving any write operation. OMP needs Node.js available as `node` on its PATH to run the patch lifecycle scripts.

## Install

```bash
pi install npm:@firstpick/pi-skill-patch-md
```

For OMP:

```bash
omp plugin install @firstpick/pi-skill-patch-md
```

Restart your host after installation. Ask it to use the `patch-md` skill to inspect a PATCH.md package and show a fresh plan. Review the targets and risks, then ask it to call `patch_apply_with_approval` with that plan's exact hash. Select **Yes** in the native dialog only when you approve those writes. **No** or **Cancel** leaves the target files unchanged.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Git snapshot review](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-review/README.md) · [Acceptance Tester](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-acceptance-tester/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
