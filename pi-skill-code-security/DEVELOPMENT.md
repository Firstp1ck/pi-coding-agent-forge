# Development guide: Code Security

Contributor-only implementation, API, architecture, testing, and maintenance information.

[Back to README](README.md) · [Advanced user technical reference](TECHNICAL.md)

## Additional implementation details

- Adds the `code-security` skill to Pi's skill library.
- Guides agents to invoke the skill for code security reviews, leaked secret checks, dependency risk, unsafe shell/Python/TypeScript/Rust patterns, auth/input-validation flaws, SAST-style audits, or supply-chain concerns in repositories.
- Bundles `skills/code-security/SKILL.md` plus any supporting references, scripts, tests, fixtures, or assets used by the skill.

## Secret scan script

`skills/code-security/scripts/scan_secrets.py` runs `gitleaks dir` and `gitleaks git` with `--redact` and copies only the rule, file, line, commit and date from the report. Do not pass through gitleaks' error text or the `Match`, `Secret`, `Message`, `Author` or `Email` fields. A missing or failing scanner must exit with 2.

```bash
t3-build python3 -m unittest discover -s pi-skill-code-security/tests -p '*_test.py'
```

The tests build their token at runtime, so the repository holds none. Two tests are skipped when `gitleaks` is missing.

## Verify OMP delivery

With an isolated HOME, XDG configuration and workspace, link the checkout with `omp plugin link /path/to/pi-skill-code-security` and run `omp read skill://code-security`. Check the delivered instructions against the source. This verifies delivery, not model compliance.
