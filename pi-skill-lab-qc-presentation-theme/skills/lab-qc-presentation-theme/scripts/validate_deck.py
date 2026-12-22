#!/usr/bin/env python3
"""Check a generated lab QC deck. Read-only, offline, prints JSON.

Exit codes: 0 no errors, 1 errors, 2 usage error or unreadable input.
"""
import argparse
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}
FILLED = {"title", "h1", "h2", "h3", "p", "li", "span", "strong", "aside"}
NUMBER = re.compile(r"\d+(?:[.,]\d+)*")


class Deck(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack, self.slides, self.errors, self.refs = [], [], [], []
        self.words, self.lang, self.styles = [], None, []

    def error(self, rule, detail):
        self.errors.append({"line": self.getpos()[0], "rule": rule, "detail": detail})

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = (attrs.get("class") or "").split()
        if tag == "html":
            self.lang = attrs.get("lang")
        for name in ("src", "href"):
            if attrs.get(name) and tag != "a":
                self.refs.append((self.getpos()[0], tag, attrs[name]))
        if "slide" in classes:
            self.slides.append({"line": self.getpos()[0], "heading": False})
            if not (attrs.get("data-title") or "").strip():
                self.error("no-data-title", f"slide {len(self.slides)}")
        if self.slides and tag in ("h1", "h2") and any(entry["slide"] for entry in self.stack):
            self.slides[-1]["heading"] = True
        if tag not in VOID:
            self.stack.append({"tag": tag, "slide": "slide" in classes, "text": False, "hidden": attrs.get("aria-hidden") == "true",
                               "dynamic": bool(attrs.get("id")), "line": self.getpos()[0]})

    def handle_endtag(self, tag):
        if not any(entry["tag"] == tag for entry in self.stack):
            return
        while self.stack:
            entry = self.stack.pop()
            if entry["tag"] in FILLED and not entry["text"] and not entry["hidden"] and not entry["dynamic"]:
                self.errors.append({"line": entry["line"], "rule": "empty-element", "detail": f"<{entry['tag']}> has no text"})
            if entry["tag"] == tag:
                return

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.handle_endtag(tag)

    def handle_data(self, data):
        if self.stack and self.stack[-1]["tag"] == "style":
            self.styles.append(data)
        elif data.strip() and not (self.stack and self.stack[-1]["tag"] == "script"):
            for entry in self.stack:
                entry["text"] = True
            if any(entry["slide"] for entry in self.stack):
                self.words.append(data)


def numbers(text):
    """Return figures without separators, so 1.200 equals 1200 and 0,5 equals 0.5."""
    return {re.sub(r"[.,]", "", match): match for match in NUMBER.findall(text)}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("deck", type=Path, help="HTML file of the deck")
    parser.add_argument("--source", type=Path, action="append", default=[], help="source text to compare figures with, repeatable")
    parser.add_argument("--lang", default="de", help="expected language of the deck (default: de)")
    args = parser.parse_args()
    try:
        html = args.deck.read_text(encoding="utf-8")
        source = "\n".join(path.read_text(encoding="utf-8") for path in args.source)
    except (OSError, UnicodeDecodeError) as error:
        print(f"cannot read input: {error}", file=sys.stderr)
        return 2
    deck = Deck()
    deck.feed(html)
    deck.close()
    css = "\n".join(deck.styles)
    for line, tag, target in deck.refs:
        if target.startswith(("#", "data:")):
            continue
        if re.match(r"[a-z][a-z0-9+.-]*:|//", target, re.I):
            deck.errors.append({"line": line, "rule": "external-file", "detail": target})
            continue
        path = args.deck.parent / unquote(re.split(r"[?#]", target)[0])
        if not path.is_file():
            deck.errors.append({"line": line, "rule": "missing-file", "detail": target})
        elif path.suffix.lower() == ".css":
            css += path.read_text(encoding="utf-8", errors="replace")
    if not deck.slides:
        deck.errors.append({"line": 1, "rule": "no-slides", "detail": 'no element with class "slide"'})
    for index, slide in enumerate(deck.slides, 1):
        if not slide["heading"]:
            deck.errors.append({"line": slide["line"], "rule": "no-heading", "detail": f"slide {index} has no h1 or h2"})
    if "@media print" not in css:
        deck.errors.append({"line": 1, "rule": "no-print-style", "detail": "no @media print in the local styles"})
    if (deck.lang or "").split("-")[0].lower() != args.lang.lower():
        deck.errors.append({"line": 1, "rule": "language", "detail": f"html lang is {deck.lang!r}, expected {args.lang!r}"})
    report = {"slides": len(deck.slides), "errors": sorted(deck.errors, key=lambda item: item["line"])}
    if args.source:
        known = numbers(source)
        report["numbers_not_in_source"] = [text for key, text in numbers(" ".join(deck.words)).items() if key not in known]
    print(json.dumps(report, indent=2, ensure_ascii=False))
    return 1 if report["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
