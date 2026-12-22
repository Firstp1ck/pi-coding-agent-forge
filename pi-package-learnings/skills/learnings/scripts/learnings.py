#!/usr/bin/env python3
"""Search the LEARNINGS archive, or add a verified note to it. Prints JSON.

  python3 learnings.py search dhcp lease no default route      read-only
  python3 learnings.py add < note.md                           write one note, then rebuild the index
  python3 learnings.py refresh                                 rebuild the index only

A note starts with "# title" and has the fields Issue, Tried, Solution and Verification.
Exit codes: 0 done, 1 nothing found or note refused, 2 wrong usage or no archive.
"""
import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
from datetime import datetime
from pathlib import Path

FIELDS = ("Issue", "Tried", "Solution", "Verification")
GENERATED = {"README.md", "INDEX.md", "LEARNINGS-SUMMARY.md"}
STOP = {"the", "and", "for", "with", "after", "from", "not", "was", "when", "into", "that", "this", "does", "has"}
TIMEOUT = 60


def archive_root():
    """Explicit LEARNINGS_DIR, then the environment file, then the stable link, like the other helpers."""
    if os.environ.get("LEARNINGS_DIR"):
        return Path(os.environ["LEARNINGS_DIR"]).expanduser()
    agent = Path.home() / ".pi/agent"
    try:
        text = Path(os.environ.get("LEARNINGS_ENV") or agent / "learnings.env").read_text()
        found = re.search(r"^\s*(?:export\s+)?LEARNINGS_DIR=[\"']?([^\"'\n]+)", text, re.M)
    except OSError:
        found = None
    return Path(os.path.expandvars(found[1].strip())).expanduser() if found else agent / "LEARNINGS"


def words(text):
    return {w for w in re.findall(r"[a-z0-9][a-z0-9_.-]*[a-z0-9]", text.lower().replace("-", " ")) if w not in STOP and len(w) > 2}


def notes(root):
    inside = root.resolve()
    for path in sorted(root.glob("*.md")):
        if path.name not in GENERATED and path.is_file() and path.resolve().is_relative_to(inside):
            yield path, path.read_text(errors="replace")


def field(text, name):
    found = re.search(rf"^\s*[-*]?\s*\**{name}:?\**:?\s*(.*?)(?=^\s*[-*]\s*\**(?:{'|'.join(FIELDS)})\b|\Z)", text, re.M | re.S | re.I)
    return found[1].strip() if found else ""


def search(root, query, limit):
    """Rank by matching word starts. Rare words count more, and words in the title count more."""
    wanted = {w: re.compile(rf"(?<![a-z0-9]){re.escape(w)}") for w in words(query)}
    everything = list(notes(root))
    found = {w: [bool(p.search(f"{path.stem} {text}".lower())) for path, text in everything] for w, p in wanted.items()}
    weight = {w: math.log(1 + len(everything) / max(1, sum(rows))) for w, rows in found.items()}
    hits = []
    for i, (path, text) in enumerate(everything):
        matched = sorted(w for w in wanted if found[w][i])
        if matched:
            score = sum(weight[w] * (1.5 if wanted[w].search(path.stem.lower()) else 1) for w in matched)
            hits.append((score, path, text, matched))
    hits.sort(key=lambda h: (-h[0], -h[1].stat().st_mtime))
    return [{"path": str(path), "changed": datetime.fromtimestamp(path.stat().st_mtime).date().isoformat(), "matched": matched,
             "issue": (field(text, "Issue") or text.strip())[:240], "solution": field(text, "Solution")[:240]}
            for _, path, text, matched in hits[:limit]], len(hits)


def refresh(root):
    package = Path(__file__).resolve().parents[3] / "scripts/learnings-summary"
    candidates = [package, Path.home() / ".pi/agent/bin/learnings-summary", shutil.which("pi-learnings-summary")]
    command = next((str(c) for c in candidates if c and Path(c).is_file()), None)
    if not command:
        return "not run: the learnings-summary helper was not found"
    try:
        r = subprocess.run(["bash", command], env={**os.environ, "LEARNINGS_DIR": str(root)}, capture_output=True, text=True,
                           timeout=TIMEOUT, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return f"failed: took longer than {TIMEOUT} s"
    return "done" if r.returncode == 0 else f"failed: {r.stderr.strip()[-300:]}"


def add(root, text, distinct):
    """Return (result, exit code). Refuses an incomplete note and one that looks like an existing note."""
    heading = re.match(r"\s*#\s+(\S.*)", text)
    missing = [name for name in FIELDS if not field(text, name)]
    if not heading or missing:
        return {"refused": "incomplete", "missing": ([] if heading else ["# title"]) + missing}, 1
    slug = re.sub(r"[^a-z0-9]+", "-", heading[1].lower()).strip("-")[:90].strip("-")
    title = words(slug)
    if not slug or not title:
        return {"refused": "incomplete", "missing": ["a title with descriptive words"]}, 1
    path = root / f"{slug}.md"
    similar = [str(p) for p, _ in notes(root) if len(title & words(p.stem)) >= max(2, 0.6 * len(title))]
    if path.exists() or (similar and not distinct):
        return {"refused": "a similar note exists", "similar": similar or [str(path)],
                "next": "edit that note and run refresh, or repeat with --distinct if the problem is a different one"}, 1
    with path.open("x") as f:
        f.write(text.strip() + "\n")
    return {"added": str(path), "index": refresh(root)}, 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest="command", required=True)
    p = commands.add_parser("search")
    p.add_argument("query", nargs="+")
    p.add_argument("--limit", type=int, default=8)
    p = commands.add_parser("add")
    p.add_argument("--distinct", action="store_true", help="add although a similar title exists")
    commands.add_parser("refresh")
    args = parser.parse_args()

    root = archive_root()
    if not root.is_dir():
        print(json.dumps({"error": f"no archive at {root}"}))
        return 2
    if args.command == "search":
        found, total = search(root, " ".join(args.query), args.limit)
        result, code = {"archive": str(root), "matches": total, "shown": found}, 0 if found else 1
    elif args.command == "add":
        result, code = add(root, sys.stdin.read(), args.distinct)
    else:
        status = refresh(root)
        result, code = {"archive": str(root), "index": status, "notes": sum(1 for _ in notes(root))}, 0 if status == "done" else 1
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(main())
