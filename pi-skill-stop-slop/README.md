# Stop Slop

Check prose with repeatable local style scores, then measure what changed after a revision.

## Helpful when

- You used Unslop and want a measurable check of the result.
- A draft repeats the same openings, transitions, or rhetorical patterns.
- You need exact passages to review and a before/after comparison, not a vague instruction to "sound human."

## What to share with your agent

- The draft or its file path, intended audience, and tone.
- Any wording that must stay unchanged, including quotations, commands, numbers, and safety warnings.
- Whether you want an evaluation only or edits followed by another check.

## Try asking

> Run Stop Slop on docs/launch.md after Unslop. Save the current text as the baseline, revise the flagged prose, and compare the result. Keep the performance figures and quotations unchanged. Stop after two passes and explain any findings you kept.

Unslop is optional. To check an untouched draft, ask "Evaluate this draft with Stop Slop; do not edit it." You can also start with `/skill:stop-slop`.

## What you’ll get

- Eight category scores covering formulaic phrases, rhetoric, repetition, adverbs, em dashes, rhythm, passive voice, and vague emphasis.
- Flagged prose with line and column locations, counts, and suggested checks, while common Markdown code blocks and link targets stay out of the check.
- A comparison showing which scores improved or worsened after editing.

The bundled `slopcheck` command checks a file without changing it:

```bash
slopcheck README.md
slopcheck revised.md --baseline original.md --json
```

Pi and Oh My Pi (OMP) can run the bundled checker directly if `slopcheck` is not on your PATH. No separate CLI installation is needed for the skill workflow.

## Keep in mind

Scores measure defined style patterns, **not AI probability or writing quality**. Lower is fewer patterns, not necessarily better prose. Grammar checks are heuristics. Keep wording that serves the reader, even when it is flagged.

Requires Node.js 20+ and English text. The checker runs locally and does not edit files or use a network. Reports contain excerpts of your draft, so your agent's normal session logging and model privacy rules still apply.

## Install

```bash
pi install npm:@firstpick/pi-skill-stop-slop
```

For OMP, link a local checkout of this package:

```bash
omp plugin link /absolute/path/to/pi-skill-stop-slop
```

Keep that checkout available. The link is user-level and applies across projects. Start a fresh OMP session in your project, then ask:

> Use Stop Slop to evaluate docs/launch.md without editing it. Run the bundled checker and explain the flagged passages.

Use `omp read skill://stop-slop` to check that OMP can read the instructions. Instruction delivery does not guarantee that a model follows the workflow or runs the checker.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, score interpretation, compatibility, and limitations. Based on Hardik Pandya's MIT-licensed [stop-slop](https://github.com/hardikpandya/stop-slop), with a deterministic evaluator added for this package.

## Related packages

[Unslop prose editing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-unslop/README.md) · [Project README](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-project-readme/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
