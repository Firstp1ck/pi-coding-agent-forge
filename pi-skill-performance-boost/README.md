# Performance Boost

Find out what actually makes your software slow or memory-hungry, fix it with measured results, and go for a several-times speedup when you ask for one.

## Helpful when

- A page, command, or import feels slow and you do not know why.
- CPU, memory, or cloud cost is higher than the workload should need.
- You want a whole workflow to become several times faster, with before/after numbers to prove it.

## What to share with Pi

- What is slow, how you notice it, and how big the input is
- The relevant code, endpoint, or command
- Your target, such as "under 200 ms" or "10x faster", and anything that must not change

## Try asking

> This CSV import takes 40 seconds and peaks at 3 GB on 500,000 rows. Profile it, tell me the main cause, and compare the safest fixes before changing anything.

For a big speedup, start the skill by name with the workflow and a target:

```text
/skill:performance-boost document loading aim for 10x faster
```

To try the workflow with another model, select it in your host and tell the agent to use it, for example “use the current model for investigation and implementation.”

## What you’ll get

- A measurement plan and the bottleneck it found, with evidence
- A recommended fix with its trade-offs, plus alternatives when there is a real choice
- For an ambitious speedup: implemented changes, reproducible benchmarks, the measured speedup of the complete workflow, and an independent review by your environment's default reviewer

## Keep in mind

A speedup target is something to investigate. The ambitious mode edits your project and defaults to Gemini Neon or Claude Opus unless you choose a model. If the model it needs is unavailable, the skill asks which available model to use. Profilers and load tests can strain a machine or live service, so run them somewhere safe.

## Install

```bash
pi install npm:@firstpick/pi-skill-performance-boost
```

Restart Pi if the skill does not appear in your current session.

This package replaces the retired Performance Optimizer skill (`@firstpick/pi-skill-performance-optimizer`) and the `performance-boost` skill that used to ship in `@firstpick/pi-prompts-code-workflows`.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for both modes, host support, model requirements, safety limits, and troubleshooting.

## Related packages

[Code Quality](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-code-quality/README.md) · [Rewrite in Rust](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-rust-rewrite/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
