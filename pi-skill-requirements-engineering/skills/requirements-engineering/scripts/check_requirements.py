#!/usr/bin/env python3
"""Check a Markdown or text requirement register. Read-only, prints JSON.

Understands "ID: REQ-1" blocks and "## REQ-1" headings, and problems written as
"P-1: ..." or "## P-1". Field names may be English or German.

Exit codes: 0 no findings, 1 findings, 2 usage error or no requirement found.
"""
import argparse
import json
import re
import sys
from pathlib import Path

DEFINITION = re.compile(r"^(?:#{1,6}\s+|(?:ID|Id)\s*:\s*|)(REQ|P)-(\d+)\b(.*)$")
FIELD = re.compile(r"^([A-Za-zÄÖÜäöüß][A-Za-zÄÖÜäöüß /-]{1,45}?)\s*:\s*(.*)$")
NAMES = {
    "problem": ("problem", "problem/goal", "problem/ziel", "business problem or goal"),
    "text": ("requirement", "wording", "anforderung", "formulierung"),
    "criteria": ("acceptance criteria", "akzeptanzkriterien"),
    "source": ("source", "source or author", "quelle"),
    "status": ("status",),
    "agreed": ("agreed by", "agreement", "vereinbart von", "abgestimmt mit"),
}
FIELDS = {name: key for key, names in NAMES.items() for name in names}
VAGUE = re.compile(
    r"\b(fast|quick(?:ly)?|simple|easy|easily|user-friendly|intuitive|flexible|appropriate|sufficient|robust|etc|"
    r"if applicable|as soon as possible|"
    r"schnell\w*|einfach\w*|benutzerfreundlich\w*|intuitiv\w*|flexibel|angemessen\w*|ausreichend\w*|usw|ggf|möglichst)\b",
    re.I,
)
NOBODY = re.compile(r"^(|open|offen|none|unknown|unbekannt|not confirmed.*|tbd|-|<.*>)\.?$", re.I)


def parse(text):
    items, current, field = [], None, None
    for number, raw in enumerate(text.splitlines(), 1):
        line = re.sub(r"^\s*(?:[-*]\s+)?", "", raw).replace("**", "").replace("`", "").strip()
        match = DEFINITION.match(line)
        starts = match and (re.match(r"#|id\s*:", line, re.I) or re.match(r"\s*[:,]", match.group(3)))
        if starts and not (field == "problem" and line.startswith("P-") and raw.startswith((" ", "\t"))):
            current = {"id": f"{match.group(1)}-{int(match.group(2))}", "line": number, "fields": {}}
            items.append(current)
            field = None
            continue
        if current is None:
            continue
        match = FIELD.match(line)
        if match:
            field = FIELDS.get(match.group(1).strip().lower())
            if field:
                current["fields"].setdefault(field, [number, match.group(2).strip()])
        elif field and line and not line.startswith("#"):
            current["fields"][field][1] += " " + line
    return items


def check(items):
    findings, seen, used = [], {}, set()

    def add(item, rule, detail, line=None):
        findings.append({"line": line or item["line"], "id": item["id"], "rule": rule, "detail": detail})

    problems = {item["id"] for item in items if item["id"].startswith("P-")}
    for item in items:
        if item["id"] in seen:
            add(item, "duplicate-id", f"first defined in line {seen[item['id']]}")
        seen.setdefault(item["id"], item["line"])
        if not item["id"].startswith("REQ-"):
            continue
        fields = item["fields"]
        line, problem = fields.get("problem", [None, ""])
        links = {f"P-{int(n)}" for n in re.findall(r"\bP-(\d+)\b", problem)}
        used |= links
        if not links:
            add(item, "no-problem", "no link to a P- entry", line)
        for link in sorted(links - problems):
            add(item, "unknown-problem", link, line)
        for name in ("text", "criteria", "source"):
            if NOBODY.match(fields.get(name, [None, ""])[1]):
                add(item, f"missing-{name}", "field is empty or absent")
        for name in ("text", "criteria"):
            line, value = fields.get(name, [None, ""])
            for match in VAGUE.finditer(value):
                add(item, "not-testable", match.group(), line)
        status = fields.get("status", [None, ""])[1].lower()
        if re.match(r"(agreed|vereinbart|abgestimmt)\b", status) and NOBODY.match(fields.get("agreed", [None, ""])[1]):
            add(item, "agreed-by-nobody", "status is agreed but nobody is named")
    for item in items:
        if item["id"] in problems - used:
            add(item, "unused-problem", "no requirement refers to this problem")
    return findings


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("register", type=Path, help="requirement register (Markdown or text)")
    args = parser.parse_args()
    try:
        items = parse(args.register.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError) as error:
        print(f"cannot read input: {error}", file=sys.stderr)
        return 2
    count = sum(item["id"].startswith("REQ-") for item in items)
    if not count:
        print("no requirement found: expected 'ID: REQ-1' or '## REQ-1'", file=sys.stderr)
        return 2
    findings = check(items)
    print(json.dumps({"requirements": count, "problems": len(items) - count, "findings": findings}, indent=2, ensure_ascii=False))
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
