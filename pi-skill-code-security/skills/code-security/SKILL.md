---
name: code-security
description: Review code or a repository for security problems, including authorization, input handling, injection, leaked secrets and risky dependencies. Use for security reviews, audits and secret checks. Not for looking up CVEs of installed software, images or packages.
license: MIT
compatibility: Guidance works in any host. Optional secret scanning (`scripts/scan_secrets.py`) requires Python 3 (`python3`, or `py -3` on Windows) and `gitleaks` on PATH.
---

# Code Security

A good result is a short list of problems an attacker can really use. Each one names who the attacker is, what they send, the path through the code, and what they get. A review changes nothing. Rotating credentials, installing scanners, updating dependencies, rewriting history and force pushing each need approval.

## Review

1. Find out what the code protects and who can reach it: anonymous user, signed-in user, another tenant, local process, CI. Read this from routes, middleware and deployment files. State it as an assumption where the code does not show it.
2. Follow untrusted input from its entry to the dangerous use. Read the whole path, because a check often sits in middleware, a serializer or a wrapper. For every read and write by ID, look for the check that the object belongs to the caller. Scanners miss this kind of error most often.
3. Try to disprove each candidate. If a guard stops it, drop it. If you cannot see the guard, name the file or setting that would decide it.
4. Look for siblings. When one handler misses a check, search every handler of the same shape before you report one.

For a change, report what the change introduces or makes reachable. List older problems separately.

## Secrets

Run from this skill's directory (`python3`, or `py -3` on Windows; if Python or `gitleaks` is missing, report secret scanning as not run rather than claiming a clean result):

```bash
python3 scripts/scan_secrets.py /path/to/repo
```

It runs `gitleaks` over the files and the full Git history and prints rule, file, line and commit, never the value. Do not use `grep` or `git log -p` for this. They copy the secret into the transcript. When you need to look at a match, read the code around it and mask the value.

| Result | Meaning |
|---|---|
| `git: ignored` | A local file, not a leak. Mention it only if it is shipped, for example copied into an image. |
| `git: tracked` or `where: history` | Everyone with the repository has it. Removing it in a new commit does not help. |
| `on_remote_branch: true` | It left this machine. Treat it as known to others. |
| Test fixture, example or public key | Say why it is harmless, and leave it out of the findings. |

A real leak is fixed by revoking the credential at its issuer first. History cleanup comes later and is optional, because clones and forks keep the old commits. Do not test whether a credential still works: that is using it. Never write the value into an issue, note or report.

## Tools and dependencies

Use the scanners that are installed, in report mode, for example `shellcheck`, `cargo audit`, `npm audit` or `semgrep`. A scanner match is a place to look, not a finding. Name every check that did not run. A missing tool is not a clean result. `npm audit fix` and similar commands change the project, so they are fixes, not checks.

For a new dependency, check that the name is the intended project, and read its install scripts. Flag a package that is younger than a month, has had no release for two years, or has a single maintainer.

Suggested advisory urgency (unless the project or organization defines its own SLA): for Rust advisories (`cargo audit`), treat critical or unmaintained crates immediately, high within 24 hours, medium with the next release, low when convenient; for other ecosystems without Rust, prioritize by real exploitability, exposure, and whether the vulnerable code path is reachable.

## Report

Start with the repository, date and short commit, and a table that counts secrets, dependencies and code patterns by Critical, High, Medium and Low. Order findings by what an attacker gains and how easily, not by category. For each one:

> **Any signed-in user can download other customers' invoices** (high, confirmed by reading)
> `api/invoices.py:48` loads the invoice by the ID in the URL and never compares `invoice.account_id` with the session. `list_invoices` does filter, so the gap is only in `download`.
> Fix: load through `account.invoices`. Test: a second account gets 404.

Mark each finding as reproduced, confirmed by reading, or suspected with the missing evidence. After the findings, say whether `.gitignore` is adequate and which entries are missing, what you covered, what you did not, and which checks did not run. If nothing holds up, say so. Do not fill the list with hardening advice.
