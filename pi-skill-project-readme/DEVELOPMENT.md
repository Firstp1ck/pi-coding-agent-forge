# Development guide: Project README

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Package contents

- `skills/project-readme/SKILL.md` — routing, evidence-first workflow, audience profiles, safety boundaries, and completion criteria.
- `skills/project-readme/references/PROJECT-README-TEMPLATE.md` — canonical adaptive README template and profile-specific ordering guidance.
- `skills/project-readme/references/PROJECT-TECHNICAL-TEMPLATE.md` — advanced user reference scaffold, user-operation boundaries, and navigation rules.
- `skills/project-readme/references/PROJECT-DEVELOPMENT-TEMPLATE.md` — contributor guide scaffold for architecture, interfaces, state, validation, and maintenance.
- `skills/project-readme/references/SECTION-DECISIONS.md` — rationale for including, conditionally including, relocating, or excluding README sections.
- `skills/project-readme/scripts/check_readme.py` — offline check for links, anchors, fences, placeholders, private paths and headings. Prints JSON and exits 0 without findings, 1 with findings, 2 on bad input.
- `skills/project-readme/tests/test_check_readme.py` — fixtures with defective and clean input for the check.
- `skills/project-readme/tests/test_skill_contract.py` — standard-library contract tests for routing and required workflow terms.
- `tests/routing/project-readme.json` — positive, negative, and ambiguous routing cases.

The published package includes both user guides, this contributor guide, the skill contract, all four references, the contract tests, the routing fixture, and the license. The archive can run the package test suite without the source repository. The repository-catalog assertion alone skips outside the monorepo.

## Intended routing

Use for requests to create, harmonize, restructure, audit, review, or update a project README. Separately approved companion creation may support that README task. Do not route requests whose primary outcome is writing a standalone technical or contributor guide, API reference material, release notes, generic prose, or unrelated implementation work.

The skill's model-invoked instructions guide behavior but do not install the package, modify runtime settings, or provide hard enforcement. Repository-local policy and explicit write authorization remain authoritative.

## Contract boundaries

The implementation must keep these behaviors aligned across the skill, template, references, and tests:

- inspect repository evidence before making project claims;
- choose a user-oriented or developer/library-oriented profile;
- preserve useful verified content in update mode;
- keep development and implementation information out of user-oriented READMEs;
- retain essential safety, privacy, destructive-operation, and compatibility warnings near affected user steps;
- offer agent capture of the running app with explicit approval, user-supplied images or an explicit opt-out for missing visuals. Keep review-only runs read-only and reject fabricated screenshots;
- ask independently for exact-path creation consent for each missing companion and record approved, declined, or unanswered decisions;
- create no declined, unanswered, empty, duplicate, or review-only companion, and preserve existing files unless their edits are authorized;
- keep advanced user operations in `TECHNICAL.md` and implementation, API/tool contracts, schemas, tests, and maintenance in `DEVELOPMENT.md`;
- write and verify approved destinations before removing relocated README content, and link only to existing destinations; and
- omit irrelevant optional sections rather than leaving empty scaffolding.

Changes to package naming, routing boundaries, profiles, required visual behavior, or documentation-layer policy are product-contract changes and should be reviewed together with the contract tests.

## README design references

These examples informed the default outline. They are design references only. The skill works offline and must verify every claim against the target project.

| Example | Pattern to reuse |
| --- | --- |
| [Pacsea](https://github.com/Firstp1ck/Pacsea#readme) | Group the logo and verified badges near the title. Adapt community links and the compatibility table to the target project. Explain what a reader can do in each featured view. |
| [DocPilot](https://github.com/Firstp1ck/docpilot#readme) | Explain what happens to the original document and flag prerelease limits early. |
| [T3 Code](https://github.com/pingdotgg/t3code#readme) | Use the full page as a guide to length. Group action links under a centered title, explain benefits and give setup choices distinct headings. |
| [Heretic](https://github.com/p-e-w/heretic#readme) | Make project status hard to miss and keep the first command close to its prerequisites. |
| [Nitter](https://github.com/zedeus/nitter#readme) | State the purpose plainly and use short, scannable feature bullets. |
| [Pi](https://github.com/earendil-works/pi#readme) | Walk from installation to an actual task and link to deeper guidance. |

Check the default outline separately from the optional sections. The length guidance applies to the whole Markdown file. The contract tests check that the workflow, template and technical reference agree on the target. They impose no word count on individual projects. The default outline puts a worked quick start before the capability list and gallery. Keep alternative shell commands separate and include the exit or reset step when relevant. For a library, substitute a public example and its result. For a small tool, check that the opening and first action can stand alone. The contract tests check the scaffold, not the quality of generated prose.

The outline tests check for optional project identity, community links and platform information before Quick start. They also check that alternative launch commands have their own block before the shared task and that General usage pairs a recurring action with its result. Keep project-specific URLs and compatibility claims out of the reusable outline.

The Items example pairs two sample records with one matching CSV row. Keep that input, search and result consistent across the prose, alt text and any optional diagram. For a layout check, follow the primary link by keyboard at a narrow width, then hide images and verify the instructions still explain the result. The skill ships its own design guidance and requires no external skill.

## Companion template evidence

The companion templates use the repository documentation layers in [AGENTS.md](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/AGENTS.md) and these inspected package examples:

| Package documents | Patterns used |
| --- | --- |
| [Writer technical reference](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-writer/TECHNICAL.md) and [development guide](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-package-writer/DEVELOPMENT.md) | Complete user commands, requirements, storage, privacy, recovery, contributor setup, implementation contracts, state, and validation limitations |
| [Brave Search technical reference](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-brave-search/TECHNICAL.md) and [development guide](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-extension-brave-search/DEVELOPMENT.md) | User configuration, credentials, commands, scheduling detail, and focused contributor checks |
| [HTML Report technical reference](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-html-report/TECHNICAL.md) and [development guide](https://github.com/Firstp1ck/pi-coding-agent-forge/blob/main/pi-skill-html-report/DEVELOPMENT.md) | Skill requirements, contributor resource inventory, routing, and verification |
| This package's [technical reference](TECHNICAL.md) and development guide | Evidence rules, audience profiles, write scope, limitations, and bidirectional document navigation |

The examples inform section choices, not exceptions to policy. Some existing technical references mix in tool contracts or contributor details; the new technical template excludes those categories under `AGENTS.md` and places them in the development template instead. The templates remain self-contained in the published skill and do not require these sibling packages at runtime.

This is a lightweight skill-contract addition with no runtime implementation, migration, new dependency, installation, or publication. It adds two optional scaffolds and file-specific creation consent to one existing documentation workflow. The templates do not make every section mandatory, and consent instructions are not a deterministic write guard.

Contract tests check the consent instructions, review and existing-file boundaries, template layer separation, Markdown structure, resource references, and package inclusion. They do not execute a model conversation or prove that a model follows the guidance.

## Verification

From the package directory, run:

```bash
npm test
node -e "JSON.parse(require('node:fs').readFileSync('tests/routing/project-readme.json', 'utf8')); console.log('routing JSON: PASS')"
npm pack --dry-run --json
```

From the repository root, also run:

```bash
git diff --check -- '*.md' ':(exclude)**/node_modules/**' ':(exclude)**/vendor/**'
```

Tests require Python 3.10+ and use only the standard library. The discovery pattern in the npm test script uses double quotes so it works in both POSIX shells and npm's default Windows shell. Single quotes in the Windows npm script made the pattern literal and produced zero discovered tests. Review the dry-run tarball listing to confirm that only the paths declared in `package.json` are included. The package has no npm runtime dependencies.

## OMP compatibility verification

The existing `pi.skills` manifest is also discovered by OMP 19.2.1. No host-specific entry point or runtime dependency is needed. Preserve `SKILL.md` and the four reference files byte for byte when changing package delivery or documentation. In particular, each missing companion still requires separate exact-path approval.

Use disposable HOME, XDG directories, and a working directory with an environment allowlist that excludes live credentials. Run checks through the host's `t3-build` launcher when available.

1. Link the final package with `omp plugin link /absolute/path/to/pi-skill-project-readme` and start a fresh process. Run `omp read skill://project-readme`. Compare the complete delivered body with the source and assert independently selected policy passages about companion consent and evidence preservation.
2. Read all four references using the actual linked paths reported by OMP, appending `:raw` to each path. Default file reads number lines and can truncate long lines. Compare the complete raw contents with source bytes. Do not treat discovery alone as delivery evidence.
3. Install the same package into isolated Pi state. Use Pi RPC `get_commands` to verify `skill:project-readme` discovery.
4. Run the existing Python suite and routing fixture checks. Pack an actual archive, compare every member with its source bytes, extract it, and rerun the suite. Verify all three guides, four references, and required routing fixture are included.
5. Check Markdown whitespace, fences, headings, and local navigation. Template links describe destinations in the generated project and must be assessed as template examples.
6. Capture real OMP PTY output and replay its raw bytes with the repository's `dev/omp/render-terminal.mjs` renderer, pinned xterm.js 6.0.0, and headless Chromium. Retain commands, exit status, source hashes, raw output, and PNG hashes beside the screenshots.

These checks verify instruction delivery, resource access, packaging, and Pi discovery. They do not call an external model or establish model compliance with consent and other instructions. No live user configuration, sessions, or authentication should be used.
