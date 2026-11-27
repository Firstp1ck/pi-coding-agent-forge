# Development guide: Frontend design

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package layout

- `skills/frontend-design/SKILL.md` contains the installable skill and requires a behavior pass before implementation.
- `skills/frontend-design/references/expected-behavior.md` contains the behavior classification, trigger-based checklist, application scenarios, acceptance checks, and external sources. The skill requires reading it before coding. Keep it in the published file list.
- `tests/skill-contract.test.mjs` checks package metadata, frontmatter, required visual and behavior guidance, reference coverage, licensing, documentation links, and Markdown structure.
- `package.json` declares the Pi skill directory and npm tarball contents.

The package has no runtime code or dependencies.

## License and modification notice

The package uses Apache 2.0 and keeps the complete terms in `LICENSE`. The installable skill carries a short modification notice. Keep both files in the npm tarball.

## Behavior guidance design

The previous skill treated quality mostly as visual direction, with brief mentions of mobile, focus, motion, errors, and empty states. It did not require an inventory of controls, complete interaction flows, or observable behavior checks.

The revised skill keeps the visual workflow and adds three working categories: baseline usability, feature-dependent expectations, and product decisions. This classification is an engineering synthesis, not an industry standard. W3C WAI/APG, GOV.UK Design System, and Nielsen Norman Group support specific conventions; source links and qualifications live in the packaged reference.

Keep mandatory behavior rules in the main skill. Keep the detailed examples and rationale in the reference rather than duplicating them in several documents. A focused fix must not trigger a full redesign. An implied requirement must not become authorization to change business policy, retain sensitive data, or act on external systems.

The examples deliberately include hard cases: a failed settings save, out-of-order catalog responses, an uncertain payment result, a rejected member removal, a partial upload failure, and a rejected board move. Preserve their distinction between an observable frontend result and a backend guarantee.

## Testing

From the package root, run:

```bash
npm test
npm pack --dry-run --json
```

The contract test uses Node's built-in test runner and needs no installed dependencies. Inspect the dry-run file list whenever package metadata changes. The behavior reference must appear in the tarball, since a local link check alone cannot establish that npm will include it.

These are text and packaging contracts, not evidence that a model follows the instructions or that a generated application is usable. When evaluating model behavior, give it a brief with unstated expectations, such as notification settings backed by an existing service. Inspect whether it loads stored values, retains edits on failure, avoids false success, and checks keyboard use without being prompted for each detail. Also test a static article or visual-only brief to detect unnecessary scope expansion. Record the model, tools, prompt, output, and actual interaction evidence rather than claiming a behavioral improvement from text tests alone.

From the repository root, also run:

```bash
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```

## OMP and Pi delivery verification

Preserve `SKILL.md`, `references/expected-behavior.md`, the `pi.skills` declaration, and the complete published file list. Compare both instruction files byte-for-byte with the accepted baseline and record their SHA-256 hashes. This compatibility work changes installation guidance only.

Run verification through `t3-build` on hosts that provide it. Use fresh HOME, XDG configuration, cache and data directories, and a disposable working directory under the launcher's NVMe `TMPDIR`. Give child processes an environment allowlist with only those paths and basic executable, locale and terminal settings. Do not copy live auth, provider settings, sessions, or memory.

With the installed OMP 19.2.1 binary in that isolated environment, run:

```bash
omp --version
omp plugin link /absolute/path/to/npm-packages/pi-skill-frontend-design
omp read skill://frontend-design
omp read skill://frontend-design/references/expected-behavior.md
```

Assert that both complete source documents appear in the delivered output. Also choose important passages independently of the contract test, including the boundaries on consequential product decisions and uncertain payments. Repeat the reads from a second disposable project to verify the link's cross-project scope. Retain command arguments, exit codes, stdout, stderr, source hashes, package tree identity, and the final-version dry-run file list. Confirm the reference is packaged and no runtime dependencies were introduced.

For Pi regression coverage, install the local package into a separate fresh home. Run Pi with `--mode rpc --no-session`, send a `get_commands` request, and assert that the response contains the skill command `skill:frontend-design` from the installed package. Run any repository routing fixtures that cover this skill, plus the existing package suite and Markdown link, fence and whitespace checks.

Capture actual OMP link and read commands in a PTY. Keep the raw bytes and render them with the repository's pinned xterm.js 6.0.0 renderer in headless Chromium. Inspect the resulting PNGs and record their hashes. Delivery and discovery evidence does not establish live model compliance, browser interaction, or completion of a frontend task.

## Release maintenance

Use the repository's npm release workflow after the package tests and dry-run tarball check pass. Publication is a separate external action and requires explicit approval. Keep the package name, install command, root catalog entry, and repository directory metadata in sync when renaming the package.
