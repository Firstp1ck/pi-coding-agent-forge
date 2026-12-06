# Development guide: Prompts Code Workflows for Pi

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Command contracts

- `/fix` — fix a reported issue end-to-end with verification.
- `/test-audit` — audit test quality and runtime; `--fix` permits confirmed test and test-setup corrections only.
- `/edge-case-review` — request a read-only Neon edge-case search and independently verify candidates.
- `/performance-boost` — implement major measured performance improvements with Neon while preserving the workflow's contracts.
- `/project` — start, update, or resume work from an outcome.
- `/implement` — implement a complete plan document through delegated waves, review, edge-case search, and VM or GUI verification, ending in an unmerged pull request.
- `/incident` — triage incidents with impact, severity, mitigation, and investigation plan.
- `/issue-fix` — turn an issue into root-cause analysis and implementation plan.
- `/issue-new` — draft a clean maintainer-friendly issue.
- `/land-page` — build five distinct landing-page concepts at `/1` through `/5`.
- `/recomended` — implement the latest agent recommendations, excluding any points supplied as arguments.
- `/code-review-prompt` on both hosts, plus Pi `/review` — review code for correctness, security, performance, and maintainability.
- `/sum-issue` — summarize current feature/fix state and next step.

## `/land-page` prompt contract

The template accepts all trailing text through `$ARGUMENTS` and treats it as optional design or project context. Keep these requirements intact when revising it:

- Five implemented concepts at `/1` through `/5`.
- A usable concept switcher on every route.
- Meaningfully different art direction rather than palette-only variations.
- Real copy and working interactions.
- Responsive and accessible output.
- Repository inspection before edits and verification afterward.
- Conflict handling for existing routes and approval before major dependency changes.

The prompt stays framework-neutral so it can follow the target project's router and component conventions. It moved here from the unpublished `@firstpick/pi-prompts-frontend` package, which was removed.

## Local installation

For contributor testing from the repository root, use an isolated Pi home:

```bash
t3-build pi install ./pi-package-prompts-code-workflows
```

The user-level OMP link and checkout lifetime are documented in [TECHNICAL.md](TECHNICAL.md).

## Validation

From the package directory:

```bash
t3-build npm test
t3-build npm pack --dry-run --json
```

The test compares the complete alias file byte for byte against the canonical review template and checks that `pi.prompts` lists the alias. `prepack` runs that check before packaging. Confirm that all templates, the alias, the generator, and all three documentation layers appear in the archive. There are no runtime or first-party dependencies to update.

## `/fix` evidence contract

The prompt distinguishes observed failures, baseline failures, and inferred causes. It preserves dirty work, derives independent regression expectations, validates the original scenario after fixing, and removes temporary instrumentation. Production-only failures can use captured evidence with explicit limits instead of inventing a successful reproduction. No delegation or new dependency is mandatory.

## Review alias ownership

Keep `commands/review.md` canonical. Two hosts can take `/review` before the template expands. OMP 19.2.1 intercepts it in both interactive and print modes. In Pi 1.6.0, the Review extension registers the same name, and Pi dispatches extension commands before prompt templates. The generated `commands/code-review-prompt.md` gives both hosts a name that no known extension or built-in claims. Pi's explicit `pi.prompts` list names every shared template and the alias. OMP discovers the alias in `commands/` alongside the original templates. No OMP manifest is needed.

The alias replaced the earlier OMP-only `commands/firstpick-review.md` in 0.1.10. Do not reintroduce that name.

OMP's linked-package sub-discovery scans the conventional `commands/` directory. Merely adding an OMP manifest with a path outside that directory did not expose the alias in the installed 19.2.1 host. Keep the generated file in `commands/`, and include new shared templates in Pi's explicit resource list.

`scripts/sync-prompt-aliases.mjs` holds the canonical-to-alias map. After editing the canonical review template, regenerate the alias:

```bash
t3-build npm run sync:aliases
t3-build npm test
```

The check fails when the alias is missing, differs by any byte, or is absent from `pi.prompts`. Do not edit the generated alias independently or add a runtime command framework. The other nine original names remain unchanged. The Git and PR and the Release and Docs prompt packages use the same script shape with their own maps.

## Host delivery verification

Use disposable HOME, XDG directories, and a workspace with an environment allowlist. Link the package in that isolated OMP home, install it in that isolated Pi home, and start fresh processes. Never load live credentials, settings, sessions, or memory.

For each command and the alias, send multiword context through the installed host to a scripted loopback SSE provider. Compare the complete received user prompt with the canonical body after `$ARGUMENTS` and `$@` expansion. Verify fixed-body templates too. This proves delivery, not model obedience. The provider must return only a labeled echo and never call tools or execute the requested workflow.

Also exercise `/code-review-prompt` in a real interactive OMP terminal and in Pi with the Review extension installed. Confirm that the alias delivers the complete package body while the extension and OMP's native `/review` stay registered. Do not invoke the extension or native reviewer in delivery checks. Preserve raw PTY bytes and render them with the repository's pinned xterm.js 6.0.0 headless renderer. Record host versions, exact commands, exits, full requests, source hashes, package tree, and artifact hashes. Compare every original template against the pre-change Git revision to prevent accidental policy changes.

## Focused review prompts

`commands/test-audit.md` accepts optional scope and `--fix`. Keep report-only behavior as the default, independently derived expected results, comparable timing evidence, and preservation of useful coverage. Fix mode changes confirmed test defects and setup, and reports product defects separately.

`commands/edge-case-review.md` accepts a plan, diff, files, or workflow. It requests one bounded read-only Neon review, then requires independent verification and explicit disposition of candidates. Missing model access must not become an unreported substitution. The optional Firstpick guidance path must not become a prerequisite on other installations.

The manifest exposes both commands directly. Host delivery checks should compare their complete expanded bodies, including multiword scope and the literal `--fix` argument. Packaging checks must include both files. Template delivery does not prove model compliance or review quality.

## Performance prompt contract

`commands/performance-boost.md` accepts a workflow and optional speedup target through `$ARGUMENTS`. Preserve the ambitious implementation goal, baseline before changes, structural bottleneck investigation, real elapsed-time measurements, equivalent workloads, and correctness and recovery checks. A requested multiplier is a hypothesis. Never convert an operation-count reduction or an isolated faster step into a claim about the complete workflow without measuring it.

The selected Neon model may work directly or through supported delegation. Host worker contracts and independent review rules still apply. The prompt must report unavailable model access and material tradeoffs, and must not weaken behavior or raise resource limits to meet a target. Packaging and host delivery checks must include this template with multiword context and a target.
