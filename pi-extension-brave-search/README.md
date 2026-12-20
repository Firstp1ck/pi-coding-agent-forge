# Brave Search for Pi and OMP

Search the current web from Pi or Oh My Pi, also called OMP, through the Brave Search API.

## What you can do

- Search for current information from Pi or OMP.
- Supports language, country, date, and safety filters.
- Choose the default number of web results.
- Queues overlapping searches and spaces requests apart for low-rate API plans.
- Includes setup and status commands for the API connection.

## Install

Install it through Pi:

```bash
pi install npm:@firstpick/pi-extension-brave-search
```

For OMP, run `omp plugin install npm:@firstpick/pi-extension-brave-search`. Start a fresh session after installing.

## How to use it

Run `/brave-search-setup` to save your API key, then `/brave-search-status` to confirm it is configured. Ask "Use Brave Search to find the official Node.js release notes, with three results." Both hosts expose the same tool and commands.

- `/brave-search-status`. show whether Brave Search is configured and where key resolution succeeded.
- `/brave-search-setup`. run the interactive setup prompt again when no key is configured.
- `/brave-search-results`. show and adjust the default web result count saved as `BRAVE_SEARCH_RESULT_COUNT`.

## Before you start

You need a Brave Search API key. If none is configured, an interactive session opens a setup prompt. Keys are saved as plain text in the workspace `.env` or the shared Pi user `.env`. OMP intentionally uses these same locations. Keep `.env` files out of version control. Search queries and filters go to Brave.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for complete commands, configuration, compatibility, security, and troubleshooting information.

## Related packages

[Deep Research](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-deep-research/README.md) · [Tech News](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-tech-news/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
