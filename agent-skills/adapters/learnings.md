Find verified fixes in a troubleshooting archive or record a new solution with its evidence.

Use the user's chosen private LEARNINGS_DIR. Ask for the directory if unknown, then set it to its absolute path and run the scripts with Python 3.10+ from this skill directory. Search with the words of the symptom, such as the error text, tool and component.

```sh
python3 scripts/learnings.py search dhcp lease no default route
```

Open each note you want to rely on. Before applying its fix, check that the cause exists on the current system. Cite each lesson used.

For an authorized write, record a verified solution. A note has a title line and the fields Issue, Tried, Solution and Verification. Exclude secrets and personal data. The script refuses incomplete notes and likely duplicates. Then rebuild the index.

```sh
python3 scripts/learnings.py add < note.md
python3 scripts/sync-learnings.py
python3 scripts/summarize-learnings.py
```

The add command reports that its own index refresh did not run in this portable copy. The two commands after it do that work. They archive copies of root Markdown notes and rebuild manifest.json, INDEX.md and LEARNINGS-SUMMARY.md, so use a dedicated archive. Stop on errors. Verify the new summary entry and its source link.
