"""Build a standalone HTML comparison from a trusted local screenshot manifest."""

import argparse
import base64
import json
from pathlib import Path

MIME = {".webp": "webp", ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg"}


def image_uri(root, name):
    path = root / name
    mime = MIME.get(path.suffix.lower())
    if not mime:
        raise ValueError(f"Expected a PNG, JPEG or WebP screenshot: {path}")
    content = path.read_bytes()
    if not content:
        raise ValueError(f"Empty screenshot: {path}")
    return f"data:image/{mime};base64," + base64.b64encode(content).decode("ascii")


def valid_frame(rect):
    if not isinstance(rect, list) or len(rect) != 4:
        return False
    if not all(type(n) in (int, float) and 0 <= n <= 100 for n in rect):
        return False
    x, y, width, height = rect
    return width > 0 and height > 0 and x + width <= 100 and y + height <= 100


def build(manifest: Path, inline: bool) -> str:
    data = json.loads(manifest.read_text(encoding="utf-8"))
    captures = data["captures"]
    if not isinstance(captures, list) or not captures:
        raise ValueError("Expected a nonempty captures list")
    versions = ("current",) if "current" in captures[0] else ("before", "after")
    fields = ["app", "page", "size", "theme"]
    if any("variant" in capture for capture in captures):
        fields.append("variant")
    seen = set()
    for capture in captures:
        key = tuple(capture.get(field) for field in fields)
        if not all(isinstance(v, str) and v.strip() for v in key) or key in seen:
            raise ValueError(f"Duplicate or incomplete comparison: {key}")
        seen.add(key)
        if capture.keys() & {"current", "before", "after"} != set(versions):
            raise ValueError(f"Use current throughout or supply before and after for every capture: {key}")
        frames = capture.get("frames", [])
        if not isinstance(frames, list) or not all(map(valid_frame, frames)):
            raise ValueError(f"Expected rectangles inside the screenshot in percentages: {key}")
        if frames and "current" in capture:
            raise ValueError(f"Change frames require a before and after pair: {key}")
        for version in versions:
            capture[version] = image_uri(manifest.parent, capture[version])

    template = Path(__file__).with_name("viewer.html").read_text(encoding="utf-8")
    # A label containing a closing script tag must remain data.
    payload = json.dumps(data, separators=(",", ":"), allow_nan=False).replace("<", r"\u003c")
    return template.replace("REPORT_MODE", "inline" if inline else "full").replace(
        "REPORT_DATA", payload
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--inline", action="store_true", help="Use compact controls and host colors")
    args = parser.parse_args()
    if args.output.suffix.lower() != ".html" or args.output.resolve() == args.manifest.resolve():
        parser.error("Choose an .html output separate from the manifest")
    try:
        args.output.write_text(build(args.manifest, args.inline), encoding="utf-8")
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        parser.error(str(error))
