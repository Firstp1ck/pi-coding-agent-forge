# Development guide: Frontend design

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package layout

- `skills/frontend-design/SKILL.md` contains the installable skill. It sorts the request by size first, so a small change does not start a redesign.
- `skills/frontend-design/references/expected-behavior.md` contains the behavior classification, trigger-based checklist, application scenarios, acceptance checks, and external sources. The skill asks for the rows that match the controls being built, because reading all of it for every fix costs more context than it returns. Keep it in the published file list.
- `skills/frontend-design/references/five-design-rules.md` holds the video attribution, evidence limits, and scoped examples for new designs or substantial redesigns. Research provenance lives in this guide. The file is included in the published file list.
- `skills/frontend-design/references/dashboards.md` adds conditional metric definitions, chart selection, comparison rules, data states, and an independently worked numerical example. Keep its router in the main skill and include the reference in the published file list.
- `tests/skill-contract.test.mjs` checks package metadata, frontmatter, reference links, the main scope and safety boundaries, reference coverage, licensing, documentation links, and Markdown structure.
- `package.json` declares the Pi skill directory and npm tarball contents.

The package has no runtime code or dependencies.

## License and modification notice

The package uses Apache 2.0 and keeps the complete terms in `LICENSE`. The installable skill carries a short modification notice. Keep both files in the npm tarball.

## Dashboard guidance

The dashboard reference is an independently written synthesis inspired by Otabek Abdiraimov's third-party dashboard-design skill, with pinned attribution links in the reference. It adds dashboard-specific decisions without duplicating the general behavior checklist. Preserve the distinctions between counts and rates, percentage points and relative change, and missing data and observed zero. Its worked example must retain unequal denominators so averaging daily rates gives a different answer from the correct period rate.

Load this reference only for dashboard or data-heavy interface work. Existing definitions, thresholds, design systems, accessibility conventions, and task scope remain authoritative. Do not introduce a mandatory visual style, hover-only essential help, custom-control requirement, or promotional sign-off.

The package tests check instruction delivery, file availability, and document integrity. They do not establish numerical correctness in a future application or prove that a model follows the guidance. Verify a generated dashboard using independently expected values and affected rendered outputs in that application.

## Behavior guidance design

The previous skill treated quality mostly as visual direction, with brief mentions of mobile, focus, motion, errors, and empty states. It did not require an inventory of controls, complete interaction flows, or observable behavior checks.

The revised skill keeps the visual workflow and adds three working categories: baseline usability, feature-dependent expectations, and product decisions. This classification is an engineering synthesis, not an industry standard. W3C WAI/APG, GOV.UK Design System, and Nielsen Norman Group support specific conventions; source links and qualifications live in the packaged reference.

Keep mandatory behavior rules in the main skill. Keep the detailed examples and rationale in the reference rather than duplicating them in several documents. A focused fix must not trigger a full redesign. An implied requirement must not become authorization to change business policy, retain sensitive data, or act on external systems.

The examples deliberately include hard cases: a failed settings save, out-of-order catalog responses, an uncertain payment result, a rejected member removal, a partial upload failure, and a rejected board move. Preserve their distinction between an observable frontend result and a backend guarantee.

Reusable-text copying and copywriting restraint were added from direct user feedback on the design workbench. Copying is contextual, not a requirement to make every paragraph interactive. Verify actual clipboard round trips with non-sensitive multiline fixtures, keyboard activation, pending repeated activation, and denial/unavailable recovery. Do not equate a mocked success or a changed button label with a clipboard write. Existing secret-access and masking policies remain authoritative.

The restraint rule targets decorative overlines, redundant metadata, and implementation commentary in the main flow. It does not weaken required labels, necessary state, accessibility, or truthful feedback. Source attribution requested by a user should remain available through an inspector or reference.

The 2026-11-28 implicit-behavior research extends the existing reference with conditional conventions and observable checks rather than another feature catalog. Primary sources are W3C WAI/APG and WCAG Understanding, GOV.UK, MDN and IBM Carbon. Keep the source-to-claim qualifications in the reference: automatic versus manual tab activation and autocomplete are pattern choices; switch names remain stable; same-process answer reuse does not imply cross-session storage; GOV.UK's error-summary presentation and Carbon's table details are system conventions. Selection scope, data-type-correct sorting and partial-batch recovery are explicitly identified as engineering synthesis.

For evaluation, choose only controls present in the brief. Check native navigation and editing, multi-step Back/correction, explicit-selection cancellation versus acceptance, slow manual tabs, switch state/rejected-save recovery, temporary-help dismissal and existing selection scope. Verify results at the actual browser/service boundary using benign data. Real IME and password-manager checks must be distinguished from synthetic-event guards; source research and package tests do not prove live model compliance. This update leaves the demo website, publication, installation settings, package version and dependencies unchanged.

The modal-backdrop preference comes from direct user feedback, not a universal accessibility claim. Its conditional rule and acceptance checks live in the behavior reference. The workbench exercises actual pointer press/release sequences for backdrop dismissal, inside and padding clicks, drags crossing both directions, focus return and unchanged underlying draft/controls, including both portable copies. Keep significant-edit and required-decision exits under their established protection; do not treat dismissal as confirmation or proof of network cancellation.

The subsequent workbench motion revision generalizes the design guidance from direct user feedback: appropriate animation across the experience, chosen with intent and creative judgment. Keep the video's narrower suggestions identified as source inspiration, not current effect or count constraints. Do not promote the workbench's specific icons, parallax distances, timings or hover treatment into skill requirements. Readability, predictable controls, reduced motion and appropriate control over persistent movement remain the practical boundaries.

## Five-rule design adaptation

The initial visual additions used chapter metadata and two written summaries. The current revision also uses a successful Gemini video-analysis request on November 28, 2026: the original YouTube URL was supplied as video input to `gemini-3.6-flash`, and its timestamped explanations and qualifications were reviewed against the skill. This is model-generated analysis, not a recovered verbatim transcript or an independent human viewing. Chapter links use the watch-page metadata; Gemini's timestamps differ by a few seconds. No numerical conversion or revenue claim or psychological explanation has been adopted as a verified result.

Keep these rules integrated into the existing workflow: first-screen comprehension with one primary action, color emphasis, visual depth, purposeful motion, and optional useful samples with minimal completion effort. Allow motion to serve character, continued exploration and functional feedback without restricting it to a fixed list of jobs or effects. Preserve semantic colors and brand constraints, ask for visible depth on pages that present something and quiet surfaces in dense tools, allow static motion treatment when appropriate, and keep new tools, contact gates, or business logic behind the existing product-scope boundary. The video suggests background context, overlapping section edges, and lifted actions; these are optional techniques rather than a universal style. A focused fix must not load a new design process.

For future behavioral evaluation, compare a service landing-page brief with a dashboard or static article. Check whether the first gets relevant messaging and restrained emphasis while the others avoid invented heroes, calculators, lead forms, and animations. Verify sample results against independently supplied domain rules. Package tests and source checks alone do not establish those outcomes.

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

Run verification through the host's resource limiter on hosts that provide it. Use fresh HOME, XDG configuration, cache and data directories, and a disposable working directory under the launcher's NVMe `TMPDIR`. Give child processes an environment allowlist with only those paths and basic executable, locale and terminal settings. Do not copy live auth, provider settings, sessions, or memory.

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

## Feedback from the Stargate example

The user found the small repeated labels, row-card expansion, quiet entertainment motion and visually flat composition unsatisfactory. The skill now requires rendered front/middle/back separation in the primary composition and evaluates motion energy against the product's character. Keep animation guidance general; do not encode particular portal effects, distances or timings as universal rules. The label exception is based on useful task information, not on a label being small or conventional.

The behavior reference adds detail-view stability: choose the opening pattern for the browsing task and verify neighboring geometry, surrounding scroll and focus across opening and dismissal. This does not ban accordions for intentional document expansion or mandate a modal for every interface. Treat the strengthened preferences as user-directed adaptations rather than claims about the video's exact wording or accessibility standards.

The utility-icon and dropdown defaults also come from direct user feedback. Keep recognizable utility actions visually concise without weakening accessible names, focus, target size or truthful action/state semantics. Dropdown checks must include the open surface and its supported themes, not just the closed trigger. Preserve native or established accessible interaction patterns and document platform-owned styling limits. These defaults apply to controls present in the task; they do not require adding theme switching or other utilities to every page.
