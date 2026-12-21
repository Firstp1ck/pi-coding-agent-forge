# Development guide: Discover Software

Contributor-only implementation, helper CLI contracts, testing, and package-maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package layout

- `skills/discover-software/SKILL.md` — skill contract covering the search funnel, defaults, UI bar, install rules and gallery output.
- `skills/discover-software/references/discovery-sources.md` — practical lane patterns, query rotation, helper CLI usage, and bounded X/Discord rules.
- `skills/discover-software/scripts/discover.mjs` — zero-dependency Node.js (>=20) ESM helper CLI for mechanical discovery, bulk repo inspection, and interactive HTML gallery rendering.
- `tests/discover.test.mjs` — automated `node:test` unit and smoke tests for `discover.mjs` (dev-only; excluded from the npm tarball via `package.json` `files`).
- `package.json` — declares Pi's `./skills` root, Node `>=20`, `test`/`check` scripts, and the explicit publish file list.
- Repository-level `tests/routing/discover-software.json` — routing fixture examples (dev-only; excluded from npm).

Keep credentials, probe transcripts, and local evaluation runs outside publishable files.

## Helper script (`scripts/discover.mjs`)

`discover.mjs` exports pure helpers for unit testing and runs as a CLI. `isMainModule()` compares real paths, because an installed skill is often a symlink. The subcommands are:

1. **`harvest`** — Phase 1 structured lead discovery:
   - Queries GitHub via authenticated `gh search repos` (automatic fallback to `https://api.github.com/search/repositories` when `gh` is unavailable or unauthenticated) across star bands (`10..500`, `500..3000`), recent emerging repos (`stars:0..100` pushed within ~270 days), and a native/TUI pass (`desktop OR tui OR gtk OR qt OR tauri OR terminal`, disabled with `--web-only`).
   - Queries Hacker News Algolia Show HN (`https://hn.algolia.com/api/v1/search?tags=show_hn&query=...`), extracting linked forge repos from `url` and `story_text`.
   - Deduplicates leads by normalized canonical URL and writes `{ generatedAt, ghAuthenticated, totalUniqueLeads, ledger, leads }`.

2. **`inspect`** — Phase 2 bulk repo inspection:
   - Accepts `--in <leads.json>` or `--urls <u1,u2,...>`, `--limit <n>`, `--concurrency <n>`, and optional `--download-media <dir>`.
   - Fetches repo metadata, `LICENSE` text/SPDX ID, commit count (via `Link` header `per_page=1`), top-level file listing, newest non-draft release/prerelease assets (age-neutral), and full raw `README.md`.
   - Uses `extractInstallBlocks()` to parse Markdown structurally by heading, generate GitHub-compatible heading anchors (`githubHeadingSlug`), extract **entire fenced code blocks verbatim** without line filtering, and classify blocks into `CLI install`, `Release binary/package`, or `Source build` (flagging piped installers).
   - Uses `extractMediaUrls()` to resolve relative image paths and GitHub `/blob/` URLs to raw URLs, parse `<picture><source srcset>` and `<img>`/`<video>` tags, prioritize animated GIFs/demos, and filter badges/shields separately.

3. **`gallery`** — Self-contained interactive HTML gallery generator:
   - Accepts `--in <verified.json>` and `--out <gallery.html>` (embeds readable local image files `<=5 MB` as base64 data URIs unless `--no-embed` is passed).
   - Renders side-by-side candidate cards with lightbox zoom, multi-frame thumbnail switcher, interactive filter/sort controls, one-click verbatim install copy, a single top-level visual/install disclaimer, and separate **Adjacent / Partial fit**, **Exclusions**, and **Search coverage** sections.
   - Escapes all untrusted text/attributes and restricts links to `http:` / `https:`.

4. **`example`** and **`check`** — `example` prints `EXAMPLE_SPEC`, the documented input of the gallery. `check` runs `checkGallerySpec()` and reports missing facts, unknown labels and duplicate repositories (exit 0, 1 or 2). The renderer replaces missing labels with defaults, so run `check` before `gallery`. Add new gallery fields to `EXAMPLE_SPEC` as well.

## Validation

From the package directory:

```bash
npm run check
npm test
```

From the repository root:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs \
  --skill-root ./pi-skill-discover-software/skills
git diff --check -- README.md pi-skill-discover-software tests/routing/discover-software.json
bash dev/scripts/check-publish-readiness.sh \
  --target pi-skill-discover-software --skip-auth
```

When changing discovery or parsing logic:

- Verify verbatim multi-line Docker/CLI command extraction retains all continuation lines and security flags.
- Exercise live discovery on at least one broad and one niche benchmark category, visually inspecting downloaded task screens and the rendered HTML gallery.
- Confirm `npm pack` excludes `tests/discover.test.mjs` and any temporary files, while including `skills/discover-software/scripts/discover.mjs`.
- Never execute candidate install/build commands during validation.

## Prepare a release

From `pi-skill-discover-software/`:

```bash
npm pack --dry-run
npm pack
npm publish --dry-run
```

Inspect the unpacked archive in a temporary directory beneath the host's scratch area. Confirm it contains only `package.json`, `LICENSE`, `README.md`, `TECHNICAL.md`, `DEVELOPMENT.md`, `skills/discover-software/SKILL.md`, `skills/discover-software/references/discovery-sources.md`, and `skills/discover-software/scripts/discover.mjs`. Check that relative Markdown links resolve and Pi discovers `discover-software` from `./skills`.

The initial unreleased version is `0.1.0` with public access configured. Publish only after explicit user authorization:

```bash
npm publish --access public
```
