# HTML report design system

The approved reference is [frontend-design-example.html](../examples/frontend-design-example.html). Use its light engineering-dossier design for new reports unless the user requests another style. Its synthetic examples demonstrate presentation, not evidence for another report.

## Visual character

- A light paper document beneath a dark blueprint-grid header.
- An inset conclusion and scope panel that makes the decision and its limits easy to find.
- Cobalt rules, fine steel borders, and small corner radii.
- A section-navigation rail beside a continuous reading column. On narrow screens, navigation moves above the content.
- Evidence, interpretation, and uncertainty distinguished by words and border patterns as well as color.

Dark ink belongs primarily in the header, headings, and small emphasis areas. The former navy radial page and stacked dark section cards are no longer the default.

## Palette

Keep palette values in CSS custom properties. The approved example provides the complete component tokens.

```css
:root {
  color-scheme: light;
  --ink-blueprint: #112236;
  --ink-body: #1c2b3a;
  --ink-muted: #4a5d70;
  --vellum: #f5f7fa;
  --paper: #ffffff;
  --steel-surface: #e8eef5;
  --steel-border: #c5d2e0;
  --rule-subtle: #d8e1ec;
  --cobalt: #1d4ed8;
}
```

| Meaning | Text | Background | Border |
|---|---|---|---|
| Evidence | `#0f524c` | `#e6f4f1` | `#115e59`, solid |
| Interpretation | `#1e3a8a` | `#ebf2ff` | `#1e40af`, dashed |
| Uncertainty | `#7c3409` | `#fef3dc` | `#92400e`, dotted |

These labels describe the kind of claim. Keep operational success, warning, or failure labels separate when the subject needs them.

## Typography and geometry

- Display headings: `Bahnschrift`, `DIN Alternate`, `Franklin Gothic Medium`, then a sans-serif fallback.
- Body: `Segoe UI Variable Text`, `Segoe UI`, then system sans-serif, around `16px/1.65` with a `68ch` reading measure.
- Utility labels and source pointers: `Cascadia Mono`, `Consolas`, then a monospace fallback.
- Shell: about `74rem` maximum width with a `15.5rem` navigation rail and a flexible main column.
- Borders: one-pixel steel rules; corner radii around `3px` and `6px`.
- Keep the drafting grid subtle. Reserve its dark surface for the opening header.

Use local font stacks so the file stays self-contained. Number sections only when numbering helps reference or explains a sequence.

## Default components

### Opening conclusion and scope

Place the title and a short context line in the blueprint header. Inset a light panel with the main conclusion and concise audience/scope, explicit non-scope, and evidence-status fields. Do not fill these fields with generic reassurance.

### Section navigation

Use a labeled `<nav>` containing ordinary links to stable section IDs. Long reports must link to every major section. Preserve browser Back/Forward and visible keyboard focus. Move the rail into normal document flow on narrow screens; avoid a sticky block that obscures the content.

### Overview table

Include a table marked `data-overview`, with a caption and scoped headers. Choose columns for the actual task, such as finding, evidence, impact, and next action. Place wide tables in labeled, keyboard-focusable horizontal-scroll regions without making the entire page overflow.

### Evidence ledger

Use the ledger when a finding mixes direct observations, interpretation, and unknowns. Keep source pointers beside observations. Pair `[E] Evidence`, `[I] Interpretation`, and `[U] Uncertainty` with solid, dashed, and dotted borders. A narrow layout stacks each label above its explanation.

Do not force every paragraph into this component. Simple factual prose and tables remain useful.

### Actions and supporting detail

Use a ranked action list when order matters. Give each action a reason, owner when known, observable result, and an appropriate revisit or recovery condition. Use native `<details>` for secondary evidence. Keep the conclusion, critical limits, and required actions visible.

### Figures

Add graphs only for real quantitative data and diagrams only for meaningful relationships. Use `<figure data-visual-kind="graph|diagram|illustration" data-purpose="...">` with a caption. Graphs also name their source in `data-source`. Informative SVGs need `role="img"`, a label, `<title>`, and `<desc>`.

## Optional tabs and reading controls

The default is a continuous document. Use [tabbed-template.html](../assets/tabbed-template.html) when independent reading paths justify tabs or additional reading controls. The optional shell uses the same light palette. Do not add search, copy, focus, or completion controls unless they help a concrete reader task.

Retain the existing keyboard, no-JavaScript, URL-hash, and print contracts for tabs. All tab panels remain visible before enhancement and in print.

## Responsive, reduced-motion, and print behavior

- Stack the navigation and document at tablet widths, then stack scope fields and ledger labels on phones.
- Keep controls reachable without hover. Check wide tables and long source pointers at `320px`.
- Honor `prefers-reduced-motion: reduce`, including smooth scrolling.
- Print on white, remove the drafting grid and navigation, and reveal supporting disclosures and all tab panels.
- Preserve evidence labels and border patterns in grayscale.
- The default template includes CSS disclosure expansion plus a `beforeprint`/`afterprint` fallback that restores the previous open state.

## Avoid

- External fonts, scripts, or images without approval.
- Decorative graphs, invented measurements, or copied claims from the example.
- Color-only evidence labels.
- Fixed-height content panels that clip prose.
- Tabs added solely to satisfy a section count.
- Dark dashboard styling applied to the whole report.
