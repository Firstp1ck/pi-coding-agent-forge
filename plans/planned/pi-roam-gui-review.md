# GUI review of the Pi Roam plugins

- **Status:** In progress
- **Scope:** the 12 `pi-roam-*` plugins: what a person sees and does in the page. Features, redesigns and releases are out of scope.
- **Base:** `4bce7dbc`

## Problem and intended result

The plugins were built one at a time and tested mainly by scripted page tests. Nobody has used each one as a person would, with mistakes, interruptions, a phone, the keyboard and the second language. The result is a list of reproducible failures per plugin, a fix with a test for each confirmed one, and a workflow catalog per plugin in `pi-roam-*/docs/gui-workflows.md`.

## How

Each plugin passes these steps. Three plugins are in work at a time.

1. **Find.** A GPT Sol agent drives the plugin in a disposable Pi with headless Chromium and a scripted model, and reports failures with steps and screenshots. It edits nothing.
2. **Verify and fix.** A Claude Opus agent reproduces each finding first, rejects what it can't confirm, then makes the smallest fix with a test that fails without it. It works on its own branch and worktree.
3. **Review, round 1.** A fresh Sol agent repeats the steps of each fix in the page, reviews the diff and explores on its own.
4. **Fix** what is accepted from it.
5. **Review, round 2.** The same reviewer checks only those fixes and regressions from them. A last small fix may follow. No third round.

The finder doesn't recheck its own findings: the reviewer does, as a fresh independent verifier.

## Delivery

One branch per plugin (`fix/roam-gui-<name>`), brought together on `main` after the full checks and tests of every changed plugin passed, and a look at all plugins loaded together. No push, no release, no version bump, and no apply on a running Pi.

## Progress

| Plugin | Find | Fix | Review 1 | Fix | Review 2 | On main |
| --- | --- | --- | --- | --- | --- | --- |
| overview | done | done | done | done | done | |
| thread-sidebar | done | done | done | done | done | |
| usage | done | done | done | done | done | |
| message-actions | done | done | done | done | done | |
| cite | done | done | done | done | done | |
| people-chat | | | | | | |
| themes | | | | | | |
| questionnaire | | | | | | |
| scoped-models | | | | | | |
| session-titles | | | | | | |
| prompt-rail | | | | | | |
| benchmark-guard | | | | | | |

## Problems

- Prompt Rail's whole test suite could not start on the base: the shared fixture read a `package.json` its seed plugin doesn't have. Fixed on `main` (`a485c0cd`).
- A test of People Chat hung once in the baseline run; the cause was a wait in the test that can miss its state.
