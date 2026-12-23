---
name: html-report
description: Create a self-contained HTML report that explains a complex topic, such as an investigation, technical guide, decision, plan or research result. Use when the user asks for an HTML page or a report to read in the browser. Not for slides, dashboards or app interfaces.
license: MIT
compatibility: Reports need only a modern browser. The validator needs Python 3.10+ (`python3`, or `py -3` on Windows).
---

# HTML report

The reader should know the conclusion and what to do about it from the first screen, then find the proof for any claim within one click. It is a document: one file, no build step, readable without JavaScript and on paper.

## 1. Settle the content first

Write the conclusion in one or two sentences before any HTML. If you cannot, the material is not ready; say what is missing.

- Trace every number, date, quote and cause to a source you have. Never fill a chart, timeline or table with plausible values. "High" is not a number.
- Keep what was observed, what you conclude and what is unknown apart, and show conflicting evidence as a conflict.
- Leave out secrets, personal data, private hostnames and home paths, also in log excerpts and embedded screenshots. Reports get forwarded.

Then order it for the reader: conclusion, overview table, explanation, next steps, evidence, limits. Drop any part that has nothing to say. Read [content architecture](references/CONTENT-ARCHITECTURE.md) when there are several audiences or more than five main sections.

A useful opening:

> **The nightly import fails because two jobs write the same batch.** 14 of the last 30 runs lost rows, all when the backup started before 02:10. Move the backup to 03:00 today; add the unique key this week.

Not: "This report provides a comprehensive analysis of the nightly import process."

The overview table works the same way. A row says "Batch key is missing | 14 of 30 runs | Add constraint | this week", not "Section 3 | Root cause analysis".

## 2. Build it

Copy `assets/starter-template.html` and replace every `{{placeholder}}`. Remove blocks you do not need. It brings the default look, a light engineering dossier, with navigation, print rules and labels for evidence, interpretation and uncertainty. Follow the user's or project's own design when there is one. Before you build, read the [design system](references/DESIGN-SYSTEM.md) and look at `examples/frontend-design-example.html`, a finished page. Its content is invented, so copy nothing from it. Track a multi-step report in the host's task/progress UI if it has one.

The validator looks for these, so keep them:

- one `<main>`, a `<title>`, `lang` and viewport
- `<table data-overview>` with the overview
- `<figure data-visual-kind="graph" data-purpose="..." data-source="...">` around each visual (`graph`, `diagram`, `illustration` or `image`); `data-source` is required for graphs
- `role="img"`, a label, `<title>` and `<desc>` on each informative SVG
- a `<nav>` that links every main section once there are six sections or about 2,500 words
- no external scripts, styles, fonts or images, unless the user accepts that opening the report contacts another server

**Visuals:** use a chart for real quantities and a diagram for real relationships or sequences. If a sentence or table says it as well, use that. Read [visual decisions](references/VISUAL-DECISIONS.md) before you draw one.

**Controls:** scrolling with a section menu is the default. Use tabs, search, copy buttons or filters only for a task the reader really has, such as copying a command. Then read [interaction design](references/INTERACTION-DESIGN.md) and start from `assets/tabbed-template.html` if you need tabs. Never put the conclusion or a warning inside a closed block or hidden tab.

Save under a short descriptive name. Ask before you overwrite a report that you did not create in this task.

## 3. Check it

From this skill's directory (`python3`, or `py -3` on Windows):

```bash
python3 scripts/validate_report.py /absolute/path/report.html --strict
```

When Python 3.10+ is available, exit 0 with `"status": "PASS"` is required. If Python 3.10+ is not available in this environment, report the validator as not run rather than fabricating a pass. Fix errors in the report, not by deleting the marker. If tabs still fail, replace them with ordinary sections. The validator checks structure only. It cannot see a wrong number, a clipped label or an unreadable chart, so also:

1. Compare each number and quote in the page with its source.
2. When a headless browser is available, take screenshots at about 1280 and 375 pixels and look at them. Watch for overlapping SVG text, sideways scrolling and wide tables. Do not open a window on the user's desktop.
3. With the same browser, check the print view, for example as a PDF.

If you could not do one of these, say which.

## 4. Hand it over

Give the main conclusion in a sentence or two, what you did not check, validator warnings you left on purpose, and a clickable link on its own line using the host's supported link format (for example `[report-name.html](/absolute/path/to/report-name.html)` or `file:///...`):

```markdown
[report-name.html](/absolute/path/to/report-name.html)
```

Do not wrap the link in a code block in your reply. Put it at the end, unless other instructions ask for something after it. If the client can display HTML directly, show the report there too. Publishing or sending the report is a separate step that the user has to ask for.
