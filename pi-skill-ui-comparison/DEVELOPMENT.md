# Development guide: UI Comparison

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package boundaries

Pi discovers [ui-comparison](skills/ui-comparison/SKILL.md) through the package's skills directory. The main agent controls capture and edits. The [review brief](skills/ui-comparison/references/reviewer.md) lets a separate agent inspect the images without inheriting the writer's diagnosis. The package does not launch browsers or reviewers on its own.

The [gallery recipe](skills/ui-comparison/references/gallery.md) defines the manifest and command line. The [renderer](skills/ui-comparison/scripts/render.py) embeds local images in the [viewer](skills/ui-comparison/scripts/viewer.html) using data URLs. It escapes less-than signs in the JSON payload to keep labels inside the script. Treat manifests as trusted local inputs because they select files to embed.

The viewer derives each comparison by grouping on every field except the selected dimension. A group needs at least two members. The original four-field paired format remains supported. Variants add a fifth identity field. A current-only manifest avoids inventing a historical version. Image decoding and size checks run in the browser on displayed images.

## Checks

Run from the package directory.

```sh
npm test
node ../dev/scripts/validate-skill-routing-fixtures.mjs --fixtures tests/routing --skill-root skills
npm pack --dry-run
```

The Python tests exercise the CLI, image embedding, escaping, variants and rejected inputs. The [routing examples](tests/routing/ui-comparison.json) distinguish screenshot comparisons from general design and functional testing.

Set `UI_COMPARISON_CHROMIUM` to the Chromium executable when running `npm test` to exercise the generated controls in a temporary headless browser profile. Without it, the browser test skips.

For visual verification, render one current-only gallery and one paired gallery with two apps, themes, sizes and variants. Open them offline. Check the six views, reverse the pair, zoom, switch revisions and toggle outlines. In the expanded viewer, check that buttons and arrow keys follow the filtered order, wrap at both ends and preserve the selected revision. A single result hides the navigation controls. Remove one dark capture and verify that only apps with both themes appear in the theme comparison. Verify that inconsistent image dimensions under one size label produce a warning.
