---
name: repo-explorer
description: Map an unfamiliar repository or find where something is implemented, before you change, review or plan it. Returns the key files, symbols and dependencies for one question. Not needed when you already know the file or symbol.
license: MIT
compatibility: CLI fallback scripts require Python 3 (`python3`, or `py -3` on Windows).
---

# Repo explorer

The user should get an answer to their question with files and lines they can open, not a tour of the repository. The explorer finds candidates cheaply; you confirm them in the source.

Skip it when one search would do: a known symbol, an exact error text or a handful of files.

## Explore

**With the `repo_explorer_explore` tool** (Pi and OMP), call it directly. It indexes, extracts, validates and writes its report in one step:

```json
{"targetPath": "/abs/repo", "goal": "session token refresh login middleware", "budget": "compact", "includeEvidence": false}
```

If the call fails, report the error. Then use targeted searches, not a broad shell exploration.

**Without that tool,** run the scripts from this skill's directory (`python3` on Linux/macOS, `py -3` on Windows). Keep the index in a new private directory outside the repository, because it holds paths and source details:

```bash
# Linux / macOS (on Windows PowerShell: $WORK = New-Item -ItemType Directory (Join-Path $env:TEMP "repo-explorer-$(Get-Random)"))
WORK=$(mktemp -d)
python3 scripts/build_repo_index.py --repo "$REPO" --output "$WORK/index.json"
python3 scripts/extract_explorer_handoff.py --index "$WORK/index.json" --goal "$GOAL" --budget compact --include-evidence false > "$WORK/handoff.json"
python3 scripts/validate_handoff.py --input "$WORK/handoff.json"
```

Stop if a command fails. Remove `$WORK` when you are done.

## Ask a goal it can match

Files are ranked by the words in the goal, not by meaning. Use names the code is likely to contain: "invoice pdf render email", not "how do customers get their bills". Run one goal per question.

- `depth`: `shallow` for structure only, `standard` by default, `deep` when you need external dependencies too.
- `budget`: raise it to `normal` or `full` only when the result says that something useful was omitted.

## Check the result

- **`high` relevance means the words matched.** Tests and docs often rank above the code they describe. Open the files, find where the behavior really happens, and follow one call from the entry point to the effect.
- **Look at `omitted`, `errors` and `explorer_limitations`.** If the implementation is missing, narrow the path or change the words once, then search for the exact term.
- **`index_stale`** means the index is older than 24 hours. Build it again.
- **An empty dependency map is not proof** that nothing depends on the code. Imports are traced by pattern; dynamic loading, configuration and calls are not. Search for callers before you call a change safe.

Do not repeat a good result with a broad search, and do not read whole files when a section answers the question.

## Answer

Lead with the answer, then the few places that matter. Mark what you read and what only the index suggests, and give your confidence (high, medium or low) with the reason.

> Session refresh happens in `auth/session.py:88` (`rotate_token`), called by the middleware at `web/middleware.py:41` on every request.
> To change the lifetime, edit `settings.py:112`; `tests/test_session.py:30` pins the current 15 minutes.
> Not checked: the mobile client has its own copy of the lifetime according to `docs/mobile.md`, but that repository is not here.

A person gets this prose. A calling agent gets the validated JSON handoff with all its fields. Exploration is read-only.

## Reports

The native tool writes a diagnostic report (`repo-explorer-effectiveness-<timestamp>-<repo-key>.md`) under the user state directory (outside the installed skill folder; override with `REPO_EXPLORER_REPORT_DIR`) and returns its path as `effectiveness_report`. Only mention that internal path in your reply when troubleshooting or when the user asks for diagnostics. The files contain repository paths and are not cleaned up automatically.
