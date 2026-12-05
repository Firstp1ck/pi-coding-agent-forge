# Development guide: Discover Software

Contributor-only implementation, testing and package-maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package layout

- `skills/discover-software/SKILL.md` owns invocation, filters, workflow and output requirements.
- `skills/discover-software/references/discovery-sources.md` owns source patterns, tool adapters, search bounds and retrieval limits.
- `package.json` declares Pi's skill directory and an explicit publication file list.
- Repository-level `tests/routing/discover-software.json` contains manual routing examples. It is development data and is excluded from npm.

There is no executable discovery engine or dependency installation step. Keep personal runtime histories, credentials, probe transcripts and local evaluation artifacts outside the package. Published instructions must not contain draft enablement notes.

## Validation

From the repository root:

```bash
node dev/scripts/validate-skill-routing-fixtures.mjs \
  --skill-root ./pi-skill-discover-software/skills
git diff --check -- README.md pi-skill-discover-software tests/routing/discover-software.json
bash dev/scripts/check-publish-readiness.sh \
  --target pi-skill-discover-software --skip-auth
```

Use an available Agent Skills validator and skill evaluator on the packaged `SKILL.md`. Inspect the installed Pi loader against an explicit package skill root without changing user settings. These checks establish delivery and structure, not model routing accuracy, discovery recall or candidate installability.

When changing research behavior, exercise the affected public search or media route within a bounded budget. Distinguish actual retrieval from documentation-only capabilities and record the evidence outside the publishable files. Confirm that every applicable recommendation gate still holds, particularly rendered image inspection, installation-page provenance, result counts and age-neutral evaluation. Do not run candidate installers to test this workflow.

For GUI-criteria changes, check both available and unavailable `frontend-design` paths. Verify that a real task screenshot can pass without pretending interaction tests ran, that a marketing-only image cannot qualify, and that a demo sequence supports only its observed states. New-design instructions must not become requirements for existing native interfaces or terminal tools. Keep evaluation runs tied to the skill revision they actually read; preserve earlier results when criteria change during a test batch.

## Prepare a release

From this package directory:

```bash
npm pack --dry-run
npm pack
npm publish --dry-run
```

Inspect the archive in a temporary directory. It should contain only the manifest, license, three package documents, skill instructions and source reference. Check that relative document links resolve from the unpacked archive and that Pi discovers exactly `discover-software` from the declared skill path. There are no lifecycle scripts or npm dependencies to run or install.

The initial version is `0.1.0` with public access configured for the scoped package. After the user authorizes publication and registry credentials are ready:

```bash
npm publish --access public
```

Preparing a package does not install or enable it in an agent host, publish it, push commits or create a release. Keep those actions separately authorized. Subsequent releases follow the repository's version and publication workflow.
