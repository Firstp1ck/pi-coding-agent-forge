# Architecture Review

Design a new system from a brief or review how an existing design handles changes and failures.

## Helpful when

- You're starting a project and need to choose a structure, technology stack, and first feature.
- You're reviewing a plan or subsystem, or changes keep crossing unrelated modules and duplicating business rules.
- You're choosing a pattern, interface, or dependency injection approach in Rust, TypeScript/React, or Django.

## What to share with Pi

For a new project, describe who uses it, one task they need to complete and what must hold if something goes wrong. Mention fixed technology choices, where the system runs and any limits on cost or scale. You can start without code.

For a review, share the plan or relevant files and an example of a change or test that's difficult today.

## Try asking

> Design an offline desktop app for importing lab readings. A batch must be saved in full or rejected, and importing it twice must never duplicate readings. Show who owns the data, what happens after a crash and what to build first.

> Our checkout and invoice agree on shipping charges today. Next month, free shipping starts at CHF 80 for new orders only. Where should that rule live? Show how both could agree on the wrong price and how we'd catch it.

> Our Rust sync engine has three storage backends. Should we use trait objects, generics or an enum? Explain when we'd revisit that choice.

## What you'll get

- For a new system, a recommended structure, the trade-offs behind it and a first workflow to build and test.
- For a review, concrete examples of what works, what can fail and which changes are worth making.
- For a pattern choice, one recommendation tied to your use case, its cost and when the strongest alternative would win.

## Keep in mind

Pi flags assumptions that could change the design. It can recommend keeping the current structure. Ask explicitly if you want it to save a design or implement a change.

## Install

```bash
pi install npm:@firstpick/pi-skill-architecture-review
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout with `omp plugin link /path/to/pi-skill-architecture-review`, then start a fresh session and ask it to design a system or review a specific boundary.

## Replaces Design Patterns

This skill now includes the pattern guidance from the retired Design Patterns skill (`@firstpick/pi-skill-design-patterns`). Ask Architecture Review for pattern choices instead.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Repository Explorer](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-repo-explorer/README.md) · [Code Quality](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-quality/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
