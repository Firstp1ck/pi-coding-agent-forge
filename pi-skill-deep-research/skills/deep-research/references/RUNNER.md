# Run the evidence classifier

The classifier needs Python 3 (`python3`, or `py -3` on Windows). It sorts claims and studies you already collected and applies fixed rules. It does not search and does not judge study quality.

Use one new directory per investigation, outside the installed skill. `mktemp -d` (POSIX) or `New-Item -ItemType Directory (Join-Path $env:TEMP "deep-research-$(Get-Random)")` (Windows PowerShell) is for a one-off run, because the system may delete it. To continue later, use a directory in the project's approved location. Put `claims.json` and `evidence.json` there in the format of the [scientific workflow](SCIENTIFIC.md). Leave out sensitive data.

`SKILL` below is the directory that contains this skill's `SKILL.md`.

```bash
SKILL=/absolute/path/to/deep-research
RUN=$(mktemp -d)
python3 "$SKILL/scripts/run_deep_research.py" \
  --topic "Caffeine and sustained attention" \
  --claims-file "$RUN/claims.json" \
  --evidence-file "$RUN/evidence.json" \
  --policy "$SKILL/policy.json" \
  --schema "$SKILL/output-schema.json" \
  --state "$RUN/state.json" \
  --output-json "$RUN/output.json" \
  --output-md "$RUN/output.md"
```

Add `--topic-summary TEXT` to put your overview into the output. The state file is created on the first run and updated later. Do not run two classifiers on the same state file at once, because it is not locked.

| Exit | Meaning |
|---|---|
| 0 | Classified |
| 1 | Input or output rejected. The reasons are on stderr. |
| 2 | Some sources were unreachable |
| 3 | No evidence for any claim |

Output checks cover required fields, IDs and verdict names, not the whole JSON Schema. Read `failures` in the output even after exit 0.
