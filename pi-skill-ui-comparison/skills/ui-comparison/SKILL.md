---
name: ui-comparison
description: Compare rendered UIs side by side across apps, revisions, themes, viewport sizes or design variants. Use for visual harmonization, before-and-after galleries, or independent screenshot review followed by UI improvements. Not for competing products or functional walkthroughs.
license: MIT
compatibility: The bundled gallery renderer needs Python 3.9+. Captures need a headless browser, a device tool or supplied images.
---

# UI comparison

The result is one self-contained HTML gallery with equivalent screens at the same scale, plus a short list of what differs, what matters, and what was fixed. A comparison-only request changes nothing in the product.

## Order that matters

1. **Fix the reference and the cases.** For a family of apps the reference is the shared template, for one app its original state, unless the user names another. List the cases as page or state, viewport, theme and optional variant. For a whole app include sign-in and typical workspaces, on desktop and phone, in both themes. For a focused change take the affected states, including long text, errors and missing permissions.
2. **Capture the baseline before any edit.** Note the revision of each capture. Never overwrite a baseline and never compare against a half-finished state. If the original is gone, say so and build a current-only gallery. Do not reconstruct it.
3. **Capture equivalent states.** Same demo data, role, language, zoom, device scale, scroll position and settled loading state. Vary only what you compare. Work headless with safe demo data.
4. **Build the gallery** as described in [the gallery recipe](references/gallery.md), run from this skill's directory:

   ```bash
   python3 scripts/render.py /path/to/captures.json /path/to/comparison.html
   ```

   Use a new output for each round.
5. **Look at the images yourself.** Check that each pair shows the same state and that nothing is cut off. Measure on the rendered page: card edges, control and toolbar heights, content width, start position. If the numbers agree but the screens look different, measure the painted element and its wrapper separately. Padding or a transparent wrapper often hides the difference.
6. **Fix, if edits are in scope.** Prefer the shared source of a layout rule over a patch in each app. Keep intended differences: brand assets, content, sign-in methods, permissions, product features.
7. **Recapture everything the fix can reach**, including other users of a shared style, against the original baseline.

For a partial change, mark the changed area with a frame on a separate copy, without covering text.

## Independent review

For every comparison, let a fresh, read-only reviewer who can see images look at the captures. Give it [the reviewer brief](references/reviewer.md), the gallery, the original image files, the expected cases, the user's goal and the intended differences. Do not tell it your verdict, and wait for its findings before edits that depend on them. Reproduce each finding before you accept it, and reject or defer the others with a reason.

After fixes, one recheck covers the earlier findings and regressions. Stop after two rounds. If you cannot delegate, label your own review as such and report the independent check as open.

## Before you hand over

Open the saved gallery offline and check the images, filters, pair labels, full-size view and frames. In the full-size view, the arrows must follow the filtered order and keep the selected revision. Compare the captured cases with the planned list.

The HTML embeds every image, including hidden views. Keep credentials and private records out, and keep the file local unless sharing is approved.

Link the gallery. Then name the differences by their effect on the user, the changes, rejected findings with the reason, unresolved findings, fixes made after the last independent check, and cases that were not captured. Screenshots prove nothing about keyboard use, saving or recovery. Test changed interactions separately or report them as not run. Stop the capture services you started.
