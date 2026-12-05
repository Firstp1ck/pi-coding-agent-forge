# Development guide: Skill Creator

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Host entries and shared contract

Pi keeps `pi.extensions: ["./extensions"]` and `pi.skills: ["./skills"]`. OMP uses a complete separate manifest with the same skill resource and `omp/skill-creator.ts`. OMP manifests replace rather than merge Pi manifests. Both hosts register the same three tools with the existing TypeBox schemas, labels, guidelines, text results, and `details` reports in `extensions/skill-creator.ts`.

`registerSkillCreator` accepts an internal output-options callback. The native entry supplies protected roots using OMP's exported `getAgentDir`, `cfgSkillsCustomDirectories`, `settings`, and `getActiveSkills`. It reads these at each call. Conventional project and user roots supplement these host values; Claude user configuration honors `CLAUDE_CONFIG_DIR`. The compiled host does not expose the source-only `config` module, so the adapter does not import it. These are host imports, not a new first-party runtime dependency. The Pi entry supplies no extra options. Model parameters cannot override the internal root list.

The shared library still uses the configured Pi agent directory and preserves generated skill body/routing policy. The guard applies to package skeletons as well as standalone drafts, compares lexical and canonical destinations, resolves the existing portion of missing paths, and checks each output file to prevent an existing symlink from targeting an active skill. On `ENOENT`, `lstat` distinguishes absent entries from dangling symlinks; relative link targets are resolved with a bounded link count. Native roots include GitHub/OpenCode project directories. Configured roots ignore blank entries and preserve literal `@` prefixes, unlike model-supplied file references. File creation uses exclusive `wx` unless overwrite was explicitly requested. This closes ordinary overwrite races but is not a multi-file transaction or an adversarial symlink race defense. The explicit discovered-output approval override is unchanged.

Native loaded-skill roots are used only for output protection, not bank enumeration. Roots with no loaded resource and arbitrary plugin manifest layouts are not inferred. CLI operation cannot query a running host; its conventional-root and agent-override guard is described in the technical reference.

## Tool and executable contracts

`skill_create_draft` accepts inline `sourceNotes` or source paths. The notes and patch tools require `sourceNotesPath` and `sourcePatchPath` respectively. The shared options preserve `name`, description/invocation/routing inputs, `reusability`, evidence/count, output controls, tests, evaluator, local-only mode, overwrite, and explicit discovered-root approval. No tools were renamed and this package registers no slash commands.

Success returns `content: [{type:"text", text: ...}]` and `details` with `ok`, name/paths, package flag, written files, validation, evaluator, warnings, and enablement guidance. Reusability, path, read, and overwrite failures throw through the host's normal tool error boundary. CLI exit status is 0 for a successful report, 1 for failed validation/evaluation, and 2 for argument or generation exceptions. Result fields and source selection order are unchanged.

`skills/skill-creator/scripts/skill_creator_lib.mjs` owns generation, sanitization, reusability validation, output guards, generated tests, and CLI parsing. The three executable `.mjs` wrappers preserve their entry points. The manifest ships the skill, every reference/example, scripts, tests, and all three guides. Protected instruction/reference/routing files must remain byte-identical unless a separately approved policy change is required.

## Project verification authoring

`skills/skill-creator/references/PROJECT-VERIFICATION.md` supplies the conditional authoring workflow linked from the canonical skill. It reuses the existing draft tools; no parser, tool schema, generator, dependency, or output guard changes. The agent completes the scaffold with observed application instructions and proves a journey separately from structural evaluation. Regenerate the enclosing OMP inventory from the canonical source rather than editing that copy.

## Verification

From this package directory:

```bash
t3-build python3 -B -m unittest discover -s skills/skill-creator/tests -p 'test_*.py' -v
t3-build npm pack --ignore-scripts --json
```

`test_skill_creator.py` covers the original contracts. `test_output_roots.py` covers standard roots, ancestor roots, package-skeleton bypass, aliases in both directions, an existing output-file symlink, native-injected custom roots, the explicit override, safe siblings/defaults, and byte preservation on overwrite refusal. The original changed cases fail on 0.1.0. Six additional cases cover dangling links in both directions, a missing-target link chain, cyclic links, blank custom roots and literal `@` roots. The 0.1.2 host fixture checks GitHub/OpenCode roots and restart catalogs as well.

`skills/skill-creator/tests/host-runtime.py` runs actual stock Pi/OMP with a loopback OpenAI-compatible provider, PTY capture, synthetic HOME/agent/workspace, a fixed request budget, and bounded process-group cleanup. Invoke with `--package`, `--host omp|pi`, and a new `--out` directory. It needs the installed test host, Python, `ip`, and TypeBox. It resolves TypeBox from the installed `pi` executable, or accepts `--typebox-dir /path/to/typebox` (`PI_TYPEBOX_DIR` is the environment equivalent). Before network setup, output creation or host launch, it checks the package name, resolves an entry inside that package, and verifies `Type.Object` and `Type.String` construct the expected schema. Missing, unrelated or unusable packages fail with the dependency error; the fixture installs nothing. Run inside `t3-build env -i` with allowlisted NVMe-backed scratch and `unshare -Urn`, never live configuration. The fixture raises loopback only, disables implicit providers/update checks, and supplies synthetic model credentials.

The fixture dispatches all three tools, checks exact independently composed sanitized source-reference/fixture bytes, routing examples, generated tests, reusability and overwrite refusal, discovered-root protection, native custom roots including a default-output collision, full skill/reference reads, and Node execution through the host-reported skill path. It restarts before and after an explicit synthetic fixture installation to establish discovery boundaries. Its `--baseline` mode expects the original native-root defect and intentionally fails on 0.1.0. Requests, results, persisted files, environment, commands, statuses, and raw terminal bytes are retained even on failure.

Check source and final extracted archive outside the checkout with an explicit dependency graph. Compare each archive member with source bytes and each protected file with the required base. Render retained PTY frames with repository `dev/omp/render-terminal.mjs`, pinned xterm.js 6.0.0, and headless Chromium; inspect and show those images. Registration alone is insufficient. Actual workflow quality, live model compliance, other platforms, and enclosing bundle integration remain separate gates.

## Packaging and release limits

Version 0.1.3 corrects the remaining static relative-link case from the bounded review: missing file targets are resolved from their canonical parent before the discovery check. The matching regression refuses a discovered destination beneath an aliased parent, while a safe relative destination still works. Source and archive host checks verify refusal and restart catalog absence. The original incomplete review attempts remain recorded; this correction does not establish review completion.

Version 0.1.4 corrects the safe-output regression retained by Astra R2. Missing targets are resolved component by component so an intermediate alias is followed before a later `..`; existing targets still use native `realpath`. The missing-target path retains the 40-link bound and refusal on other filesystem errors. A kernel-write control and a complete generated-file comparison establish the expected safe sibling independently. The contributor preflight also rejects an unrelated package, a missing entry and unusable builders before setup. All earlier protected-root and overwrite tests remain required. These are bounded parent corrections; the original review verdict and incomplete Sol slot remain recorded without another review round.

There is no new runtime dependency, storage migration, enablement change, or shared utility import; no unpublished utility minimum is introduced by this vendor. Pi's existing peer dependencies remain intact. Parent lifecycle manifest/version changes, combined loading, reviews, and release decisions belong to the integrating parent. Local host/archive verification does not establish a fresh registry installation or authorize publication.
