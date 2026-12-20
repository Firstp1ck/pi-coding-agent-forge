# Requirements engineering

Find out what users and stakeholders actually need, write it down as clear requirements, and get them agreed without turning guesses into decisions.

## Helpful when

- Someone asks for a solution, such as an Excel export, and you want to find the problem behind it.
- You're preparing an interview, workshop, or survey, or turning notes, transcripts, emails, and tickets into requirements.
- Stakeholders disagree about scope or priorities, or an agreed requirement has changed.

## What to share with Pi

- What the project or feature is about and who is involved
- Any notes, transcripts, existing requirements, or tracker links you already have
- Who you will talk to, how much time you have, and who may approve requirements
- The format you want, such as a table, Jira tickets, user stories, or a specification chapter

## Try asking

> Customers want an Excel export for open invoices. Help me find out which problem is behind it, and prepare a 30-minute interview with accounting.

Other useful requests include:

> Turn these interview notes into requirements. Mark what is a problem, a requirement, or a proposed solution, and list open questions by person.

> Sales and support disagree about what goes into the first release. Help us decide and document the decision.

> REQ-17 may need to change. Show the impact before editing the agreed version.

## What you'll get

- An interview or workshop guide that covers the problem before discussing solutions.
- Requirements linked to the problems they solve, with acceptance criteria, quality checks, and open questions assigned to the people who can answer them.
- A record of conflicts and decisions, including stakeholder groups not yet heard and a change preview before agreed requirements are revised.

Pi can also help settle domain terminology and preserve consequential decisions using your existing glossary and decision records.

## Keep in mind

Pi can organize what people said and draft questions, but it cannot speak for people who were not asked, approve requirements, or authorize implementation. "Agreed" and "approved for implementation" stay separate until the right people confirm them.

Notes and transcripts often contain personal or commercially sensitive information. Pi keeps only what a requirement needs, and asks where to save before writing anything. It never contacts stakeholders or sends surveys for you.

## Install

```bash
pi install npm:@firstpick/pi-skill-requirements-engineering
```

After installation, restart Pi if the skill does not appear in your current session. Start with the invoice-export interview request above, then share the people involved, time available, and any existing notes.

### Use with OMP

With OMP 19.2.1 installed, link a retained local checkout:

```bash
omp plugin link /path/to/pi-skill-requirements-engineering
```

This creates a user-level link that works across projects. Keep the checkout at that path. Start a fresh OMP session in your project and use the interview request above. To inspect the delivered instructions without a model call, run:

```bash
omp read skill://requirements-engineering
```

The skill provides the same guidance in either host. Pi's optional questionnaire is host-specific; ordinary conversation remains available in OMP.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, compatibility, privacy, and limitations.

## Related packages

[Grill Me design interviews](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-grill-me/README.md) · [Specification checks](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-spec-vs-impl-checker/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
