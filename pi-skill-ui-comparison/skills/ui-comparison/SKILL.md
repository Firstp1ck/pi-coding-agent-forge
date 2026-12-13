---
name: ui-comparison
description: Compare rendered UIs side by side across apps, revisions, themes, viewport sizes or design variants. Use for visual harmonization, before-and-after galleries, or independent screenshot review followed by UI improvements.
license: MIT
---

# UI comparison

## When to Use

Use for a visual comparison with a reference or for a screenshot-based improvement cycle. The main agent owns captures, the report and all edits. A separate reviewer inspects the evidence.

## Invocation Design

### Should trigger

- “Harmonize the workspace headers across these apps with the template.”
- “Compare the original checkout with the redesign on phones, then fix readability issues.”
- “Show the two sidebar variants side by side in both themes.”

### Should not trigger

A general redesign, a functional walkthrough, a comparison of competing products or a request for a single screenshot does not need this workflow.

## Inputs and assumptions

Identify the target screens, the reference, allowed differences, available revisions and whether edits are requested. Use the shared template first for a family of apps unless the user selects another reference. For one app use its original state. A comparison-only request leaves the product unchanged.

## Workflow

1. **Preserve the baseline before editing.** Define the expected cases by app, page or state, viewport, theme and optional variant. For whole-app work include sign-in and representative workspaces on desktop and phone in both themes. For a focused change cover affected states, including relevant long text, errors and permissions. Record the revision or source of each capture. Keep originals immutable.
2. **Capture equivalent states.** Use authorized headless tools or supplied images. Match demo data, role, locale, zoom, device scale, scroll position and settled loading state. Vary only the dimension being studied. Measure visible edges, control and toolbar heights, content widths and starting positions on rendered pages where possible. Identify unmatched or simulated cases explicitly.
3. **Build the first comparison.** Follow [the gallery recipe](references/gallery.md). Start with current screens if no candidate exists. If a specific change was requested, implement it after preserving the baseline and capture the candidate. Compare the requested pairs at the same scale. Verify the report actually shows the intended screens before handoff.
4. **Request independent review.** Launch one fresh read-only, image-capable subagent using the host's permitted mechanism. Provide [the reviewer brief](references/reviewer.md), report path, labeled raw capture paths, expected cases, user goal and intentional exceptions. Include any required local review criteria. Give no proposed verdict. Ask for coverage and prioritized findings in its reply. Wait for the result before making feedback-driven edits. If the reviewer cannot see the images, supply accessible originals or report the gap.
5. **Evaluate and improve.** Reproduce each finding. Accept, reject or defer it with evidence. Fix confirmed issues only within the requested edit scope. Preserve distinct brand assets, content, sign-in methods, permissions and product features. Prefer a shared source for shared layout rules. For report-only work, return findings without changing the UI.
6. **Recapture and verify.** Reuse the original baseline. Refresh all cases affected by a fix, including other consumers of shared styles. Regenerate the paired report and test changed interactions separately. After fixes request one fresh read-only recheck with the previous findings and new evidence. Limit it to those findings and regressions. Stop after two review rounds in total, or earlier when no fixes are needed. Report unresolved issues and any fixes made after the last independent check.

## References

The [gallery recipe](references/gallery.md) covers comparison modes, manifests and the bundled [renderer](scripts/render.py). Send the [reviewer instructions](references/reviewer.md) to the reviewer without assigning the main workflow to it.

## Verification

Open the saved report offline where permitted. Inspect actual images, filters, pair labels, full-size view and any highlights. In the expanded view, check that the arrows follow the filtered order and keep the selected revision. Reconcile expected and captured cases. Completion criterion: link the final self-contained HTML in the response. Summarize what changed, reviewer dispositions, checks, intentional differences and gaps. A screenshot cannot establish keyboard behavior, persistence or recovery.

## Quality Review

Remove duplicate or stale captures and misleading outlines. Check that highlights frame visible changes without crossing text. When measurements agree but the UI looks different, inspect the painted element and its wrapper separately.

## Safety and Failure Modes

- Use safe demo data. Keep captures and reports local unless sharing is authorized. The HTML contains every image, including hidden views. Never embed credentials or private records.
- Do not invent missing originals, present mockups as implemented screens, or compare unrelated states as equivalent. Supply a current-only report when the baseline is unavailable. State what could not be captured.
- If delegation is unavailable or disallowed, label any self-review clearly and leave independent verification outstanding. Respect host limits and deadlines. Stop any capture services you started.
