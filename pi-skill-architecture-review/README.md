# Architecture Review

Review how a software system is organized before its structure becomes difficult to change.

## Helpful when

- You are planning a new system or large feature.
- Parts of a project feel too dependent on each other.
- Changes or tests require understanding too many unrelated parts of the project.

## What to share with Pi

- A diagram, plan, or relevant project files
- The main goals and constraints
- Expected users, scale, or future changes

## Try asking

> Review the order-processing design. Show what callers must understand today, which structural change would help most, and what should stay as it is. Explain the trade-offs and show a before/after sketch if useful.

## What you’ll get

- Strengths and problem areas
- Important trade-offs in everyday language
- A recommended next action, with concrete benefits, costs, and uncertainty

The review explains what callers could stop knowing and which real changes become easier. For an open-ended review, it first identifies a bounded area to investigate.

## Keep in mind

Keeping the current design is a valid recommendation. A review does not authorize code changes or saved reports; ask for those explicitly.

## Install

```bash
pi install npm:@firstpick/pi-skill-architecture-review
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout with `omp plugin link /path/to/pi-skill-architecture-review`, then start a fresh session and ask it to review a specific design or module boundary.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.
