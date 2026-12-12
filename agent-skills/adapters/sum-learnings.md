Rebuild the searchable summary and source index for a dedicated local troubleshooting archive.

Confirm the user selected a dedicated archive containing only intended notes. Require LEARNINGS_DIR set to that existing absolute directory. Stop if unset or ambiguous. The following Python 3.10+ helpers copy root notes to archive/ and replace manifest.json, INDEX.md and LEARNINGS-SUMMARY.md. Run from this skill directory only when those writes are authorized.

```sh
python3 scripts/sync-learnings.py
python3 scripts/summarize-learnings.py
```

Stop on failure. Verify the entry count in the manifest and check summary references against real source files. Report counts and output paths without exposing note contents.
