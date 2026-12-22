# Development guide: Bug Reporter

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `bug-reporter` skill to Pi's skill library.
- Applies to requested bug reports and tracked QA findings. Routine debugging and intermediate test failures do not require it.
- Bundles `skills/bug-reporter/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Verify OMP delivery

In an isolated home and workspace, run `omp plugin link /path/to/pi-skill-bug-reporter` and `omp read skill://bug-reporter`. Check the delivered text for the worked example and the rules for filing and retesting. This checks delivery without publishing an issue or calling a model.
