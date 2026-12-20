# Lab QC Presentation Theme

Create clear, modern presentations for technical chemical-production quality-control laboratory audiences.

## Helpful when

- You are presenting quality-control results.
- Laboratory technicians, scientists, or QC teamleaders need a quick view of trends and limits.
- A technical report needs a more visual format.

## What to share with Pi

- The results, tables, or report to present
- The audience and meeting goal
- Required branding, warnings, or action items

## Try asking

> Turn these quality-control results into a concise presentation for QC teamleaders and laboratory technicians. Highlight trends, limits, risks, and actions.

## What you’ll get

- A green-themed browser presentation
- Clear charts, summaries, and action slides
- A structure suited to laboratory and production discussions

## Keep in mind

Deck text and generated documentation default to German; request another language explicitly when needed. The presentation does not validate the underlying laboratory data, so values and conclusions should be checked before use.

## Install

```bash
pi install npm:@firstpick/pi-skill-lab-qc-presentation-theme
```

Restart Pi if the skill does not appear in your current session.

### OMP from a local checkout

With OMP 19.2.1 installed, link the package directory:

```bash
omp plugin link /absolute/path/to/pi-skill-lab-qc-presentation-theme
```

Keep the checkout available. The link is stored at user level and works across projects. Start a fresh OMP session after linking.

## First use

In Pi or OMP, share your current QC source notes and ask for the presentation described above. Include any logo and output directory. The skill defaults to German and uses only your current source material.

In OMP, you can check the linked instructions before starting a deck:

```bash
omp read skill://lab-qc-presentation-theme
```

Reading the skill confirms that OMP can deliver its instructions; you still need to check the generated deck and the underlying laboratory data.

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for advanced usage, configuration, compatibility, and limitations.

## Related packages

[Excel workbook editing](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-workbook/README.md) · [HTML reports](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-html-report/README.md) · [Pi Coding Agent Forge catalog](https://github.com/Firstp1ck/pi-coding-agent-forge#find-what-you-need)
