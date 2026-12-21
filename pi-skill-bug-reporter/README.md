# Bug Reporter

Turn a confusing problem into a clear report that someone can reproduce and fix.

## Helpful when

- An app behaves differently from what you expected.
- A QA finding needs a reproducible report for tracking.
- You need to report a problem to a maintainer or teammate.

## What to share with Pi

- What you did and what you expected
- What actually happened
- Screenshots, error messages, logs, or a small example when available

## Try asking

> Turn this problem into a useful bug report. Include simple reproduction steps, expected and actual behavior, evidence, and likely cause.

## What you’ll get

- A title and opening that say what breaks and for whom
- The shortest steps that reproduce it, with expected and actual results
- Evidence with secrets and personal data removed, and a suspected cause marked as unconfirmed

## Keep in mind

You get a draft. An issue is created or changed only when you ask for that. Check the evidence before you post it, because automatic removal of private data can miss something.

The report will separate confirmed facts from guesses. If the problem cannot be reproduced, that uncertainty will remain visible.

## Install

```bash
pi install npm:@firstpick/pi-skill-bug-reporter
```

Restart Pi if the skill does not appear in your current session.

For OMP, link a local checkout with `omp plugin link /path/to/pi-skill-bug-reporter`. Then ask OMP to use the bug-reporter skill with the details in the example above.

## Technical details

See [TECHNICAL.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-bug-reporter/TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Test Plan Generator](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-test-plan-generator/README.md) · [Code workflow skills](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-prompts-code-workflows/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
