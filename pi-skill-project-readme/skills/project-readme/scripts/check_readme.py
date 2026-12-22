#!/usr/bin/env python3
"""Check a README for mechanical defects. Read-only, offline, prints JSON.

Exit codes: 0 no findings, 1 findings, 2 usage error or unreadable input.
"""
import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import unquote

FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$")
LINK = re.compile(r"!?\[(?:[^\[\]]|\[[^\]]*\])*\]\(\s*(?:<([^>]*)>|([^\s)]+))(?:\s+[\"'(][^)]*)?\s*\)")
REFERENCE = re.compile(r"^ {0,3}\[[^\]]+\]:\s*(?:<([^>]*)>|(\S+))")
HTML_LINK = re.compile(r"<(?:a|img|source)\b[^>]*?\b(?:href|src)\s*=\s*[\"']([^\"']+)[\"']", re.I)
HTML_ANCHOR = re.compile(r"<[a-z][^>]*?\b(?:id|name)\s*=\s*[\"']([^\"']+)[\"']", re.I)
PLACEHOLDER = re.compile(r"\{\{[^}]*\}\}|\b(?:TODO|TBD|FIXME)\b|(?i:lorem ipsum)")
PRIVATE_PATH = re.compile(r"(?:/(?:home|Users)/|[A-Z]:\\Users\\)([A-Za-z0-9._-]+)")
EXAMPLE_USERS = {"user", "username", "you", "me", "name", "yourname", "your-name", "example", "runner", "shared", "public"}


def split_code(lines):
    """Yield (number, text, in_code) and return the line of an unclosed fence last."""
    fence = None
    result = []
    for number, line in enumerate(lines, 1):
        match = FENCE.match(line)
        if fence is None and match and not ("`" in match.group(2) and match.group(1)[0] == "`"):
            fence = (match.group(1)[0], len(match.group(1)), number)
            result.append((number, line, True))
        elif fence is not None:
            result.append((number, line, True))
            if match and match.group(1)[0] == fence[0] and len(match.group(1)) >= fence[1] and not match.group(2).strip():
                fence = None
        else:
            result.append((number, line, False))
    return result, fence[2] if fence else None


def slug(text):
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text).replace("`", "").strip().lower()
    return re.sub(r"[^\w\- ]", "", text).replace(" ", "-")


def anchors(text):
    found, counts = set(), {}
    for _, line, code in split_code(text.splitlines())[0]:
        if code:
            continue
        found.update(HTML_ANCHOR.findall(line))
        match = HEADING.match(line)
        if match and match.group(2):
            base = slug(match.group(2))
            count = counts.get(base, 0)
            counts[base] = count + 1
            found.add(f"{base}-{count}" if count else base)
    return found


def check(path, root):
    text = path.read_text(encoding="utf-8")
    without_comments = re.sub(r"<!--.*?-->", lambda m: "\n" * m.group().count("\n"), text, flags=re.S)
    lines, unclosed = split_code(without_comments.splitlines())
    findings = []

    def add(line, rule, detail):
        findings.append({"line": line, "rule": rule, "detail": detail})

    if unclosed:
        add(unclosed, "unclosed-fence", "code fence is never closed")
    titles, previous = [], 0
    own_anchors = anchors(without_comments)
    for number, raw, code in lines:
        for match in PRIVATE_PATH.finditer(raw):
            if match.group(1).lower() not in EXAMPLE_USERS:
                add(number, "private-path", match.group())
        if code:
            for match in re.finditer(r"\{\{[A-Z][A-Z0-9_]*\}\}", raw):
                add(number, "placeholder", match.group())
            continue
        line = re.sub(r"(`+)(?!`).*?(?<!`)\1(?!`)", "``", raw)
        for match in PLACEHOLDER.finditer(line):
            add(number, "placeholder", match.group())
        heading = HEADING.match(raw)
        if heading:
            level = len(heading.group(1))
            if not heading.group(2):
                add(number, "empty-heading", raw.strip())
            if level == 1:
                titles.append(number)
            if previous and level > previous + 1:
                add(number, "heading-jump", f"level {previous} to level {level}")
            previous = level
        targets = [a or b for a, b in LINK.findall(line)] + HTML_LINK.findall(line)
        reference = REFERENCE.match(line)
        if reference:
            targets.append(reference.group(1) or reference.group(2))
        for target in targets:
            if re.match(r"[a-z][a-z0-9+.-]*:|//", target, re.I):
                continue
            name, _, fragment = target.partition("#")
            name = unquote(name.split("?")[0])
            destination = path
            if name:
                destination = root / name.lstrip("/") if name.startswith("/") else path.parent / name
                if not destination.exists():
                    add(number, "broken-link", target)
                    continue
            if fragment and destination.suffix.lower() in {".md", ".markdown"}:
                known = own_anchors if destination == path else anchors(destination.read_text(encoding="utf-8", errors="replace"))
                if unquote(fragment).lower() not in {item.lower() for item in known}:
                    add(number, "broken-anchor", target)
    if len(titles) > 1:
        add(titles[1], "several-titles", f"{len(titles)} level 1 headings")
    return {"file": str(path), "words": len(text.split()), "findings": findings}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("readme", type=Path, help="Markdown file to check")
    parser.add_argument("--root", type=Path, help="directory for links that start with / (default: nearest parent with .git)")
    args = parser.parse_args()
    path = args.readme.resolve()
    if not path.is_file():
        print(f"not a file: {args.readme}", file=sys.stderr)
        return 2
    root = args.root or next((p for p in path.parents if (p / ".git").exists()), path.parent)
    try:
        report = check(path, root)
    except (OSError, UnicodeDecodeError) as error:
        print(f"cannot read input: {error}", file=sys.stderr)
        return 2
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 1 if report["findings"] else 0


if __name__ == "__main__":
    sys.exit(main())
