# Build a comparison gallery

Run from the skill directory with Python 3.9+ and the standard library. Use a trusted local JSON manifest. Store evidence outside the application source and choose a separate output for each round.

```sh
python3 scripts/render.py /path/to/captures.json /path/to/comparison.html
```

Append `--inline` for a compact copy in a host that supplies theme colors. Keep the full HTML for inspection.

## Choose the view

| Question | View | Capture requirement |
| --- | --- | --- |
| Which apps stand out? | Overview | Put the reference first, then equivalent screens from the family. |
| Did the fix help? | Old ↔ New | Supply the untouched original and the actual candidate for each case. |
| How does this app differ from the template? | App ↔ App | Match page, viewport, theme and variant. |
| Is the text readable in both themes? | Theme ↔ Theme | Keep app, page, viewport and variant fixed. |
| Does the toolbar reflow? | Viewport ↔ Viewport | Keep app, page, theme and variant fixed. Expect different image sizes. |
| Which option works better? | Variant ↔ Variant | Give every capture a variant label. Match the other fields. Use this for multiple revisions, locales or states too. |

Only supported modes appear. Choose the two sides in the dropdowns. For paired data, choose Old or New to compare the same revision across apps or conditions. Use Overview or Old ↔ New for all apps together. Open a screenshot to expand it. Browse with the previous and next buttons or ← and →. The counter follows the filtered order and wraps at either end. Each pair counts once. Keep the same revision while browsing, or switch with Old and New or Shift+← and Shift+→. With one pair, plain arrow keys also switch revisions. Click the screenshot again for actual pixels, where the keys scroll the image.

## Capture manifests

For a current-state review, including an initial app comparison, use this shape.

```json
{
  "title": "Order review",
  "intro": "Synthetic data, 390 × 844",
  "captures": [
    {"app":"Template","page":"Review","size":"Phone","theme":"Light","portrait":true,"current":"reference.png"},
    {"app":"Dispatch","page":"Review","size":"Phone","theme":"Light","portrait":true,"current":"dispatch.png"}
  ]
}
```

For a before-and-after report, replace `current` on **every** row with `before` and `after`. Keep the template when comparing across apps. An unchanged reference may reuse its verified capture on both sides. A single paired row looks like this.

```json
{
  "captures": [
    {
      "app":"Dispatch", "page":"Review", "size":"Phone", "theme":"Light",
      "portrait":true, "variant":"Compact",
      "before":"dispatch.png", "after":"dispatch-fixed.png",
      "frames":[[3,27,94,12]], "note":"The destination can wrap to a second line."
    }
  ]
}
```

- Use local PNG, JPEG or WebP files relative to the manifest. Each app, page, size, theme and optional variant tuple must be unique. If any row uses `variant`, label every row. Use identical labels for equivalent cases.
- Set `portrait` for phones. Use a distinct size label for each viewport. Resolve any image decoding or size warning before judging alignment. Inspect both versions of each pair.
- Optional `frames` are rectangles in percentages of the updated image, in left, top, width, height order. Measure each region on that view. Keep raw captures intact and save a separate highlighted copy for partial UI changes. The viewer toggles overlays on New images.
- The entire manifest is embedded. Include only display-safe data. Never run an untrusted manifest or bundle unrelated metadata.
