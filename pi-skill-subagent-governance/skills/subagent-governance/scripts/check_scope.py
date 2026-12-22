#!/usr/bin/env python3
"""Check that all changes in a Git working tree stay inside the allowed paths, as JSON.

  python3 check_scope.py /path/to/worktree --base main --allow 'src/billing/**' --allow docs/billing.md

Covers commits since the merge base with --base, plus staged, unstaged and untracked files. A rename counts
as a change to both paths. Ignored files are not seen. In a pattern, * stays inside one folder, ** crosses
folders, and a plain folder name covers its content. Read-only.
Exit codes: 0 inside, 1 a change outside, 2 wrong usage or Git failed.
"""
import argparse
import json
import re
import subprocess
import sys

TIMEOUT = 60


def git(repo, *args):
    r = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True, timeout=TIMEOUT, stdin=subprocess.DEVNULL)
    if r.returncode:
        raise RuntimeError(r.stderr.strip() or f"git {args[0]} failed")
    return r.stdout


def paths(text):
    return {p for p in text.split("\0") if p}


def pattern(glob):
    glob = glob.removeprefix("./").rstrip("/")
    parts = {"**/": "(?:.*/)?", "**": ".*", "*": "[^/]*", "?": "[^/]"}
    body = "".join(parts.get(p) or re.escape(p) for p in re.split(r"(\*\*/|\*\*|\*|\?)", glob))
    return re.compile(rf"{body}(?:/.*)?\Z")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("repo")
    parser.add_argument("--base", required=True, help="revision the worker started from")
    parser.add_argument("--allow", action="append", required=True, metavar="PATTERN")
    args = parser.parse_args()
    try:
        root = git(args.repo, "rev-parse", "--show-toplevel").strip()
        base = git(root, "merge-base", "--end-of-options", args.base, "HEAD").strip()
        head = git(root, "rev-parse", "HEAD").strip()
        committed = paths(git(root, "diff", "--name-only", "--no-renames", "-z", base, head))
        pending = (paths(git(root, "diff", "--name-only", "--no-renames", "-z", "HEAD"))
                   | paths(git(root, "diff", "--name-only", "--no-renames", "-z", "--cached"))
                   | paths(git(root, "ls-files", "--others", "--exclude-standard", "-z")))
    except (OSError, RuntimeError, subprocess.TimeoutExpired) as e:
        print(json.dumps({"error": str(e)}))
        return 2
    allowed = [pattern(g) for g in args.allow]
    changed = sorted(committed | pending)
    outside = [p for p in changed if not any(a.match(p) for a in allowed)]
    print(json.dumps({"base": base[:12], "head": head[:12], "changed": changed, "uncommitted": sorted(pending),
                      "outside": outside}, indent=2, ensure_ascii=False))
    return 1 if outside else 0


if __name__ == "__main__":
    sys.exit(main())
