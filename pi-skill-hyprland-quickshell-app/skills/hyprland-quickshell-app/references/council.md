# Council review procedure

Open this file only when the user chose a council (`plan only` or `plan and integrated code`) in the recorded plan. Use the host's installed `council` skill when one is available; otherwise follow this self-contained procedure.

## Prerequisites

Before starting an audit, fix known issues and run the relevant local checks so delegates review the current candidate rather than already-known defects.

## Panel setup

These rules also apply when the host's installed `council` skill runs the review.

Launch **three read-only delegates from three different inference providers in parallel**, using high reasoning effort where the host supports it.

- If the user named specific council members, use them.
- Otherwise pick one strong model from each of three distinct providers (for example Claude Opus, GPT Astra or Sol, and Gemini Neon).
- If intake found fewer than three reachable providers, run a reduced panel only if the user chose it then. Label the output as a degraded council review and state the actual provider count.
- If an approved member becomes unreachable later, do not substitute it and do not ask again. Record that council as `BLOCKED` with the reason, continue with the next step and show the gap at the plan approval or in the final report.

## Running a round

1. Give every delegate the same request, scope, contract/plan and target files or diff. Keep all delegates strictly read-only.
2. For a code review, ask each delegate for a score out of 10 alongside concrete findings.
3. Collect all responses and write a concise summary separating:
   - verified actionable findings (backed by file/line or contract evidence);
   - disagreements between delegates and your recommendation;
   - out-of-scope suggestions rejected to prevent scope creep.
4. Record scores in a round table (write `no score` if a delegate omitted one; never invent a score):

```markdown
## Council review

Rounds: 2

| Delegate | Round 1 | Round 2 |
| --- | --- | --- |
| Provider A model | 7/10 | 9/10 |
| Provider B model | 8/10 | 10/10 |
| Provider C model | 7/10 | 9/10 |
```

## Fix and re-review

- Each full review pass counts as one round.
- Verify every finding before editing code or the plan. Reject stylistic churn or new features outside the agreed contract: fighting scope creep is the orchestrator's job.
- After applying accepted fixes and rerunning affected checks, start a **new round with fresh delegate context** rather than continuing old threads.
- Cap at **three rounds**. If unresolved material findings remain after round 3, stop and present them to the user for a decision.

## Attribution and license

Adapted from the MIT-licensed `council` skill in https://github.com/t3dotgg/tstack.

Copyright (c) 2026 Theo Browne

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
