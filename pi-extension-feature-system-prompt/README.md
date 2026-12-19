# Feature workflow routing

Routes feature requests in Pi and OMP to your enabled feature workflow.

## What you can do

- Recognizes requests that add a new capability.
- Asks the agent to read the feature workflow only for feature work.
- Keeps bug fixes and ordinary edits lightweight.
- Leaves delegated child sessions to their parent-approved task contract.
- Stops parent feature work safely when the required feature skill is unavailable.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-feature-system-prompt
```

Restart Pi if the package does not appear in your current session.

For OMP 19.2.1, link a local checkout and start a fresh session:

```bash
omp plugin link /path/to/pi-extension-feature-system-prompt
```

The OMP checkout requires local `@firstpick/pi-utils` 0.3.3, which is not yet published. See the [compatibility reference](TECHNICAL.md#compatibility).

## How to use it

Use Pi or OMP normally. Try "Add a command that copies the current selection." Feature requests receive guidance to read the enabled workflow before implementation. A short "Continue" can reuse the preceding decision.

Questions such as "Explain the existing command" and clear bug fixes avoid the model classifier.

When Pi runs inside T3 Code, the workflow can use T3 Code's own agents for implementation and review. It does not require a separate Pi subagent integration when T3 delegation is available.

## Before you start

The `feature-development-workflow` skill must be installed and enabled. Complex features also need its complex-feature reference. If either is unavailable, the agent receives instructions to stop feature implementation.

Ambiguous requests send bounded current request text to your selected model in a separate tool-free call. This routes guidance, not permissions or enforced workflow compliance.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Feature Development Workflow](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-feature-development-workflow/README.md) · [Conditional system prompts](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-conditional-system-prompts/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
