# HTML Report

Turn a complex explanation into a polished report that opens in any modern browser.

## Helpful when

- A topic needs more structure than a chat response.
- You want diagrams, evidence cards, or comparison tables.
- The report must work as one shareable file.

## What to share with Pi

- The topic, audience, and purpose
- The facts, files, or research to include
- Any visual style or accessibility needs

## Try asking

> Create a browser-ready report explaining this incident to technical and non-technical readers. Include the timeline, evidence, cause, and next steps.

## What you’ll get

- A self-contained HTML file in a light dossier layout with a blueprint header
- Clear sections and useful visual elements
- Section navigation and clear evidence, interpretation, and uncertainty labels

## Keep in mind

The report can improve presentation, but it cannot make weak or unverified source material reliable.

## Install

```bash
pi install npm:@firstpick/pi-skill-html-report
```

Restart Pi if the skill does not appear in your current session.

For OMP 19.2.1, keep a local checkout of this package and link its absolute path:

```bash
omp plugin link /path/to/pi-skill-html-report
```

This creates a user-level link available across projects. Keep the checkout at that path while using the skill, and start a fresh OMP session after linking.

## First use

In Pi or a fresh OMP session, ask:

> Use the html-report skill to turn incident-notes.md into incident-report.html for our operations team. Include an overview table, cite the supplied evidence, and mark anything still uncertain.

Open the generated HTML file from the link in the assistant's final answer. Review its evidence before sharing it. In OMP, `omp read skill://html-report` lets you inspect the installed instructions without calling a model.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Research Orchestration](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-research-orchestration/README.md) · [Lab QC presentations](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-lab-qc-presentation-theme/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
