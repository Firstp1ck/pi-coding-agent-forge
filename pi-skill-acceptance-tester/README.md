# Acceptance Tester

Check whether important work is genuinely ready to release, share, or hand over.

## Helpful when

- You are about to release a change.
- Someone else needs to take over the work.
- You want a clear final check instead of relying on “it looks done.”

## What to share with Pi

- The work or project to check
- What “done” should mean
- Any required checks or promises made to users

## Try asking

> Check whether this work is ready to release. Verify the important requirements and give me a clear go or no-go decision.

## What you’ll get

- A plain-language readiness decision
- The checks that passed or failed
- Anything that still needs attention

Unavailable required evidence produces an incomplete, no-go assessment instead of a guessed pass.

## Keep in mind

A readiness review is only as strong as the requirements and evidence available. Missing information will be called out rather than guessed.

## Install

```bash
pi install npm:@firstpick/pi-skill-acceptance-tester
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, link a local checkout from your project directory:

```bash
omp plugin link /path/to/pi-skill-acceptance-tester --scope project
```

Start OMP in that project and ask it to check readiness using the example above. You can inspect the delivered instructions with `omp read skill://acceptance-tester`.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.
