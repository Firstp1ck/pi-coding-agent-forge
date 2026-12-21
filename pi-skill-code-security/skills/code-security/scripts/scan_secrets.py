#!/usr/bin/env python3
"""Find secrets in a repository's files and Git history with gitleaks, as JSON without the secrets.

  python3 scan_secrets.py /path/to/repo
  python3 scan_secrets.py /path/to/repo --no-history     files only

Each finding names the rule, file, line and where it was seen. Values are never printed.
Read-only. Exit codes: 0 no finding, 1 findings, 2 wrong usage or a scan that did not run.
"""
import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

TIMEOUT = 600
GIT_TIMEOUT = 30


def git(repo, *args):
    """Return stdout, or None when git fails."""
    try:
        r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True,
                           timeout=GIT_TIMEOUT, stdin=subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout.strip() if r.returncode == 0 else None


def gitleaks(mode, repo):
    """Return (findings or None, reason). Its error text stays out, because it can quote file content."""
    if not shutil.which("gitleaks"):
        return None, "gitleaks is not installed"
    try:
        r = subprocess.run(["gitleaks", mode, "--redact", "--no-banner", "--exit-code", "0", "--log-level", "error",
                            "--report-format", "json", "--report-path", "-", "."],
                           cwd=repo, capture_output=True, text=True, timeout=TIMEOUT, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return None, f"gitleaks {mode} took longer than {TIMEOUT} s"
    try:
        found = json.loads(r.stdout or "null")
    except ValueError:
        found = None
    if r.returncode or found is None:
        return None, f"gitleaks {mode} failed with exit code {r.returncode}"
    return found, None


def file_state(repo, path, in_git):
    if not in_git:
        return "not a git repository"
    if git(repo, "ls-files", "--error-unmatch", "--", path) is not None:
        return "tracked"
    return "ignored" if git(repo, "check-ignore", "-q", "--", path) is not None else "untracked"


def scan(repo, history):
    in_git = git(repo, "rev-parse", "--git-dir") is not None
    result = {"repository": str(repo), "scans": {}, "findings": []}

    found, reason = gitleaks("dir", repo)
    result["scans"]["files"] = reason and f"not run: {reason}" or "done"
    states = {}
    for f in found or []:
        path = f["File"]
        states.setdefault(path, file_state(repo, path, in_git))
        result["findings"].append({"where": "files", "rule": f["RuleID"], "file": path, "line": f["StartLine"],
                                   "git": states[path]})

    if not history:
        result["scans"]["history"] = "not run: --no-history"
    elif not in_git:
        result["scans"]["history"] = "not run: not a git repository"
    else:
        found, reason = gitleaks("git", repo)
        result["scans"]["history"] = reason and f"not run: {reason}" or "done"
        if git(repo, "rev-parse", "--is-shallow-repository") == "true":
            result["scans"]["history"] += " (shallow clone, older commits are missing)"
        remotes = {}
        for f in found or []:
            commit = f["Commit"]
            if commit not in remotes:
                remotes[commit] = bool(git(repo, "branch", "-r", "--contains", commit))
            result["findings"].append({"where": "history", "rule": f["RuleID"], "file": f["File"], "line": f["StartLine"],
                                       "commit": commit[:12], "date": f["Date"], "on_remote_branch": remotes[commit]})

    exceptions = [n for n in (".gitleaks.toml", ".gitleaksignore") if (repo / n).exists()]
    if exceptions:
        result["exceptions"] = f"{', '.join(exceptions)} can hide findings"
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("repo", type=Path)
    parser.add_argument("--no-history", action="store_true", help="scan the files only")
    args = parser.parse_args()
    if not args.repo.is_dir():
        parser.error(f"{args.repo} is not a directory")
    result = scan(args.repo.resolve(), not args.no_history)
    print(json.dumps(result, indent=2))
    if result["findings"]:
        return 1
    skipped = [s for name, s in result["scans"].items()
               if s.startswith("not run") and not (name == "history" and args.no_history)]
    return 2 if skipped else 0


if __name__ == "__main__":
    sys.exit(main())
