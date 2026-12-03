# Technical reference: HTML Report

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Portable Pi/OMP Agent Skill package for creating polished, self-contained HTML reports that explain complex or multi-step material.

The default visual system follows the approved engineering-dossier example:

- a light paper body and dark blueprint-grid header;
- an inset conclusion and scope panel, cobalt rules, and fine steel borders;
- explicit evidence, interpretation, and uncertainty labels with different border patterns;
- a section-navigation rail, evidence tables, prioritized actions, and print styling;
- responsive browser-readable output without a build step.

It adds the requested capabilities:

- a mandatory overview table;
- data-grounded graphs when quantitative comparisons or trends warrant them;
- process, dependency, decision, and architecture diagrams when relationships warrant them;
- meaningful inline SVG or local media with accessibility/provenance rules;
- section links for continuous long reports, with accessible tabs available for independent reading paths, including keyboard navigation, URL hashes, no-JavaScript fallback, and print-all-panels behavior.

## Install or enable

Install the published package with:

```bash
pi install npm:@firstpick/pi-skill-html-report
```

Start a fresh Pi session after installation if the skill is not visible.

### OMP 19.2.1

Link a trusted local copy of the package using its absolute path:

```bash
omp plugin link /path/to/pi-skill-html-report
omp read skill://html-report
```

The first command creates a user-level plugin link available across projects. OMP 19.2.1 does not restrict this link to the current project, even with its project-scope option. Keep the linked checkout available at the same path. Moving or deleting it breaks access to the skill and its bundled resources.

Start a fresh OMP session after linking or changing the checkout. The second command displays the instructions without using a model. In the new session, request an HTML report by name, give the source notes and audience, and choose an output filename. The README has a complete example.

The package uses the same instructions and resources in both hosts. OMP reads the existing Pi skill declaration; no separate adapter or host-specific report policy is needed.

## Requirements and limits

- Generated reports need a modern browser and no build step.
- Optional report validation needs Python 3.10+ and its standard library.
- No npm runtime dependencies or required CDN.
- Compatibility checks cover Linux, Pi 1.6.0 and OMP 19.2.1. Other platforms and host versions have not been verified here.
- Local instruction delivery and validator checks do not establish that a model follows the instructions or that a generated report is factually correct.

## Privacy and sharing

Use source material you are allowed to share. Remove secrets, personal data, and private logs before distributing a report. External scripts, fonts, images, and styles need your approval because opening a report can contact their servers. The default report should work locally with embedded content.

## Troubleshooting

If OMP cannot read `skill://html-report`, check that the link points to the package root, that the checkout still exists, and that you started a fresh session. Re-run the link command with the current absolute path after moving a checkout.

If report validation fails, correct the reported structure, missing assets, unresolved placeholders, or accessibility issues. Keep all essential content readable without JavaScript and in print. Validation checks structure; review evidence and inspect the rendered report separately.
