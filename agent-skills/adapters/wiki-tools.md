Design or review a local documentation search integration and test how well it retrieves exact evidence.

Identify the official corpus, supported formats, update mechanism and expected users. Read references/generalized-wiki-quality-improvements.md. Inspect the target's existing integration and use its template if available. Confirm destination and scope before generating files.

Check missing and stale documentation, extraction boundaries, cross-links, version selection, truncation reporting and citation accuracy. Compare realistic questions to independently selected pages and headings, including ambiguous terms and an absent term. Report retrieval quality, output size, failures and untested cases. Never install documentation or change host settings implicitly.

Check that every page a finished skill cites still exists. Run this from the skill directory with Python 3.

```sh
python3 scripts/check_cited_paths.py "$SKILL_FILE" --base "$DOCUMENTATION_ROOT"
```
