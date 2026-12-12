Map an unfamiliar repository or trace a feature into a compact, validated JSON handoff using local Python scripts.

Identify the repository, question and scope. Index only authorized source trees. The index contains local paths and source metadata. Keep it in a new private temporary directory outside the checkout, never in the skill installation.

Run the following with Python 3.10+ from the skill directory. Set REPO to the absolute target, WORK to that empty temporary directory, and GOAL to the user's question. Pass values as separate arguments.

```sh
python3 scripts/build_repo_index.py --repo "$REPO" --output "$WORK/index.json"
python3 scripts/extract_explorer_handoff.py --index "$WORK/index.json" --goal "$GOAL" --depth standard --budget compact --include-evidence false > "$WORK/handoff.json"
python3 scripts/validate_handoff.py --input "$WORK/handoff.json"
```

Stop on any failed command. Read the validated handoff. Confirm key symbols against source before editing, and follow up only on specific gaps. Report the relevant files, evidence, uncertainties and remaining checks. Remove only your own temporary outputs when finished unless the user requested the handoff.
