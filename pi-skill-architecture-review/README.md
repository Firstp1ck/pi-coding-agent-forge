# Architecture Review

Review how a software system is organized before its structure becomes difficult to change.

## Helpful when

- You are planning a new system or large feature.
- Parts of a project feel too dependent on each other.
- You want a second opinion before implementation starts.

## What to share with Pi

- A diagram, plan, or relevant project files
- The main goals and constraints
- Expected users, scale, or future changes

## Try asking

> Review this system design. Show me what is clear, what may become hard to maintain, and the smallest improvements worth making now.

## What you’ll get

- Strengths and problem areas
- Important trade-offs in everyday language
- Practical changes ordered by value

The review explains which knowledge callers must carry and which real changes the design makes easier.

## Keep in mind

There is rarely one perfect design. Recommendations will explain the trade-offs instead of presenting personal preference as fact.

## Install

```bash
pi install npm:@firstpick/pi-skill-architecture-review
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout with `omp plugin link /path/to/pi-skill-architecture-review`, then start a fresh session and ask it to review a specific design or module boundary.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.
