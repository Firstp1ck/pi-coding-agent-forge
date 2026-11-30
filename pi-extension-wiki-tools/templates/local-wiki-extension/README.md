# {{displayName}} local wiki

Search your local {{displayName}} documentation in Pi or OMP and retrieve focused passages with local citations.

## What you can do

- Search local pages before consulting web sources.
- Read page headings and extract selected sections.
- Follow local links and check parser/link fidelity with a smoke test.

## Install

For a published package in Pi:

```bash
pi install npm:{{packageName}}
```

For this generated local folder, use `pi install /absolute/path/to/generated-package` or `omp plugin link /absolute/path/to/generated-package`. Keep the linked directory and start a fresh session. OMP links are user-level across projects.

## How to use it

Populate `{{docsPath}}` with your local documentation. If you configured an upstream repository, explicitly run `{{setupCommand}}` to clone or update it. Then run:

```text
/{{extensionId}}_wiki-status
/{{extensionId}}_wiki-smoke-test
```

Ask a {{topicName}} question and request a local source citation. Missing docs stop topic lookup and show setup guidance.

## Before you start

Retrieval reads local files. Setup can change the configured documentation checkout when you explicitly run it. Review the generated topic guidance and corpus-specific search behavior before relying on answers. {{mutationWarnings}}

## Technical details

See [TECHNICAL.md](TECHNICAL.md) for commands, local storage, compatibility and troubleshooting.
