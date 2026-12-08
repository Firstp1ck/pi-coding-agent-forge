# Architecture Review

Review how a software system is organized before its structure becomes difficult to change.

## Helpful when

- You are planning a new system or large feature.
- Parts of a project feel too dependent on each other.
- Changes or tests require understanding too many unrelated parts of the project.
- You need to pick a design pattern, interface shape, or dependency-injection approach in Rust, TypeScript/React, or Django.

## What to share with Pi

- A diagram, plan, or relevant project files
- The main goals and constraints
- Expected users, scale, or future changes

## Try asking

> Review the order-processing design. Show what callers must understand today, which structural change would help most, and what should stay as it is. Explain the trade-offs and show a before/after sketch if useful.

For a pattern choice:

> Our Rust sync engine needs pluggable storage backends. Should we use trait objects, generics, or an enum? Compare the options for our three backends and tell me when we should revisit the choice.

## What you’ll get

- Strengths and problem areas
- Important trade-offs in everyday language
- A recommended next action, with concrete benefits, costs, and uncertainty
- For pattern questions, two or three options with when to use or avoid each, and a recommendation

The review explains what callers could stop knowing and which real changes become easier. For an open-ended review, it first identifies a bounded area to investigate.

## Keep in mind

Keeping the current design is a valid recommendation. A review does not authorize code changes or saved reports; ask for those explicitly.

## Install

```bash
pi install npm:@firstpick/pi-skill-architecture-review
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout with `omp plugin link /path/to/pi-skill-architecture-review`, then start a fresh session and ask it to review a specific design or module boundary.

## Replaces Design Patterns

This skill now includes the pattern catalogue from the retired Design Patterns skill (`@firstpick/pi-skill-design-patterns`). Ask Architecture Review for pattern choices instead.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.
