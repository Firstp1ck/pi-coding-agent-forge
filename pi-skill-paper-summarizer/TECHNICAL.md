# Technical reference: Paper Summarizer

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for academic or technical papers, arXiv/PubMed/IEEE/ACM links, PDFs, methodology review, limitations, practical implications, or extracting findings for engineering decisions.

## Install

```bash
pi install npm:@firstpick/pi-skill-paper-summarizer
```

## Configuration

The skill has no settings or runtime dependencies. Your agent needs access to the paper and a separately configured provider to produce a summary. PDF extraction and web access depend on the tools your host provides.

## Using the skill

In Pi, start a fresh session after installation and invoke `/skill:paper-summarizer`, or ask Pi to use `paper-summarizer`. Share the paper, your background, and the decision the summary should inform.

In OMP 19.2.1, link the local package and check instruction delivery:

```bash
omp plugin link /absolute/path/to/pi-skill-paper-summarizer
omp read skill://paper-summarizer
```

OMP stores this link at user level, so it works across projects. Keep the checkout available at the linked path. Start a fresh OMP session after linking or updating, then ask the agent to use `paper-summarizer` with your paper and review criteria. The read command displays the complete instructions without a provider or network call.

## Compatibility and limits

These portable instructions are verified with Pi 1.6.0 and OMP 19.2.1 on Linux. OMP discovers the existing Pi skill manifest without a separate adapter. Instruction delivery does not prove that a model follows the guidance or that its summary is accurate.

The skill ties each finding to a section, figure, table, or page and gives a reasoned reliability assessment. Ask for a claim table when you want every claim listed. It cannot supply inaccessible full text. When a paper is behind a paywall, the instructions say to disclose that limit and use the abstract and available supplementary material. Check important claims against the paper yourself.

## Security and privacy

Reading the local instructions runs no paper analysis. In an agent session, the host's configured provider may receive the paper and context you share. Review confidential or unpublished material before sharing it. A summary is not a replacement for expert review, especially for medical, legal, or safety-critical decisions.

## Updating and troubleshooting

Update the linked checkout in place and start a fresh OMP session. If you move it, run `omp plugin link` again with its new absolute path. If the skill is missing, confirm that the checkout still exists and run `omp read skill://paper-summarizer`. A successful link alone does not prove the instructions can be read.

For a summary missing evidence locations or limitations, ask the agent to load `paper-summarizer` and revise those parts against the source paper. Delivery checks cannot establish research quality. Contributor verification is described in [DEVELOPMENT.md](DEVELOPMENT.md).

## Example view

```text
User: Summarize this paper for an engineering decision. Separate the research question, methods, findings, limitations, and practical implications.
Agent: Produces a structured summary and distinguishes the authors’ evidence from interpretation.
```
