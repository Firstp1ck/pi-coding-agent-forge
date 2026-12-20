# Paper Summarizer

Understand an academic or technical paper without losing its important limits and caveats.

## Helpful when

- You need the main findings quickly.
- You want to judge whether a study applies to your work.
- The methods or statistics are difficult to interpret.

## What to share with Pi

- The paper, PDF, or link
- Your background and what you care about
- Any claims you want checked closely

## Try asking

> Summarize this paper for an engineering team. Explain the method, strongest findings, limitations, and practical meaning.

## What you’ll get

- A clear summary of the question and findings
- Important methods and limitations
- Practical implications and unanswered questions

## Keep in mind

A summary is not a replacement for expert review, especially for medical, legal, or safety-critical decisions.

## Install

```bash
pi install npm:@firstpick/pi-skill-paper-summarizer
```

Start a fresh Pi session, then ask Pi to use `paper-summarizer` with your paper and the decision you need to make, or invoke `/skill:paper-summarizer`.

### OMP 19.2.1

With a local checkout of this package, run:

```bash
omp plugin link /absolute/path/to/pi-skill-paper-summarizer
omp read skill://paper-summarizer
```

The link applies to your OMP user across projects. Keep the checkout at that path. Start a fresh OMP session in your research project, then ask:

> Use paper-summarizer on this paper for our engineering decision. Map each finding to a section, figure, or table, assess reliability, and separate practical implications from the authors' evidence.

The read command displays the instructions without contacting a model. Summarizing a paper in an agent session needs your separately configured provider.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Deep Research](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-deep-research/README.md) · [HTML reports](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-html-report/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
