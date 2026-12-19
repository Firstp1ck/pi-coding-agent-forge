# Feature Development Workflow

Guide a new capability from a clear idea through implementation, review, and a verified finish.

## Helpful when

- You want to add something the product cannot do yet.
- A feature touches several parts of a project.
- You want planning and review to match the size of the change.

## What to share with Pi or OMP

- What users should be able to do
- Important rules and things that should not change
- How you will know the feature is complete

## Try asking

> Add bulk project labels. Use the same permission check as single edits. Verify that a viewer still can't change labels through either path.

## What you’ll get

- A clear scope and plan
- Implementation matched to the agreed outcome
- Verification of the new feature and any existing rules it must preserve, with review results and remaining risks

Use one agent for routine work. Substantial work can add independent review or parallel implementation where useful. There are no fixed worker counts, reviewer counts, or required report formats.

## Keep in mind

Pi may pause for a decision when the request leaves an important product or safety choice unresolved. This package is not installed or enabled automatically; installation requires explicit authorization. It has no npm runtime dependencies.

## Install

```bash
pi install npm:@firstpick/pi-skill-feature-development-workflow
```

Restart Pi if the skill does not appear in your current session.

### OMP from a local checkout

With OMP installed, link this package from your local checkout:

```bash
omp plugin link /absolute/path/to/pi-skill-feature-development-workflow
```

The link is user-level and works across projects. Keep the checkout available at that path. Start a fresh OMP session in the project you want to change, then try the project-label request above. The portable workflow applies in OMP and follows the active host's tools. Worker and review effort follows the change's risk and your project requirements.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Requirements engineering](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-requirements-engineering/README.md) · [Acceptance Tester](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-acceptance-tester/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
