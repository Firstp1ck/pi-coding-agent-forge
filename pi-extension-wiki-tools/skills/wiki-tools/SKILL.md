---
name: wiki-tools
description: Create, update, tune and validate Pi and OMP packages that search a local documentation copy, using create_wiki, update_wiki, list_wiki_templates and validate_wiki. Use it to turn a documentation repository into a local wiki, or to repair one after its documentation moved.
license: MIT
---

# Wiki Tools

A generated package is finished when real questions find the right page and section. `validate_wiki` cannot show that: it only checks that the files and package entries exist.

## 1. Profile the documentation

Before generating, find out where the documents are, their format (`markdown`, `asciidoc` or `html`), the file extensions, and whether pages are built from includes or partials. The format decides the parser, and the wrong one produces wrong titles and headings without an error.

## 2. Generate

- `/wiki-create <repo-url-or-topic>` or `create_wiki`. In a terminal the command shows its inferred names and asks before it writes. Use `--dry-run` for a preview and `--yes --no-agent-review` for unattended scaffolding.
- For a topic `Example` the defaults are package `pi-extension-example-wiki-local` (pass `--package-name` to add an npm scope such as `@scope/pi-extension-example-wiki-local`), skill `example-local`, tools `example_wiki_*` and setup command `/example-wiki-local-setup`. If the repository is called `docs` or `wiki`, use the project name as topic.
- `/wiki-update` or `update_wiki` previews by default. `--apply` adds missing files; `--overwrite --apply` replaces tuned files, so only use it when the user asked for that and has seen the preview.

Creating a package does not download the documentation. Running the setup command, installing or publishing the package is a separate request.

## 3. Tune from measured searches

Write at least five questions a user would really ask, each with the expected page and heading, before looking at any search result. Include a renamed term and one question with very common words. Keep them in the package so they can be run again.

Run each through `<id>_wiki_search` with `limit: 5` and `<id>_wiki_extract`, and record:

| Question | Expected page | Rank | Section text answers it | Extract size |
| --- | --- | --- | --- | --- |
| change the boot order | `boot-nvme.adoc` | 4 | yes | 3.1 KB |

Report the result as a count, such as "4 of 5 in the top 5", and list the misses. From these results, score accuracy, effectiveness and token output out of 100. Below 90 in one of them, tune further or say what limits it.

For a miss, change one cause at a time in `index.ts` and rerun all the questions:

- Right page absent: file extension, include handling, or a missing `CONFIG.queryExpansions` alias.
- Generic pages rank first: `CONFIG.termWeights` or `CONFIG.searchStopwords`, taken from this documentation and not copied from another wiki.
- Wrong or missing headings: `CONFIG.format`. In AsciiDoc and Markdown, check that `#` comments inside code blocks are not listed as headings, and that a page made only of includes returns useful text.

## 4. Finish the generated skill

The generated `SKILL.md` is a starting point. Add what the tools cannot know: how to find the installed version, which facts changed between versions, the traps, and the changes that need permission. Keep the plain `rg` command so the skill works without the wiki tools. Leave tool parameters to the tool descriptions.

Check that every cited page exists, here and after each documentation update, because upstream projects move their pages:

```bash
python3 scripts/check_cited_paths.py <package>/skills/<skill>/SKILL.md --base <documentation-root>
```

The script is relative to this skill's directory. It exits 1 for missing pages and also when it found no path to check.

Then run `/wiki-validate <folder>`, the generated smoke test, and `npm pack --dry-run`.

## Report

State the hit count with misses, the validation and smoke test results, the documentation revision used, and what was not run, for example because the documentation is not downloaded.

For parser pitfalls and output-size targets, see [references/generalized-wiki-quality-improvements.md](references/generalized-wiki-quality-improvements.md).
