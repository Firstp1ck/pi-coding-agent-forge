#!/usr/bin/env python3
"""Keep the images a Docker Compose project runs now, so an update can be rolled back.

  python3 compose_snapshot.py --project-directory /srv/app
  python3 compose_snapshot.py -p NAME            find a running project by its name

It adds one local tag to the image of each service, which also protects it from `docker image prune`
without -a, and writes an override file that selects these images. It does not touch containers.
Prints JSON with the exact rollback command. Volumes, databases and compose files are not covered.

Exit codes: 0 snapshot complete, 1 it does not cover every service, 2 no project or wrong usage.
"""
import argparse
import json
import os
import pathlib
import re
import shlex
import shutil
import subprocess
import sys
import time

TIMEOUT = 60
LABEL = "com.docker.compose."


def docker(*args):
    exe = shutil.which("docker")
    if not exe:
        stop("docker is not installed")
    try:
        r = subprocess.run([exe, *args], capture_output=True, text=True, timeout=TIMEOUT, stdin=subprocess.DEVNULL)
    except FileNotFoundError:
        stop("docker is not installed")
    except subprocess.TimeoutExpired:
        stop(f"docker {args[0]} took longer than {TIMEOUT} s")
    if r.returncode:
        stop(r.stderr.strip() or f"docker {args[0]} failed")
    return r.stdout


def stop(message):
    print(json.dumps({"ok": False, "error": message}))
    sys.exit(2)


def containers(project, directory):
    ids = docker("ps", "-a", "-q", "--no-trunc", "--filter", f"label={LABEL}project" + (f"={project}" if project else "")).split()
    found = json.loads(docker("inspect", *ids)) if ids else []
    if directory:
        found = [c for c in found if same_path(c["Config"]["Labels"].get(LABEL + "project.working_dir"), directory)]
    return [c for c in found if c["Config"]["Labels"].get(LABEL + "oneoff", "False") != "True"]


def same_path(a, b):
    return bool(a) and os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))


def slug(text):
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-") or "x"


def default_state_dir():
    if os.name == "nt":
        base = os.environ.get("LOCALAPPDATA") or os.path.expanduser("~")
        return os.path.join(base, "compose-snapshots")
    if sys.platform == "darwin":
        return os.path.join(os.path.expanduser("~/Library/Application Support"), "compose-snapshots")
    return os.path.join(os.environ.get("XDG_STATE_HOME") or os.path.expanduser("~/.local/state"), "compose-snapshots")


_PS_SINGLE_QUOTES = re.compile(r"['\u2018\u2019\u201a\u201b]")


def format_command(command):
    if os.name == "nt":
        # PowerShell single-quoted call operator prevents $var and backtick expansion;
        # PowerShell also treats Unicode single-quote variants as delimiters, so double each.
        quoted = ["'" + _PS_SINGLE_QUOTES.sub(lambda m: m.group(0) * 2, arg) + "'" for arg in command]
        return "& " + " ".join(quoted)
    return shlex.join(command)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    where = p.add_mutually_exclusive_group(required=True)
    where.add_argument("--project-directory", help="directory the project was started from")
    where.add_argument("-p", "--project-name")
    p.add_argument("--state-dir", default=default_state_dir())
    a = p.parse_args()

    found = containers(a.project_name, a.project_directory)
    if not found:
        stop("no containers of this project exist, so there is no running state to keep")
    projects = {c["Config"]["Labels"][LABEL + "project"] for c in found}
    if len(projects) > 1:
        stop(f"several projects share this directory, choose one with -p: {', '.join(sorted(projects))}")
    project = projects.pop()
    labels = found[0]["Config"]["Labels"]
    files = [f for f in labels.get(LABEL + "project.config_files", "").split(",") if f]
    env_files = [f for f in labels.get(LABEL + "project.environment_file", "").split(",") if f]
    directory = labels.get(LABEL + "project.working_dir", "")

    stamp = time.strftime("%Y%m%d-%H%M%S")
    services, warnings = {}, []
    for c in sorted(found, key=lambda c: c["State"]["Status"] != "running"):
        name = c["Config"]["Labels"][LABEL + "service"]
        state = c["State"]
        row = services.setdefault(name, {"image": c["Config"]["Image"], "image_id": c["Image"], "status": state["Status"],
                                         "exit_code": state.get("ExitCode", 0),
                                         "health": state.get("Health", {}).get("Status", "no healthcheck"),
                                         "restarts": c.get("RestartCount", 0),
                                         "volumes": sorted(m.get("Name") or m["Source"] for m in c.get("Mounts", []))})
        if row["image_id"] != c["Image"]:
            warnings.append(f"{name}: its containers run different images, only the one of {row['status']} is kept")
    for name, row in services.items():
        row["rollback_tag"] = f"compose-snapshot/{slug(project)}-{slug(name)}:{stamp}"
        docker("tag", row["image_id"], row["rollback_tag"])
        # A finished one-shot job is normal. It is kept, but `up --wait` fails when a named service exits.
        if row["status"] != "running" and not (row["status"] == "exited" and row["exit_code"] == 0):
            warnings.append(f"{name}: was {row['status']}, so this image is not proven to work")
        elif row["health"] == "unhealthy":
            warnings.append(f"{name}: is unhealthy now, so a rollback returns to a broken state")
    missing = [f for f in files if not os.path.isfile(f)]
    if missing or not files:
        warnings.append("compose files not found: " + (", ".join(missing) or "none recorded"))

    running = [n for n, r in services.items() if r["status"] == "running"]
    folder = pathlib.Path(a.state_dir)
    folder.mkdir(parents=True, exist_ok=True)
    override = folder / f"{slug(project)}-{stamp}.json"
    override.write_text(json.dumps({"services": {n: {"image": r["rollback_tag"], "pull_policy": "never"}
                                                 for n, r in sorted(services.items())}}, indent=1) + "\n")
    command = ["docker", "compose", "-p", project, "--project-directory", directory]
    for f in env_files:
        command += ["--env-file", f]
    for f in [*files, str(override)]:
        command += ["-f", f]
    command += ["up", "-d", "--no-build", "--wait", "--wait-timeout", "120", *sorted(running or services)]
    print(json.dumps({"ok": not warnings, "project": project, "services": services, "override": str(override),
                      "rollback": format_command(command), "rollback_argv": command, "warnings": warnings,
                      "not_covered": ["data in volumes and databases", "compose and env file changes"]}, indent=1))
    return 1 if warnings else 0


if __name__ == "__main__":
    sys.exit(main())
