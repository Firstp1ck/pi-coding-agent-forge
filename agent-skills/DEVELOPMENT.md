# Development guide: Firstpick Agent Skills

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Build and verify

Use a Git checkout of this monorepo, Node.js 22.20+, npm, Python 3.10+ and ripgrep. From this directory on Linux, run the following commands.

```sh
npm ci --ignore-scripts
npm run catalog:check
npm test
npm pack
```

The last command produces a local npm archive. Packing requires the prepack script. Consumer installs can disable lifecycle scripts. Never install the checkout globally. The CLI dependency is pinned for tests only.

## Try a local archive

To check an unpublished build, start in a separate test project with a package.json. Install the archive and the skills CLI as development dependencies. Replace the example path and version with the archive produced by `npm pack`.

```sh
npm install -D --ignore-scripts skills /path/to/firstpick-agent-skills-VERSION.tgz
```

Installation alone does not enable skills. Follow [Try one skill](README.md#try-one-skill) to inspect and enable a selected workflow.

## Source ownership

The original packages own Pi and OMP discovery, tools and instructions. The companion package has no host manifest. Its read-only catalog command lists the shipped skills. Vercel's skills CLI owns project links and its lockfile. The package has no install hook and does not discover or edit user configuration.

## How a change reaches npm

Edit a skill in its original package. Stage new files before running checks. The builder reads working copies of Git-tracked files, so it sees edits to tracked files immediately. It discovers direct `skills/<name>/SKILL.md` entries in public first-party skill, package and extension directories. Keep helper files inside the skill or add an explicit copy rule. Check new skills for host dependencies before shipping.

Packing regenerates `dist/catalog.json` and the skill folders from scratch. The catalog maps source directories to shipped skills. Never edit the generated files. Private packages, deprecated entries, the summary alias, native-only editors, tests and duplicate vendor trees stay out. Duplicate names and unexpected licenses stop the build. The archive has no runtime dependency on source packages.

## Review adapted workflows

Use existing skill instructions whenever possible. For a workflow tied to host tools, put the portable description on the first line of `adapters/<name>.md`, then the body after a blank line. The builder makes adapted workflows explicit-only by default. The five documentation skills [allow automatic invocation](#documentation-skills). Writer references, scanner documentation and helper scripts ship inside each selected folder so copying one skill preserves its resources. The nested authoring guide is a reference. Keep it out of skill discovery.

Each replacement has a source in `adapters.lock.json`. For a new adapter, add its source path and stage the adapter. Use the original SKILL.md for a replacement or the extension directory for a standalone workflow. The check covers the original instructions, including the canonical Pi versions of generated lifecycle skills. For standalone extensions it covers README, TECHNICAL and tracked JavaScript, TypeScript, Python and shell code outside tests, fixtures and vendor trees. Package version bumps alone need no review.

Run `npm run catalog:check` to see which sources changed. Compare the named workflows with the originals and update the adapters where needed. After reviewing, record only those names and commit the lock changes with the source edits. For example, after checking the search workflow, run the following commands.

```sh
npm run adapters:accept -- brave-search
npm run catalog:check
npm test
```

Each acknowledgement updates just the named entries. Any outstanding reviews keep the check red. A digest detects changed inputs. It cannot tell whether a workflow is equivalent.

## Documentation skills

`corpora` in `catalog.mjs` maps each of the five skills to the helper's `--topic`. The builder composes each `SKILL.md` from `adapters/local-docs.md`, the shared online-first workflow, and `adapters/<name>.md`. A topic adapter starts with the description line. Its body has exactly three parts separated by `---` lines: the target and official sources, the local copy, and safety with any extra checks. The build fails if the parts are missing.

The five generated skills omit `disable-model-invocation` and set `policy.allow_implicit_invocation: true` in `agents/openai.yaml`. Their descriptions let the host select a skill when the prompt matches its topic. The generated file always includes the host-permissions instruction.

The native Pi skills describe a local-first workflow with Pi tools. `onlineFirst` in `build.mjs` adapts those statements in the copied references and stops the build if one is left over, or if a read-only flake command lacks `--no-write-lock-file`. When a native reference changes, run `node build.mjs` and read the matching files in `dist/skills/<name>/references/`. `adapters.lock.json` only covers the native `SKILL.md`.

The builder copies `scripts/local-docs.py` into all five skills. Keep it a single file that uses only the Python standard library, because a copied skill cannot import anything else.

- It prints one JSON object of at most 16 KiB and exits with 0 for `found` or `no-match`, 1 for a failed lookup and 2 for invalid arguments. Error codes are `usage`, `timeout`, `missing-corpus`, `empty-corpus`, `search-unavailable`, `search-failed`, `invalid-snapshot`, `version-mismatch`, `output-limit` and `read-failed`.
- Ordinary topics run ripgrep with fixed arguments, without its config file and without following links. The helper parses at most 40 candidate pages. `omittedFiles` counts usable results that were not returned, and `uninspectedFiles` counts candidates that were never parsed. The second also sets `incomplete`. It ranks name matches, then headings, then the number of matches. Equal pages are sorted by path.
- `fit` drops lower results first, then shortens the best one. If that is still too large, the lookup fails with `output-limit`.
- `Folder` reads every page. Where `dir_fd` and `O_NOFOLLOW` exist, it opens each folder below the root from its parent, so a replaced folder cannot redirect a read. Linux uses `O_PATH`, which needs only search permission on a folder. Systems without it also need read permission. Folders above the root are resolved once and trusted. Elsewhere it checks the resolved path before opening, and the result carries a note.
- Parsing and ranking check the deadline as they go, and `main` checks it again before it prints a result. A watchdog ends the process one second after the deadline if a read hangs.
- Quickshell validation repeats the checks in the snapshot reader and setup command of `pi-extension-quickshell-wiki-local`, and is stricter about metadata: integer schema and count fields, a UTC `downloadedAt`, Qt versions that equal the ones on the pages, and well-formed `unavailableQtPages` that name each page once and none from the inventory. Change both when the snapshot format changes. The helper searches only inventory records and requires every numbered page to match its record exactly. Lower limits than the setup command's would reject valid snapshots.

Run the focused tests after a change to the helper or its adapters.

```sh
node --test --test-name-pattern='local-docs|an npm consumer' test.mjs
```

## Release

From the repository root, the normal Pi or OMP `/release-npm` selection includes `agent-skills`. Keep it selected when releasing a source package. A narrow target list stays exact. For a bundle-only preview, use `npm run release:plan` here. To check a specific source with the bundle, run this from the repository root.

```sh
dev/scripts/release-workflow.sh --plan --targets pi-skill-architecture-review,agent-skills
```

The coordinator explicitly runs `prepublishOnly` in its temporary workspace even when npm suppresses implicit hooks. The same builder runs at `prepack` for ordinary npm archives. Both check adapter drift before replacing any output. Review failures block the bundle. Other independent candidates can proceed.

On first publication the coordinator uses the manifest version. Later it compares the packed contents against npm and prepares the next version only for a changed archive. A source-only change can trigger that comparison. A review acknowledgement alone stays out of the archive. The checkout version and local links remain untouched. Review the proposed version and approve the exact packages through the normal release flow.

## Compatibility checks

The consumer test installs the real archive offline in a temporary project with a private home. It exercises filtered sync, dry run, a pre-existing skill, removal, copy mode, invocation policies, local references, CLI inspection and representative Node and Python helpers. It also installs each documentation skill alone in a path with spaces, removes the bundle and runs the copied helper. It checks that every top-level skill is selected or explicitly excluded. The excluded names cover retired skills, duplicate aliases and editors requiring native safety tools. Native provider integrations, session controls, UI extensions and the shared runtime library have no standalone skill entry.

The release tests run the repository workflow against a disposable Git repository and a local registry fixture. They cover initial release, unchanged content, sibling changes, scoped adapter review, blocked packaging and the absence of uploads.

When adding a package, verify the helper paths after installation and keep credentials and writable state outside the installed tree. Preserve package and upstream licenses. The frontend-design skill uses Apache-2.0. Review manual workflow differences against the source extension. Installation tests cannot establish model compliance or host-specific approval enforcement.

## Portable ZIP

The [Forge release workflow](../DEVELOPMENT.md#github-releases-after-npm-publication) reads the verified public npm tarball for the exact version. It takes the built skills and catalog from `dist/`, retains licenses and the technical reference, and adds manual installation instructions. It rejects unsafe entries, missing skill files and catalog mismatches. The ZIP uses sorted paths and fixed timestamps. The SHA-256 sidecar names the ZIP so users can verify both downloads in the same directory. The workflow does not run downloaded package code.
