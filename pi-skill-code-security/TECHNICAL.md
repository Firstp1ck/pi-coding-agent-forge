# Technical reference: Code Security

Advanced user setup, configuration, compatibility, security, and troubleshooting information.

[Back to the human-friendly README](README.md) · [Contributor and implementation guide](DEVELOPMENT.md)

A Pi skill for code security reviews, leaked secret checks, dependency risk, unsafe shell/Python/TypeScript/Rust patterns, auth/input-validation flaws, SAST-style audits, or supply-chain concerns in repositories.

## Install

```bash
pi install npm:@firstpick/pi-skill-code-security
```

## OMP compatibility

OMP 19.2.1 can load the skill from a local checkout:

```bash
omp plugin link /path/to/pi-skill-code-security
```

This is a user-level link available across projects. Keep the checkout at that path available. Read the loaded instructions with `omp read skill://code-security`. Delivery of instructions does not guarantee that a model follows them.

## Safe review mode

Other secret scans can expose matching values in terminal or model output. Redact findings, avoid copying credentials into chat/logs, and rotate confirmed leaks through the owning service.

Read-only scanning may use project-provided tools. Installing scanners, running forced dependency fixes, updating lockfiles, rewriting Git history, and force pushing are separate mutating actions that require explicit approval. Prefer a report-only pass before remediation.

Discovered secrets are not written to memory files, issues or reports. Revoke the credential at its issuer first. Clones and forks keep old commits, so rewriting history does not undo a leak.

## Run the secret check yourself

The check needs Python 3, Git and `gitleaks` 8.19 or newer. Run it from the installed skill directory:

```bash
python3 scripts/scan_secrets.py /path/to/repo
python3 scripts/scan_secrets.py /path/to/repo --no-history
```

It scans the files and all commits of all branches and changes nothing. `--no-history` skips the commits. For each finding it prints the rule, file and line, whether Git tracks or ignores the file, and for old commits whether a remote branch contains them. It never prints the secret.

It exits with 0 when nothing was found, 1 with findings, and 2 for wrong input or a scan that did not run. A `.gitleaks.toml` or `.gitleaksignore` in the repository applies and can hide findings. The output says when one exists. A shallow clone misses older commits.

## Example view

```text
User: Audit this authentication change and Git history for security issues. Redact secret values and do not install tools, rewrite history, or apply fixes.
Agent: Performs a read-only, redacted assessment and separates remediation that needs approval.
```
