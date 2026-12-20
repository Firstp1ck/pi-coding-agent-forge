# Deep Research

Ask what people experience, what studies show, or how the two compare. Pi chooses the research method from your question.

## Helpful when

- You want to know which complaints keep coming up across user communities.
- You want to check a scientific claim when studies disagree or cover different populations.
- You want to compare firsthand reports with studies or current product behavior.

## What to share with Pi

Start with the question. Name the people, features or versions you care about. You can limit the dates, languages or sites, or let Pi choose where to look.

## Try asking

> What do developers and other users criticize most about GitHub's website, APIs and `gh`?

Pi looks for firsthand discussions about each part of GitHub across several sites. To check whether a complaint still applies, add “Which of those issues can you verify in the current release?”

For a scientific question, try “Does caffeine improve sustained attention in rested adults?” To compare experiences with studies, ask “How do reports from shift workers compare with trials of caffeine during night shifts?”

## What you’ll get

- A direct answer with links to the original discussions or studies
- Recurring user experiences with examples, disagreements and any relevant official response
- For scientific questions, an explanation of the evidence and how Pi reached each verdict

## Keep in mind

For live research, Pi needs access to search and read sources. It may scrape public discussions. Keep private details out of search requests. A ranking describes the discussions Pi could read, and the answer flags gaps that could change it.

## Install

```bash
pi install npm:@firstpick/pi-skill-deep-research
```

Restart Pi if the skill does not appear in your current session. Ask in plain language or start your question with `/dr` if your client supports that shortcut.

For OMP 19.2.1, link a local checkout:

```bash
omp plugin link /path/to/pi-skill-deep-research
```

Keep the checkout available. The user-level link works across projects. Start OMP and ask your question.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Paper Summarizer](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-paper-summarizer/README.md) · [Research Orchestration](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-research-orchestration/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
