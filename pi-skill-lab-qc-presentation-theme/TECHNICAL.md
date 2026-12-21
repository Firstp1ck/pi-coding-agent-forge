# Technical reference: Lab QC Presentation Theme

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Pi and OMP package containing the `lab-qc-presentation-theme` Agent Skill.

Use it to create or restyle browser-based HTML/CSS/JS presentations for chemical production quality-control laboratory audiences:

- laboratory technicians;
- scientists;
- quality-control teamleaders.

The skill captures the reusable **styling, theming, deck mechanics, and audience framing** from the successful green laboratory-themed presentation. It intentionally ignores previous presentation content and instructs agents to regenerate slides only from the current source material.

## What it provides

The package provides a static, browser-openable green laboratory deck system with keyboard navigation, overview, notes, and print/PDF support. It also includes detailed theme guidance for consistent QC-laboratory presentation work. Contributor file layout and contract tests are documented in [DEVELOPMENT.md](DEVELOPMENT.md).

## Install

From npm after publishing:

```bash
pi install npm:@firstpick/pi-skill-lab-qc-presentation-theme
```

From a local checkout:

```bash
pi install <absolute-path-to-package>
```

Installing or enabling packages changes the active Pi runtime configuration; review the skill first.

## OMP compatibility and setup

OMP 19.2.1 can discover the same skill as Pi through this package's existing manifest. No separate adapter, build step, or runtime dependency is needed. OMP verification covers Linux; other OMP versions and platforms have not been checked here.

Link an existing checkout with its absolute package path:

```bash
omp plugin link /absolute/path/to/pi-skill-lab-qc-presentation-theme
```

This changes your OMP user configuration. Links are user-level and available across projects, so keep the checkout at that location. Start a fresh OMP session after linking or updating the checkout. A project-scope flag does not isolate the link in OMP 19.2.1.

Check the instructions without starting a presentation:

```bash
omp read skill://lab-qc-presentation-theme
```

Then provide your current source notes, intended laboratory audience, optional logo, and output directory in the new session. Ask explicitly if you want a language other than German. Instruction delivery does not guarantee that a model follows the guidance or that its generated slides are accurate.

If the skill is missing, check that the linked directory still exists, run the link command with the package directory rather than its parent, and start a fresh session. If a bundled resource cannot be read, restore the complete checkout and link it again. Avoid moving a linked checkout until you have updated its link.

## Check a finished deck

The skill includes a check that needs Python 3. Run it from the installed skill directory:

```bash
python3 scripts/validate_deck.py /path/to/deck.html --source /path/to/notes.md
```

It reports missing or external files, template positions that were never filled, slides without a title and a missing print style. With `--source`, which can be repeated, it also lists figures in the deck that your notes do not contain. Review each of them. Use `--lang en` for an English deck. The check changes nothing. The exit code is 0 without errors, 1 with errors and 2 when a file cannot be read.

A slide with too much content scrolls on screen but is cut off in the PDF. Look through the PDF before you share it.

## Safety and privacy

Review the skill before enabling it in either host. It guides file creation and edits but does not itself run a model or generate a deck when linked or read. Ask before replacing user-authored files. Use anonymized or synthetic QC examples in shareable presentations and keep secrets and unredacted production data out of decks. Check values, uncertainty, and conclusions against the current source.

The starter is a template, not a finished deck. Supply your own company logo or remove its placeholder references when preparing a presentation. The package does not bundle a company logo or old presentation content.

## Notes

- No build step or runtime dependencies are required.
- Generated presentations should remain static and browser-openable.
- Company logos should be supplied per deck and referenced locally, not bundled by default.
