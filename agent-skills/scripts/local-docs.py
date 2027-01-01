#!/usr/bin/env python3
"""Look up one literal term in a local documentation copy and print bounded JSON.

Read-only and offline. The five documentation skills each carry this file, so it
uses only the Python standard library and, except for Quickshell, ripgrep.

Exit status: 0 for a completed lookup (including "no-match"), 1 when the lookup
failed, 2 for invalid arguments. Every outcome prints one JSON object.
"""
from __future__ import annotations

import argparse
import errno
import glob
import hashlib
import html
from html.parser import HTMLParser
import json
import os
import re
import shutil
import signal
import stat
import subprocess
import sys
import threading
import time
from datetime import datetime
from urllib.parse import urlsplit

MAX_OUTPUT = 16 * 1024
MAX_PAGE = 2 * 1024 * 1024
MAX_SEARCH_OUTPUT = 4 * 1024 * 1024
MAX_CANDIDATES = 40
CHECK_EVERY = 256
MAX_MATCHES = 3
MAX_QUERY = 200
MAX_TIMEOUT = 30.0
# Same limits as the setup command that writes Quickshell snapshots.
MAX_POINTER = 4096
MAX_MANIFEST = 1024 * 1024
MAX_INVENTORY = 100 * 1024 * 1024
MAX_SNAPSHOT_PAGES = 1400

KINDS = ("quickshell-api", "quickshell-guide", "qt")
TOPICS = {
    "arch": {
        "source": "ArchWiki (arch-wiki-docs package)",
        "root": "/usr/share/doc/arch-wiki/html/en",
        "format": "html",
        "globs": ("*.html", "*.htm"),
        "notes": ["English pages as old as the package. Text that markup splits across source lines can be missed."],
    },
    "hyprland": {
        "source": "Hyprland Wiki",
        "root": "~/.hyprwiki/content",
        "format": "markdown",
        "globs": ("*.md", "*.mdx"),
        "notes": ["The checkout follows the development branch. Compare it with the target Hyprland release."],
    },
    "nixos": {
        "source": "Nix, Nixpkgs, NixOS and nix.dev manuals",
        "root": "~/.nixoswiki",
        "env": "NIXOSWIKI_DOCS_PATH",
        "format": "markdown",
        "globs": ("*.md", "*.mdx", "*.rst"),
        "notes": ["Generated NixOS options and nix3 command pages are not in these manuals. No match does not prove that an option is missing."],
    },
    "raspberrypi": {
        "source": "Raspberry Pi Documentation",
        "root": "~/.raspberrypiwiki/documentation/asciidoc",
        "format": "asciidoc",
        "globs": ("*.adoc", "*.asciidoc", "*.asc"),
        "notes": ["Top-level pages mostly include other files. Read the included file for the passage."],
    },
    "quickshell": {
        "source": "Quickshell and Qt documentation snapshot",
        "root": "~/.quickshell-docs",
        "env": "QUICKSHELL_DOCS_PATH",
        "notes": ["Quickshell and Qt have separate versions. Compare each with the target."],
    },
}


class LookupFailure(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


class Deadline:
    def __init__(self, seconds: float):
        self.end = time.monotonic() + seconds

    def remaining(self) -> float:
        left = self.end - time.monotonic()
        if left <= 0:
            raise LookupFailure("timeout", "The lookup deadline passed. Use a more distinctive term or a longer --timeout.")
        return left


def clip(value: object, limit: int = 160) -> str:
    text = re.sub(r"\s+", " ", str(value)).strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


# Output. The watchdog and the main thread can both finish the run, so only the
# first result is printed.

_emit_lock = threading.Lock()
_emitted = False
_children: set[subprocess.Popen] = set()


def encode(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=True).encode("ascii") + b"\n"


def emit(payload: dict) -> bool:
    global _emitted
    with _emit_lock:
        if _emitted:
            return False
        _emitted = True
        try:
            sys.stdout.buffer.write(encode(payload))
            sys.stdout.buffer.flush()
        except OSError:
            pass
        return True


def failure(code: str, message: str, topic: str | None = None) -> dict:
    return {"ok": False, "status": "error", "topic": topic,
            "error": {"code": code, "message": clip(message, 500)}}


def shorten(result: dict) -> dict:
    """Keep the parts a reader needs to find the passage. The path is never cut."""
    matches = [{**match, "heading": clip(match["heading"], 60), "anchor": None, "text": clip(match["text"], 60)}
               for match in result["matches"][:1]]
    return {**result, "title": clip(result["title"], 60), "matches": matches}


def fit(payload: dict) -> dict:
    """Drop the lowest-ranked results, then shorten the best one, until the JSON fits."""
    shortened = False
    while len(encode(payload)) > MAX_OUTPUT:
        results = payload["results"]
        payload["truncated"] = True
        if len(results) > 1:
            results.pop()
            payload["omittedFiles"] += 1
        elif results and not shortened:
            results[0] = shorten(results[0])
            shortened = True
        else:
            raise LookupFailure("output-limit", "The best result does not fit the output limit. Use a copy with a shorter path.")
    return payload


def stop(process: subprocess.Popen) -> None:
    try:
        if os.name == "posix":
            os.killpg(process.pid, signal.SIGKILL)
        else:
            process.kill()
    except OSError:
        pass


def start_watchdog(seconds: float, topic: str) -> None:
    # Checks between files cannot interrupt a read that hangs, for example on a
    # lost network mount. This ends the process shortly after the deadline.
    def expire() -> None:
        for process in list(_children):
            stop(process)
        if emit(failure("timeout", "The lookup deadline passed while reading the documentation.", topic)):
            os._exit(1)

    timer = threading.Timer(seconds + 1, expire)
    timer.daemon = True
    timer.start()


def run(args: list[str], cap: int, deadline: Deadline, env: dict[str, str] | None = None) -> tuple[int, bytes, bool]:
    """Run a fixed command. Return its status, at most cap bytes, and whether output was cut."""
    left = deadline.remaining()
    process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                               env=env, bufsize=0, start_new_session=os.name == "posix")
    _children.add(process)
    output = bytearray()

    def read() -> None:
        while len(output) <= cap:
            chunk = os.read(process.stdout.fileno(), 65536)
            if not chunk:
                return
            output.extend(chunk)

    reader = threading.Thread(target=read, daemon=True)
    try:
        reader.start()
        reader.join(left)
        if reader.is_alive():
            deadline.remaining()
            raise LookupFailure("timeout", "The documentation search did not finish before the deadline.")
        cut = len(output) > cap
        if cut:
            stop(process)
        try:
            code = process.wait(max(0.01, deadline.remaining()))
        except subprocess.TimeoutExpired:
            raise LookupFailure("timeout", "The documentation search did not finish before the deadline.") from None
        return code, bytes(output[:cap]), cut
    finally:
        if process.poll() is None:
            stop(process)
            process.wait()
        reader.join(1)
        if not reader.is_alive():
            process.stdout.close()
        _children.discard(process)


# Files

def is_link(path: str) -> bool:
    junction = getattr(os.path, "isjunction", lambda _: False)
    return os.path.islink(path) or junction(path)


# With these calls every folder below the root is opened from its parent, so a link
# that replaces a folder during the lookup is refused. Windows does not have them.
ANCHORED = os.open in os.supports_dir_fd and hasattr(os, "O_NOFOLLOW") and hasattr(os, "O_DIRECTORY")
UNANCHORED_NOTE = ("This platform cannot hold folders open while reading. Links are refused before each read, "
                   "so use only a copy that nothing else is changing.")


def open_flags(*names: str) -> int:
    flags = os.O_RDONLY
    for name in (*names, "O_NOFOLLOW", "O_CLOEXEC"):
        flags |= getattr(os, name, 0)
    return flags


def directory_flags() -> int:
    # O_PATH needs only search permission on a folder, like opening a known path does.
    # Systems without it also need read permission here. Links stay refused either way.
    return open_flags("O_DIRECTORY", "O_PATH")


class Folder:
    """A documentation root, given as a resolved path, that is read without following links."""

    def __init__(self, root: str):
        self.root = root
        self.descriptor = None

    def __enter__(self) -> Folder:
        if ANCHORED:
            self.descriptor = os.open(self.root, directory_flags())
        return self

    def __exit__(self, *_) -> None:
        if self.descriptor is not None:
            os.close(self.descriptor)

    def open(self, path: str, parts: list[str]) -> int:
        if self.descriptor is None:
            if os.path.normcase(os.path.realpath(path)) != os.path.normcase(path):
                raise LookupFailure("unsafe-path", f"Refused a link: {path}")
            return os.open(path, open_flags("O_NONBLOCK", "O_BINARY"))
        current = self.descriptor
        try:
            for part in parts[:-1]:
                following = os.open(part, directory_flags(), dir_fd=current)
                if current != self.descriptor:
                    os.close(current)
                current = following
            return os.open(parts[-1], open_flags("O_NONBLOCK"), dir_fd=current)
        except OSError as error:
            # O_NOFOLLOW reports a link as one of these, depending on the system.
            if error.errno in (errno.ELOOP, errno.EMLINK, errno.ENOTDIR):
                raise LookupFailure("unsafe-path", f"Refused a link: {path}") from None
            error.filename = path
            raise
        finally:
            if current != self.descriptor:
                os.close(current)

    def read(self, path: str, limit: int) -> bytes:
        """Read at most limit bytes of a regular file below the root."""
        prefix = os.path.join(self.root, "")
        parts = path[len(prefix):].split(os.sep)
        if not path.startswith(prefix) or any(part in {"", ".", ".."} for part in parts):
            raise LookupFailure("unsafe-path", f"Refused a path outside the documentation: {path}")
        descriptor = self.open(path, parts)
        info = os.fstat(descriptor)
        if not stat.S_ISREG(info.st_mode):
            os.close(descriptor)
            raise LookupFailure("unsafe-path", f"Not a regular file: {path}")
        with os.fdopen(descriptor, "rb") as file:
            data = file.read(limit + 1) if info.st_size <= limit else b""
            if info.st_size > limit or len(data) > limit:
                raise LookupFailure("too-large", f"File exceeds {limit} bytes: {path}")
            return data


def documentation_root(topic: str, selected: str | None) -> str:
    spec = TOPICS[topic]
    value = selected or os.environ.get(spec.get("env", ""), "") or spec["root"]
    if value == "~" or value.startswith(("~/", "~" + os.sep)):
        value = os.path.expanduser("~") + value[1:]
    return os.path.abspath(value)


# Page parsing. A block is (line, text, heading, anchor, is_heading).

class Page:
    def __init__(self, title: str, blocks: list[tuple], **extra: object):
        self.title = title
        self.blocks = blocks
        self.extra = extra


class WikiHtml(HTMLParser):
    SKIP = {"script", "style", "nav", "noscript", "svg", "footer", "button", "aside", "template"}
    BLOCK = {"p", "div", "li", "ul", "ol", "dl", "dt", "dd", "table", "tr", "pre", "br", "hr", "section",
             "article", "blockquote", "main", "figure", "caption", "body"}
    HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}

    def __init__(self, main_only: bool, deadline: Deadline):
        super().__init__(convert_charrefs=True)
        self.deadline = deadline
        self.main_only = main_only
        self.title = ""
        self.license = None
        self.blocks: list[tuple] = []
        self.heading = self.anchor = ""
        self.buffer: list[str] = []
        self.line = 0
        self.in_title = self.in_main = self.in_heading = False
        self.skipped = self.pre = 0

    def flush(self) -> None:
        text = clip("".join(self.buffer), MAX_PAGE)
        self.buffer = []
        if not text:
            return
        if self.in_heading:
            self.heading = text
        self.blocks.append((self.line, text, self.heading, self.anchor, self.in_heading))

    def handle_starttag(self, tag, attrs):
        self.deadline.remaining()
        if self.skipped or tag in self.SKIP:
            self.skipped += tag in self.SKIP
            return
        values = dict(attrs)
        if tag == "link" and values.get("rel") == "license" and values.get("href"):
            self.license = clip(values["href"])
        elif tag == "title":
            self.in_title = not self.title
        elif tag in self.HEADINGS:
            self.flush()
            self.in_heading, self.anchor = True, clip(values.get("id") or "")
        elif tag in self.BLOCK:
            self.flush()
            self.in_main |= tag == "main"
            self.pre += tag == "pre"
        elif tag in {"td", "th"}:
            self.buffer.append(" ")

    def handle_endtag(self, tag):
        if self.skipped:
            self.skipped -= tag in self.SKIP
        elif tag == "title":
            self.in_title = False
        elif tag in self.HEADINGS:
            self.flush()
            self.in_heading = False
        elif tag in self.BLOCK:
            self.flush()
            if tag == "main":
                self.in_main = False
            if tag == "pre" and self.pre:
                self.pre -= 1

    def handle_data(self, data):
        if self.in_title:
            self.title += data
            return
        if self.skipped or (self.main_only and not self.in_main):
            return
        line = self.getpos()[0]
        for index, part in enumerate(data.split("\n") if self.pre else [data]):
            if index % CHECK_EVERY == 0:
                self.deadline.remaining()
            if index:
                self.flush()
            if not "".join(self.buffer).strip():
                leading = part[: len(part) - len(part.lstrip())]
                self.line = line + index + leading.count("\n")
            self.buffer.append(part)


def parse_html(text: str, deadline: Deadline) -> Page:
    parser = WikiHtml(re.search(r"<main[\s>]", text, re.I) is not None, deadline)
    parser.feed(text)
    parser.close()
    parser.flush()
    edited = re.search(r"This page was last edited on ([^<,]{4,40})", text)
    return Page(re.sub(r"\s*-\s*ArchWiki\s*$", "", clip(parser.title)), parser.blocks,
                lastEdited=clip(edited[1]) if edited else None, license=parser.license)


def plain_heading(text: str) -> str:
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    return clip(re.sub(r"[*`]", "", text))


def parse_text(text: str, style: str, deadline: Deadline) -> Page:
    lines = [line.rstrip("\r") for line in text.split("\n")]
    blocks: list[tuple] = []
    title = heading = anchor = pending = fence = ""
    start = 0
    if style == "markdown" and lines[0] == "---" and "---" in lines[1:]:
        start = lines.index("---", 1) + 1
        for line in lines[1:start]:
            found = re.match(r"title:\s*[\"']?(.+?)[\"']?\s*$", line)
            title = title or (plain_heading(found[1]) if found else "")
    for number, line in enumerate(lines[start:], start + 1):
        if number % CHECK_EVERY == 0:
            deadline.remaining()
        found = None
        if style == "asciidoc":
            delimiter = re.fullmatch(r"(-{4,}|\.{4,}|/{4,}|```(?=\w|\s*$))\w*\s*", line)
        else:
            delimiter = re.match(r"\s{0,3}(`{3,}|~{3,})(.*)$", line)
        if delimiter:
            mark = delimiter[1]
            if not fence:
                fence = mark
            elif mark[0] == fence[0] and len(mark) >= len(fence) and (style == "asciidoc" or not delimiter[2].strip()):
                fence = ""
        elif not fence:
            if style == "asciidoc":
                target = re.match(r"\[(?:\[|#)([^\],.%]+)", line)
                if target:
                    pending = target[1]
                found = re.match(r"(={1,6})\s+(\S.*)$", line)
            else:
                found = re.match(r"\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$", line)
                following = lines[number] if number < len(lines) else ""
                if not found and len(line.strip()) >= 3 and len(following) >= len(line.rstrip()) and re.fullmatch(r"([=\-~^*+])\1{2,}", following):
                    found = re.match(r"()(.+)$", line)
        if found:
            explicit = re.search(r"\s*\{#([^}\s]+)[^}]*\}\s*$", found[2])
            heading = plain_heading(found[2][: explicit.start()] if explicit else found[2])
            anchor = clip(explicit[1] if explicit else pending)
            pending = ""
            title = title or heading
        if line.strip():
            blocks.append((number, heading if found else clip(line, MAX_PAGE), heading, anchor, bool(found)))
    return Page(title, blocks)


# Ranking

def name_key(value: str) -> str:
    return re.sub(r"[\s_-]+", " ", value).strip().casefold()


def name_rank(wanted: str, names: list[str]) -> tuple[bool, bool]:
    """Sort key for an exact name, then a name that contains the term.

    A term such as "__" has no name key. It can only match text literally.
    """
    keys = [name_key(name) for name in names] if wanted else []
    return wanted not in keys, not any(wanted in key for key in keys)


def describe(page: Page, names: list[str], pattern: re.Pattern, query: str, deadline: Deadline) -> tuple[tuple, dict] | None:
    """Rank a page and summarize its first matches, preferring headings."""
    hits = []
    for index, block in enumerate(page.blocks):
        if index % CHECK_EVERY == 0:
            deadline.remaining()
        if found := pattern.search(block[1]):
            hits.append((block, found))
    wanted = name_key(query)
    unnamed = name_rank(wanted, names)
    if not hits and unnamed[1]:
        return None
    chosen = sorted(hits, key=lambda hit: (not hit[0][4], name_rank(wanted, [hit[0][1]])[0], hit[0][0]))[:MAX_MATCHES]
    matches = []
    for (line, text, heading, anchor, _), found in chosen:
        begin = max(0, found.start() - 80)
        matches.append({"line": line, "heading": clip(heading), "anchor": anchor or None,
                        "text": ("…" if begin else "") + clip(text[begin:], 240)})
    headings = [block[1] for block, _ in hits if block[4]]
    score = (*unnamed, name_rank(wanted, headings)[0], not headings, -min(len(hits), 50))
    return score, {"matches": matches, "matchCount": len(hits)}


# ripgrep topics

def git_revision(directory: str, deadline: Deadline) -> dict | None:
    """Read the checked-out commit. Local edits to the checkout are not detected."""
    git = shutil.which("git")
    if not git or not os.path.isabs(git) or not os.path.lexists(os.path.join(directory, ".git")):
        return None
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(GIT_OPTIONAL_LOCKS="0", GIT_NO_LAZY_FETCH="1", GIT_TERMINAL_PROMPT="0", GIT_CONFIG_NOSYSTEM="1",
               GIT_CONFIG_GLOBAL=os.devnull, GIT_CEILING_DIRECTORIES=os.path.dirname(directory))
    try:
        code, output, _ = run([git, "--no-pager", "-C", directory, "log", "-1", "--no-show-signature", "--format=%H %cs"],
                              1024, Deadline(min(2.0, deadline.remaining())), env)
    except (LookupFailure, OSError):
        deadline.remaining()
        return None
    found = re.fullmatch(r"([0-9a-f]{40,64}) (\d{4}-\d\d-\d\d)", output.decode("ascii", "replace").strip())
    return {"revision": found[1], "date": found[2]} if code == 0 and found else None


def freshness(topic: str, root: str, sources: set[str], deadline: Deadline) -> dict:
    if topic == "arch":
        installed = glob.glob("/var/lib/pacman/local/arch-wiki-docs-*") if root == TOPICS["arch"]["root"] else []
        return {"package": os.path.basename(installed[0]) if len(installed) == 1 else None}
    if topic == "nixos":
        return {"checkouts": {name: git_revision(os.path.join(root, name), deadline) for name in sorted(sources)}}
    checkout = root
    for name in (("content",) if topic == "hyprland" else ("asciidoc", "documentation")):
        if os.path.basename(checkout) == name:
            checkout = os.path.dirname(checkout)
    return {"checkout": git_revision(checkout, deadline)}


def search_files(topic: str, query: str, selected: str | None, limit: int, deadline: Deadline) -> dict:
    spec = TOPICS[topic]
    requested = documentation_root(topic, selected)
    if not os.path.isdir(requested):
        raise LookupFailure("missing-corpus", f"No local documentation directory at {requested}. Nothing was installed or downloaded.")
    root = os.path.realpath(requested)
    rg = shutil.which("rg")
    if not rg or not os.path.isabs(rg):
        raise LookupFailure("search-unavailable", "ripgrep (rg) is not on PATH. Use the host file search described in the skill.")
    base = [rg, "--no-config", "--no-ignore", "--no-follow", "--no-messages", "--color=never", "--null", "--sort=path"]
    base += [f"--iglob={pattern}" for pattern in spec["globs"]]
    # HTML sources can spell the same literal with escaped characters.
    patterns = dict.fromkeys([query, html.escape(query, quote=False)] if spec["format"] == "html" else [query])
    code, output, cut = run(base + ["--count-matches", "--with-filename", "--fixed-strings", "--ignore-case"]
                            + [f"--regexp={pattern}" for pattern in patterns] + ["--", root], MAX_SEARCH_OUTPUT, deadline)
    found = [(os.fsdecode(path), int(count)) for path, count in re.findall(rb"([^\0]+)\0(\d+)\r?\n", output)]
    if not found:
        if code not in (0, 1):
            raise LookupFailure("search-failed", f"ripgrep could not search {root} (status {code}).")
        _, listing, _ = run(base + ["--files", "--", root], 1, deadline)
        if not listing:
            raise LookupFailure("empty-corpus", f"No {spec['format']} documentation files below {root}.")

    wanted = name_key(query)

    def stem(path: str) -> str:
        name = os.path.splitext(os.path.basename(path))[0]
        return os.path.basename(os.path.dirname(path)) if name.casefold() in {"index", "_index"} else name

    found.sort(key=lambda item: (*name_rank(wanted, [stem(item[0])]), -item[1], item[0]))
    pattern = re.compile(re.escape(query), re.I)
    ranked, skipped = [], []
    unreadable = 0
    with Folder(root) as folder:
        for path, _ in found[:MAX_CANDIDATES]:
            deadline.remaining()
            try:
                path.encode("utf-8")
                text = folder.read(path, MAX_PAGE).decode("utf-8")
                if "\0" in text:
                    raise ValueError("binary data")
                page = parse_html(text, deadline) if spec["format"] == "html" else parse_text(text, spec["format"], deadline)
            except (LookupFailure, OSError, ValueError, AssertionError) as error:
                if isinstance(error, LookupFailure) and error.code == "timeout":
                    raise
                unreadable += 1
                reason = error.code if isinstance(error, LookupFailure) else "invalid-text" if isinstance(error, ValueError) else "unreadable"
                if len(skipped) < 5:
                    skipped.append({"path": clip(path, 300), "reason": reason})
                continue
            described = describe(page, [page.title, stem(path)], pattern, query, deadline)
            if not described:
                continue
            entry = {"path": path, "title": page.title or stem(path), **described[1]}
            if topic == "nixos":
                entry["source"] = os.path.relpath(path, root).split(os.sep)[0]
            if re.search(r"^include::|\{\{#include |\{=include=\}", text, re.M):
                entry["includesOtherFiles"] = True
            entry.update({key: value for key, value in page.extra.items() if value})
            ranked.append((described[0], path, entry))
    ranked.sort(key=lambda item: item[:2])
    results = [entry for _, _, entry in ranked[:limit]]
    omitted = len(ranked) - len(results)
    uninspected = max(0, len(found) - MAX_CANDIDATES)
    payload = {"root": root, "freshness": freshness(topic, root, {entry.get("source", "") for entry in results}, deadline),
               "results": results, "omittedFiles": omitted, "uninspectedFiles": uninspected, "skippedFiles": unreadable, "skipped": skipped,
               "truncated": omitted > 0 or uninspected > 0 or cut,
               "incomplete": cut or code not in (0, 1) or unreadable > 0 or uninspected > 0}
    return payload


# Quickshell snapshot. This repeats the checks of the extension's snapshot reader
# and of its setup command, because a portable skill cannot import either.

def invalid(reason: str) -> LookupFailure:
    return LookupFailure("invalid-snapshot", f"The Quickshell snapshot failed validation: {reason}. No page was used.")


def load_json(data: bytes, name: str):
    try:
        return json.loads(data.decode("utf-8"))
    except (ValueError, RecursionError):
        raise invalid(f"{name} is not valid JSON") from None


def is_count(value: object) -> bool:
    # bool is an int in Python, and JSON 1.0 compares equal to 1.
    return type(value) is int and value >= 0


def is_schema(value: object) -> bool:
    return is_count(value) and value == 1


def is_utc_time(value: object) -> bool:
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z", value):
        return False
    try:
        datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return False
    return True


def source_kind(url: str, version: str) -> str:
    """Check that a page came from the official site and return its kind."""
    if not re.fullmatch(r"https://[A-Za-z0-9._~/%-]+(?:#[^\s\\]*)?", url) or ".." in url:
        raise invalid("a page has an unsupported source URL")
    parts = urlsplit(url)
    if parts.netloc == "doc.qt.io" and re.fullmatch(r"/qt-6/[A-Za-z0-9_.-]+\.html", parts.path):
        return "qt"
    if parts.netloc == "quickshell.org":
        found = re.match(r"/docs/(v[0-9]+\.[0-9]+\.[0-9]+|master)/(guide|types)(?:/|$)", parts.path)
        if found and found[1] == version:
            return "quickshell-api" if found[2] == "types" else "quickshell-guide"
    raise invalid("a page has an unsupported source URL or version")


def canonical(url: str) -> str:
    """Name a page that source_kind accepted the way setup does, without its fragment."""
    return url.split("#")[0].rstrip("/")


def read_snapshot(base: str, deadline: Deadline) -> tuple[str, dict, list[dict]]:
    offline = os.path.join(os.path.realpath(os.path.dirname(base)), os.path.basename(base) + ".offline")
    pointer_path = os.path.join(offline, "current.json")
    if not os.path.lexists(pointer_path):
        raise LookupFailure("missing-corpus", f"No Quickshell snapshot at {offline}. A guide-only checkout at the base path is not used, because its version cannot be verified. Nothing was downloaded.")
    for entry in (offline, pointer_path, os.path.join(offline, "snapshots")):
        if is_link(entry):
            raise invalid(f"link refused at {entry}")
    try:
        with Folder(offline) as folder:
            pointer = load_json(folder.read(pointer_path, MAX_POINTER), "current.json")
            ident = pointer.get("snapshot") if isinstance(pointer, dict) else None
            if not isinstance(ident, str) or not is_schema(pointer.get("schemaVersion")) or not re.fullmatch(r"[0-9a-f]{32}", ident):
                raise invalid("current.json does not select a supported snapshot")
            directory = os.path.join(offline, "snapshots", ident)
            manifest = load_json(folder.read(os.path.join(directory, "manifest.json"), MAX_MANIFEST), "manifest.json")
            raw = folder.read(os.path.join(directory, "pages.json"), MAX_INVENTORY)
            if not isinstance(manifest, dict) or not is_schema(manifest.get("schemaVersion")) or manifest.get("snapshot") != ident:
                raise invalid("manifest.json does not describe the selected snapshot")
            if manifest.get("sha256") != hashlib.sha256(raw).hexdigest():
                raise invalid("the page inventory does not match its recorded digest")
            version, qt_versions, counts = (manifest.get(key) for key in ("quickshellVersion", "qtVersions", "counts"))
            if (not isinstance(version, str) or not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+|master", version)
                    or not isinstance(qt_versions, list) or not 0 < len(qt_versions) <= 20
                    or not all(isinstance(item, str) and re.fullmatch(r"6\.[0-9]{1,4}(?:\.[0-9]{1,4})?", item) for item in qt_versions)
                    or len(set(qt_versions)) != len(qt_versions)):
                raise invalid("invalid version metadata")
            if not is_utc_time(manifest.get("downloadedAt")):
                raise invalid("the download time is missing or not in UTC")
            unavailable = manifest.get("unavailableQtPages")
            if (not isinstance(manifest.get("coverage"), str) or not isinstance(unavailable, list) or len(unavailable) > MAX_SNAPSHOT_PAGES
                    or not all(isinstance(item, dict) and isinstance(item.get("url"), str) and is_count(item.get("status"))
                               and item["status"] in (404, 410) and source_kind(item["url"], version) == "qt" for item in unavailable)):
                raise invalid("missing or malformed coverage metadata")
            missing = {canonical(item["url"]) for item in unavailable}
            if len(missing) != len(unavailable):
                raise invalid("an unavailable Qt page is listed twice")
            if (not isinstance(counts, dict) or set(counts) != set(KINDS)
                    or not all(is_count(value) for value in (*counts.values(), manifest.get("pageCount"), manifest.get("quickshellInventoryCount")))):
                raise invalid("malformed page counts")
            pages = load_json(raw, "pages.json")
            if not isinstance(pages, list) or not 0 < len(pages) <= MAX_SNAPSHOT_PAGES or manifest.get("pageCount") != len(pages):
                raise invalid("the page inventory has the wrong size")
            files, sources, observed = set(), set(), set()
            seen = dict.fromkeys(KINDS, 0)
            for page in pages:
                deadline.remaining()
                if (not isinstance(page, dict) or not all(isinstance(page.get(key), str) for key in ("title", "text", "sourceUrl", "source", "version", "file"))
                        or not isinstance(page.get("links"), list) or not all(isinstance(link, str) for link in page["links"])
                        or not re.fullmatch(r"[0-9]{4}\.md", page["file"])):
                    raise invalid("malformed page record")
                kind = source_kind(page["sourceUrl"], version)
                source = canonical(page["sourceUrl"])
                if page["file"] in files or source in sources or page["source"] != kind:
                    raise invalid("duplicate or mislabeled page")
                if page["version"] not in qt_versions if kind == "qt" else page["version"] != version:
                    raise invalid("a page has the wrong version")
                files.add(page["file"])
                sources.add(source)
                seen[kind] += 1
                if kind == "qt":
                    observed.add(page["version"])
                # The numbered files are what a reader opens and cites, so each has
                # to be exactly the copy that setup wrote for this record.
                page["display"] = f"# {page['title']}\n\nSource: {page['sourceUrl']}\nVersion: {page['version']}\n\n{page['text']}\n"
                copy = folder.read(os.path.join(directory, page["file"]), 4 * MAX_PAGE)
                if copy.replace(b"\r\n", b"\n") != page["display"].encode("utf-8"):
                    raise invalid(f"{page['file']} differs from the page inventory")
            if counts != seen or manifest.get("quickshellInventoryCount") != len(pages) - seen["qt"]:
                raise invalid("the coverage counts do not match the pages")
            if missing & sources:
                raise invalid("a page is listed as unavailable but is in the inventory")
            if observed != set(qt_versions):
                raise invalid("the recorded Qt versions do not match the pages")
    except LookupFailure as error:
        if error.code in {"unsafe-path", "too-large"}:
            raise invalid(str(error)) from None
        raise
    except UnicodeEncodeError:
        raise invalid("a page contains invalid text") from None
    except OSError as error:
        raise invalid(f"cannot read {os.path.basename(error.filename or 'a snapshot file')} ({error.strerror})") from None
    return directory, manifest, pages


def search_snapshot(query: str, selected: str | None, limit: int, kind: str | None, pinned: str | None, deadline: Deadline) -> dict:
    directory, manifest, pages = read_snapshot(documentation_root("quickshell", selected), deadline)
    version, unavailable = manifest["quickshellVersion"], manifest["unavailableQtPages"]
    if pinned and pinned != "latest" and pinned != version:
        raise LookupFailure("version-mismatch", f"The active snapshot is {version}, not {pinned}. Versions were not mixed.")
    pattern = re.compile(re.escape(query), re.I)
    ranked = []
    for page in pages:
        deadline.remaining()
        if kind and page["source"] != kind or not (pattern.search(page["text"]) or pattern.search(page["title"])):
            continue
        name = re.sub(r"^Quickshell - ", "", page["title"].split(" | ")[0])
        name = re.sub(r" QML (?:Value )?Type$", "", name)
        parsed = parse_text(page["display"], "markdown", deadline)
        # Lines 2 to 5 are the provenance header, not documentation text.
        parsed.blocks = [block for block in parsed.blocks if block[0] == 1 or block[0] > 5]
        described = describe(parsed, [name, page["title"]], pattern, query, deadline)
        if not described:
            continue
        ranked.append((described[0], page["file"], {
            "path": os.path.join(directory, page["file"]), "title": clip(page["title"]), "kind": page["source"],
            "version": page["version"], "sourceUrl": page["sourceUrl"], **described[1]}))
    ranked.sort(key=lambda item: item[:2])
    results = [entry for _, _, entry in ranked[:limit]]
    omitted = len(ranked) - len(results)
    return {"root": directory,
            "freshness": {"snapshot": manifest["snapshot"], "downloadedAt": manifest["downloadedAt"],
                          "quickshellVersion": version, "qtVersions": manifest["qtVersions"]},
            "coverage": clip(manifest["coverage"], 400),
            "unavailableQtPages": {"count": len(unavailable), "first": [
                {"url": clip(item["url"], 200), "status": item["status"]} for item in unavailable[:5]]},
            "license": "Not recorded in the snapshot. Upstream Quickshell and Qt documentation terms apply; see each sourceUrl.",
            "results": results, "omittedFiles": omitted, "uninspectedFiles": 0, "skippedFiles": 0, "skipped": [],
            "truncated": omitted > 0, "incomplete": False}


class Arguments(argparse.ArgumentParser):
    def error(self, message):
        emit(failure("usage", message))
        raise SystemExit(2)


def parse_arguments() -> argparse.Namespace:
    parser = Arguments(description="Look up one literal term in a local documentation copy.", allow_abbrev=False)
    parser.add_argument("query", help="literal term or heading, matched without regard to case")
    parser.add_argument("--topic", required=True, choices=sorted(TOPICS))
    parser.add_argument("--root", help="documentation directory; for Quickshell the base path without .offline")
    parser.add_argument("--limit", type=int, default=5, help="pages to return, 1 to 10")
    parser.add_argument("--timeout", type=float, default=10.0, help="seconds, up to 30")
    parser.add_argument("--kind", choices=KINDS, help="Quickshell only")
    parser.add_argument("--docs-version", help="Quickshell only; fail unless the snapshot has this version")
    options = parser.parse_args()
    options.query = options.query.strip()
    if not 2 <= len(options.query) <= MAX_QUERY or not options.query.isprintable():
        parser.error(f"the query needs 2 to {MAX_QUERY} printable characters on one line")
    if options.root is not None and not options.root.strip():
        parser.error("--root needs a directory")
    if not 1 <= options.limit <= 10:
        parser.error("--limit must be between 1 and 10")
    if not 0 < options.timeout <= MAX_TIMEOUT:
        parser.error("--timeout must be above 0 and at most 30")
    if options.topic != "quickshell" and (options.kind or options.docs_version):
        parser.error("--kind and --docs-version only apply to quickshell")
    return options


def main() -> int:
    options = parse_arguments()
    topic = options.topic
    deadline = Deadline(options.timeout)
    start_watchdog(options.timeout, topic)
    try:
        if topic == "quickshell":
            pinned = options.docs_version or os.environ.get("QUICKSHELL_DOCS_VERSION")
            found = search_snapshot(options.query, options.root, options.limit, options.kind, pinned, deadline)
        else:
            found = search_files(topic, options.query, options.root, options.limit, deadline)
        status = "found" if found["results"] else "no-match"
        notes = TOPICS[topic]["notes"] + ([] if ANCHORED else [UNANCHORED_NOTE])
        payload = fit({"ok": True, "status": status, "topic": topic, "query": options.query,
                       "source": TOPICS[topic]["source"], **found, "notes": notes})
        deadline.remaining()
        emit(payload)
        return 0
    except LookupFailure as error:
        emit(failure(error.code, str(error), topic))
    except (OSError, ValueError, RecursionError) as error:
        emit(failure("read-failed", f"The documentation could not be read ({type(error).__name__}).", topic))
    return 1


if __name__ == "__main__":
    sys.exit(main())
