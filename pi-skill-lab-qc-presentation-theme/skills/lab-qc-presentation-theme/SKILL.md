---
name: lab-qc-presentation-theme
description: "Create or restyle German HTML/CSS/JS slide decks for chemical production quality-control laboratories, aimed at laboratory technicians, scientists or QC team leaders. Uses the bundled green laboratory theme and only the current source material."
license: MIT
compatibility: Portable Agent Skills-style skill. Decks are static files without a build step. The optional deck check needs Python 3.
---

# Lab QC Presentation Theme

The result is a static deck that opens directly in a browser, looks like the bundled theme, and says only what the current source supports. The theme is reusable. The content of earlier decks is not: do not import facts or sections from them.

## Language and tone

Write all visible text, speaker notes, controls and generated documentation in **German**, unless the user asks for another language. Keep QC, QA, SOP, SAP, LIMS, ELN and Audit Trail as they are. Use the vocabulary of the lab: Proben, Chargen, Methodenvalidierung, Rückverfolgbarkeit, Abweichung, Prüfnachweis. German number format: `0,5 %`, `1.200 Proben`.

The audience is technical: laboratory technician (what do I do differently at the bench), scientist (how valid is the method and the data), quality-control team leader (who reviews, who decides, which SOP). Take the roles the user names, otherwise all three. No manager framing such as budget pitch, KPI story or "Transformation".

Keep the source's uncertainty. "Erste Tests deuten auf ..." must not become "reduziert". If a slide needs a number, limit or SOP reference that the source does not give, leave it out and tell the user. Never fill it with a typical value.

## Build

Track a deck with several steps in the host's progress or todo checklist if available.

1. Copy `assets/starter-template.html`, `assets/lab-qc-theme.css` and `assets/lab-qc-deck.js` into the output directory. Keep HTML, CSS and JS separate. Do not rewrite the CSS or JS. Put deck-specific rules in a small extra stylesheet.
2. Copy a supplied logo next to the deck and set `src` in the template's logo slots (header and title/hero, plus an optional closing slide if added). Without a logo, remove the unused `<img>` elements, because the template points to a file that does not exist.
3. Choose the story from the source. A usual order is reason, workflow, effect per role, risks and controls, checklist, next step. Use as many slides as the content needs.
4. One message per slide, with the message as the title: "Zweitprüfung entfällt nur bei validierten Exporten", not "Zweitprüfung". Put explanations into `<aside class="notes">`.

Components that the CSS defines:

| Markup | Use |
|---|---|
| `.slide` with `data-title` (required), `.slide.hero` | slide, title slide. `data-title` is the label in the overview. |
| `.eyebrow`, `.lead`, `.source-note` | section label, intro text, source line |
| `.three-cards`, `.metric-grid`, `.timeline` | three columns of `.card`, `.role-card`, `.metric-card` or plain `div` |
| `.split` with `.panel` | two columns |
| `.workflow-map` | exactly five children per row: `.workflow-node`, `.workflow-arrow`, node, arrow, node |
| `.risk-table`, `.matrix` | grids of plain `div` cells, two and three columns. Header cells use `.risk-head` or `.matrix-head`. |
| `.callout`, `.callout.warning` | key point, warning |

For colors, motifs and other design rules when you add a component, read `references/THEME-SPEC.md`.

**Trap:** a full slide scrolls on screen but is cut off in the PDF, because a printed page is exactly 16 × 9 inches. Split a slide instead of shrinking its text. If a headless browser is available, print to PDF and check that each slide is one complete page.

## Check

Run from this skill's directory (`python3`, or `py -3` on Windows):

```bash
python3 scripts/validate_deck.py /path/to/deck.html --source /path/to/notes.md
```

It reports missing local files, external files, unfilled template positions, slides without a title, and a missing print style as errors. `numbers_not_in_source` lists figures in the deck that the source does not contain. Check each one: a slide number or a step count is fine, an invented measurement is not. Exit 0 means no errors, 1 errors, 2 bad input.

## Limits

- Do not overwrite or delete the user's files unless they asked for replacement.
- No credentials, customer data or unredacted production data in a deck. If the source contains them, use anonymized values and say so.
- For another audience, such as sales or executives, ask whether the theme should still be used.

Report the files, the number of slides, facts that were missing in the source, and any check that did not run.
