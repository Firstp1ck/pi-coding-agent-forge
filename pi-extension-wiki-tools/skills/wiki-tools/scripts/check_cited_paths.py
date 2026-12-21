#!/usr/bin/env python3
"""Check that documentation paths cited in Markdown files still exist.

Checks absolute and ~/ document files, and directories under ~/ or /usr/share/.
Other system directories are ignored, because they may describe another host.
With --base, also checks relative paths in
backticks, first against the Markdown file's own directory, then against BASE.
Read-only. Prints JSON. Exit: 0 all found, 1 missing paths, 2 usage error.
"""
import argparse
import json
import re
import sys
from pathlib import Path

DOC = r"(?:md|mdx|adoc|asciidoc|asc|html?|rst|txt)"
ABSOLUTE = re.compile(rf"(?<![\w.:/$}}])((?:~|/(?!/))[^\s`'\"<>|()\[\]]*?(?:\.{DOC}\b|/(?=[\s`'\"|),]|$)))", re.M)
RELATIVE = re.compile(rf"`([A-Za-z0-9_][^\s`<>|:*]*(?:\.{DOC}|/))`")
PLACEHOLDER = re.compile(r"[*{}$<>]|\.\.\.|Path/To", re.I)


def check(document, base):
    text = document.read_text(encoding="utf-8")
    found = {}
    for path in ABSOLUTE.findall(text):
        system_directory = path.endswith("/") and not path.startswith(("~/", "/usr/share/"))
        if not PLACEHOLDER.search(path) and not system_directory:
            found[path] = Path(path).expanduser().exists()
    if base:
        for path in RELATIVE.findall(text):
            if not PLACEHOLDER.search(path):
                found[path] = (document.parent / path).exists() or (base / path).exists()
    return found


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("files", nargs="+", type=Path, help="Markdown files, usually SKILL.md")
    parser.add_argument("--base", type=Path, help="documentation root for relative paths")
    args = parser.parse_args()
    base = args.base.expanduser() if args.base else None
    if base and not base.is_dir():
        parser.error(f"base directory not found: {base}")
    checked, missing = 0, []
    for document in args.files:
        if not document.is_file():
            parser.error(f"file not found: {document}")
        result = check(document, base)
        checked += len(result)
        missing += [{"file": str(document), "path": path} for path, ok in result.items() if not ok]
    print(json.dumps({"checked": checked, "missing": missing}, indent=2))
    # Nothing to check is not a pass: the citation format may have changed.
    return 1 if missing or not checked else 0


if __name__ == "__main__":
    sys.exit(main())
