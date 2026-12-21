# Technical reference: Wiki Tools for Pi

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

Pi extension + skill for creating local wiki/documentation extension packages from the repository wiki templates.

## Compatibility and installation

The native adapter targets OMP 19.2.1; Pi retains its existing commands and package entry. Linux verification uses Pi 1.6.0. Other platforms are unverified. Package tooling requires Node.js 22.18 or newer. OMP itself runs through its own runtime.

Use `omp plugin link /absolute/path/to/pi-extension-wiki-tools` for a local checkout with dependencies available. The link is user-level across projects. Retain the directory and start a fresh session after linking or changing resources. The OMP checkout needs `@firstpick/pi-utils` 0.3.3 or later in the 0.3 series.

Generated packages keep both host entries and their skill resources. Link the generated folder with `omp plugin link /absolute/generated/folder` or install it with `pi install /absolute/generated/folder`, then start a fresh session. Existing generated packages need an explicit template update to gain OMP support. Preview first and preserve customizations before applying.

Generated OMP packages require `@firstpick/pi-utils` 0.3.3 or newer. When `/firstpick-skills` is active in the terminal, its global, model and branch selections control skill-triggered wiki guidance. Disabling that skill leaves unrelated prompts alone; explicit topic requests can still use the local docs.

## Registered commands

- `/wiki-templates` — lists available template directories.
- `/wiki-create <repo-url-or-topic> [--repo-url URL] [--target-dir DIR] [--doc-format markdown|asciidoc|html] [--dry-run] [--overwrite] [--yes] [--agent-review] [--no-agent-review]` — interactively creates a new local wiki package. In UI mode it prompts for missing input, previews inferred values, lets you choose dry-run/create, validates after writing, and by default queues an agent review/tuning pass. If the first argument is a repository URL, names and the setup command are inferred from that URL. Generic repo names like `documentation`, `docs`, and `wiki` use the repository owner as the topic.
- `/wiki-update <repo-url-or-topic> --target-dir DIR [--overwrite] [--apply]` — previews or applies a template refresh. Defaults to dry-run; `--apply` writes files.
- `/wiki-validate <target-dir>` — validates a generated wiki package.

Commands also accept a JSON object, for example:

```txt
/wiki-create https://github.com/example/example-wiki.git
/wiki-create https://github.com/example/example-wiki.git --yes --no-agent-review
/wiki-create {"repoUrl":"https://github.com/example/example-wiki.git"}
/wiki-create {"topicName":"Example","docsPath":"/absolute/local/docs","targetDir":"./example-local","yes":true,"agentReview":false}
```

## Example

Creation and update also accept these advanced naming and corpus options. Their JSON keys are useful when values contain quotes or code:

| Flag | JSON key | Use |
| --- | --- | --- |
| `--display-name` | `displayName` | Human-readable wiki name |
| `--extension-id` | `extensionId` | Tool and command prefix |
| `--skill-name` | `skillName` | Generated skill name |
| `--package-name` | `packageName` | Published package name |
| `--docs-path` | `docsPath` | Local documentation folder |
| `--file-extensions-regex` | `fileExtensionsRegex` | Matching documentation filenames |
| `--prompt-detection-regex` | `promptDetectionRegex` | Topic detection pattern |
| `--setup-command` | `setupCommand` | Setup command shown in guidance |
| `--template` | `template` | Local template name or absolute folder |
| `--diagnostics-examples` | `diagnosticsExamples` | Read-only diagnostic examples |
| `--mutation-warnings` | `mutationWarnings` | Topic-specific safety guidance |

Custom search tuning is available to integrators through the model-tool contract in [DEVELOPMENT.md](DEVELOPMENT.md). Review template code before using it.

```text
/wiki-create https://github.com/example/example-wiki.git --doc-format markdown
/wiki-validate ./pi-extension-example-wiki-local
```

Each generated package includes wiki-specific setup, status, and smoke-test commands. The generated setup command shallow-clones or updates the configured repository in the local docs path. Template parsers currently support `markdown`, `asciidoc`, and `html`; see `DEVELOPMENT.md` for model-tool contracts and generated naming conventions.

## Safety

`create_wiki` and `/wiki-create` refuse to write into an existing target unless `overwrite: true` / `--overwrite` is set. `/wiki-create` is safe by default in interactive UI mode because it previews before writing. `update_wiki` defaults to `dryRun: true`; use the dry-run plan before overwriting customized package files.

Dry runs create no output directory and queue no review. Unattended `--yes` creates without a review unless `--agent-review` is also supplied. Interactive creation offers create with review, dry run, create without review, and cancel. Cancellation writes nothing.

OMP cancels a pending creation dialog on session changes, tree navigation, clearing or shutdown. A late answer cannot create a package or queue a review in another session. Only one creation dialog can be open at a time. This does not roll back files from a creation that already started writing.

An update without `--apply` is a preview. Applying without `--overwrite` adds missing files and skips existing ones. Use `--apply --overwrite` only after reviewing the plan and backing up custom files. There is no automatic rollback.

## Templates and generated storage

`WIKI_TEMPLATES_DIR` adds a template search root. Current-directory templates take precedence over bundled templates. A JSON request can set `template` to an absolute local directory. Templates contain executable extension code, so use sources you trust.

Generated packages default to `~/.<topic>wiki` for docs and `~/.cache/pi/<topic>-wiki-local` for their search cache in either host. Override the docs path during creation with `--docs-path`. Creation and validation do not clone or update upstream repositories. Generated setup is an explicit user command, and it uses Git only when a repository URL is configured. With no repository, populate the local docs path yourself.

## Check cited pages

Upstream projects reorganise their documentation, which leaves dead paths in a skill. With Python 3 installed, check a skill against the local copy:

```bash
python3 skills/wiki-tools/scripts/check_cited_paths.py ./pi-extension-example-wiki-local/skills/example-local/SKILL.md --base ~/.examplewiki
```

It only reads files and prints JSON. It exits with 0 when every page exists, 1 when a page is missing or no path was found, and 2 for a usage error.

## Troubleshooting

If commands are absent in OMP, check the retained link and start a fresh session with extensions enabled. If lookup reports missing docs, populate the configured local folder or explicitly run the generated setup command. Validation checks package structure and placeholders; it does not establish search quality or agent compliance. Review corpus-specific queries and citations before relying on a generated package.
