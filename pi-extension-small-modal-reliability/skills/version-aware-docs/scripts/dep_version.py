#!/usr/bin/env python3
"""Show the declared, locked and installed versions of one dependency.

Reads package.json, package-lock.json, node_modules, Cargo.toml, Cargo.lock,
pyproject.toml, uv.lock, poetry.lock and .venv in one project directory.
Runs no package manager and changes nothing. Prints JSON.
Exit: 0 one exact version, 1 missing, conflicting or several versions, 2 usage error.
"""
import argparse
import json
import re
import sys
from pathlib import Path

try:
    import tomllib
except ImportError:  # Python older than 3.11
    tomllib = None

OTHER_LOCKS = ("pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "Pipfile.lock", "go.sum", "Gemfile.lock", "composer.lock")


def python_name(name):
    return re.sub(r"[-_.]+", "-", name).lower()


def lookup(root, name):
    found, unread = [], []

    def add(kind, file, version):
        found.append({"kind": kind, "file": str(file.relative_to(root)), "version": version})

    def load(file, parser):
        if not file.is_file():
            return {}
        try:
            return parser(file.read_text(encoding="utf-8"))
        except (ValueError, OSError) as error:
            unread.append(f"{file.relative_to(root)}: {error}")
            return {}

    manifest = load(root / "package.json", json.loads)
    for group in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"):
        if name in manifest.get(group, {}):
            add("declared", root / "package.json", manifest[group][name])
    lock = load(root / "package-lock.json", json.loads)
    for path, entry in lock.get("packages", {}).items():
        if path == f"node_modules/{name}" or path.endswith(f"/node_modules/{name}"):
            if entry.get("version"):
                add("locked", root / "package-lock.json", entry["version"])
    installed = root / "node_modules" / name / "package.json"
    if installed.is_file():
        version = load(installed, json.loads).get("version")
        if version:
            add("installed", installed, version)

    toml_files = [root / file for file in ("Cargo.toml", "Cargo.lock", "pyproject.toml", "uv.lock", "poetry.lock")]
    if tomllib is None:
        unread += [f"{file.name}: needs Python 3.11 or newer" for file in toml_files if file.is_file()]
    else:
        cargo = load(toml_files[0], tomllib.loads)
        tables = [cargo, cargo.get("workspace", {}), *cargo.get("target", {}).values()]
        for table in tables:
            for group in ("dependencies", "dev-dependencies", "build-dependencies"):
                if name in table.get(group, {}):
                    entry = table[group][name]
                    add("declared", toml_files[0], entry if isinstance(entry, str) else json.dumps(entry))
        for entry in load(toml_files[1], tomllib.loads).get("package", []):
            if entry.get("name") == name:
                add("locked", toml_files[1], entry.get("version"))
        project = load(toml_files[2], tomllib.loads)
        requirements = list(project.get("project", {}).get("dependencies", []))
        for group in project.get("project", {}).get("optional-dependencies", {}).values():
            requirements += group
        for group in project.get("dependency-groups", {}).values():
            requirements += [entry for entry in group if isinstance(entry, str)]
        for requirement in requirements:
            if python_name(re.split(r"[\s\[<>=!~;@(]", requirement, maxsplit=1)[0]) == python_name(name):
                add("declared", toml_files[2], requirement)
        poetry = project.get("tool", {}).get("poetry", {}).get("dependencies", {})
        for key, entry in poetry.items():
            if python_name(key) == python_name(name):
                add("declared", toml_files[2], entry if isinstance(entry, str) else json.dumps(entry))
        for file in toml_files[3:]:
            for entry in load(file, tomllib.loads).get("package", []):
                if python_name(entry.get("name", "")) == python_name(name):
                    add("locked", file, entry.get("version"))
    for info in sorted(root.glob(".venv/lib/python*/site-packages/*.dist-info")):
        package, _, version = info.name.removesuffix(".dist-info").rpartition("-")
        if python_name(package) == python_name(name):
            add("installed", info, version)

    unread += [f"{file}: format not supported, read it directly" for file in OTHER_LOCKS if (root / file).is_file()]
    return found, unread


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("name", help="dependency name, for example react or serde")
    parser.add_argument("--dir", type=Path, default=Path("."), help="project directory (default: current)")
    args = parser.parse_args()
    if not args.dir.is_dir():
        parser.error(f"directory not found: {args.dir}")
    found, unread = lookup(args.dir.resolve(), args.name)
    exact = sorted({entry["version"] for entry in found if entry["kind"] != "declared"})
    print(json.dumps({"name": args.name, "exactVersion": exact[0] if len(exact) == 1 else None,
                      "exactVersions": exact, "found": found, "notRead": unread}, indent=2))
    return 0 if len(exact) == 1 else 1


if __name__ == "__main__":
    sys.exit(main())
