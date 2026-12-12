Find verified fixes in a troubleshooting archive or record a new solution with its evidence.

Use the user's chosen private LEARNINGS_DIR. Ask for the directory if unknown. Read LEARNINGS-SUMMARY.md and the relevant original notes before relying on a past solution. Verify the evidence against the current system. Cite each lesson used.

For an authorized write, check for duplicates and record the symptom, failed approaches, fix and verification in a concise Markdown note. Exclude secrets and personal data. Preserve existing notes. In a dedicated archive only, with LEARNINGS_DIR explicitly set to its absolute path, refresh from this skill directory with Python 3.10+.

```sh
python3 scripts/sync-learnings.py
python3 scripts/summarize-learnings.py
```

The scripts archive copies of root Markdown notes and rebuild manifest.json, INDEX.md and LEARNINGS-SUMMARY.md. Stop on errors. Verify the new summary entry and its source link.
