# Technical reference: Deep Research

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

## Install

```bash
pi install npm:@firstpick/pi-skill-deep-research
```

No configuration is required for normal use. For OMP 19.2.1 with a local checkout, see the [development guide](DEVELOPMENT.md#verification).

## Using the skill

Ask in plain language. Where your host supports them, `/deep-research`, `/deepresearch`, `/dpr`, `/dp` and `/dr` take the same question. You can specify location, dates, languages, audience, sources or a decision the research should support.

| What you ask | Evidence Pi looks for |
|---|---|
| What frustrates developers who use an API? | Firsthand user discussions, with relevant official replies shown separately |
| What does the API return in a particular version? | Documentation, source code, specifications and observations for that version |
| Which complaints still apply? | User reports followed by separate checks against current behavior |
| Does an intervention work? | Studies relevant to the outcome and population |
| How do people's experiences compare with trials? | Community reports and scientific evidence assessed separately |

Engineering investigations may use the Research Orchestration skill when available. Asking about an API or command by name still leads to community research when the question concerns user experiences.

## Community coverage and ranking

For a broad question, Pi aims to read discussions on at least three sites, including two independent social platforms. It searches each named area separately. For current experiences it starts with the past year by default, then checks older reports for context. Specify a shorter period or a particular release to narrow the search.

Pi counts independent discussions that contain firsthand reports of each theme. Multiple replies in one thread and copies of one report count once per theme. A thread can cover several themes. When counts tie, Pi considers how many sites have independent reports. Reactions and official responses do not add to the count.

The answer gives the observed coverage, links to examples and flags older or disputed findings. If one forum or event dominates, Pi may report patterns by area without an overall ranking. A frequent complaint can be minor, and a serious problem may appear only once.

## Access and privacy

Collection depends on the tools available in your session. Pi can use search, feeds, APIs, unofficial clients, public archives and direct scraping of pages and replies. It can also analyze discussions you supply. Keep sensitive data out of external queries and share only material you are authorized to use.

Blocked pages, inaccessible replies and missing dates limit the result. Pi tries other accessible sources and reports gaps. If it can read only one site, the answer is limited to that site. Search previews alone cannot support a ranking.

## What the result includes

- A focused answer to the research question
- Sources for the important claims
- Conflicting evidence and unresolved gaps
- The basis for a ranking or scientific verdict
- Confidence and limitations

## Limitations

Unavailable, private, paywalled, or outdated sources can lower confidence. A completed research workflow does not turn weak source material into strong evidence.

Scientific classification requires Python 3. The agreement ratio describes how often the supplied evidence labels agree with a claim. It cannot tell you the probability that the claim is true. Check the study methods, applicability and independence alongside the verdict. Social research requires no scientific setup.

See the [development guide](DEVELOPMENT.md) for contributor details.
