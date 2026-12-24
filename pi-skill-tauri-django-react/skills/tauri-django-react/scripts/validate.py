#!/usr/bin/env python3
"""
Validate a Tauri + Django + React project setup.

Checks cross-layer configuration consistency: CSP, CORS/CSRF, auth,
port ranges, Tauri imports, health endpoints, session management,
bundle resources, environment variables, the mandatory scripts/start.sh runner,
and mandatory GitHub release workflow/script automation.

Usage:
    python3 validate.py --project-root /path/to/project
    python3 validate.py --project-root /path/to/project --format json
    python3 validate.py --project-root /path/to/project --fix-suggestions
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path


# ---------------------------------------------------------------------------
# Result types
# ---------------------------------------------------------------------------

class Result:
    PASS = "PASS"
    FAIL = "FAIL"
    WARN = "WARN"
    SKIP = "SKIP"

    def __init__(self, status: str, message: str, fix: str = "", layer: str = ""):
        self.status = status
        self.message = message
        self.fix = fix
        self.layer = layer

    def to_dict(self) -> dict:
        d = {"status": self.status, "message": self.message, "layer": self.layer}
        if self.fix:
            d["fix"] = self.fix
        return d


# ---------------------------------------------------------------------------
# File finders
# ---------------------------------------------------------------------------

def find_file(root: Path, candidates: list[str]) -> Path | None:
    for c in candidates:
        p = root / c
        if p.exists():
            return p
    return None


def read_text(path: Path | None) -> str:
    if path is None or not path.exists():
        return ""
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def find_files_by_glob(root: Path, pattern: str) -> list[Path]:
    return list(root.glob(pattern))


def read_rust_sources(root: Path) -> str:
    for src in (root / "frontend/src-tauri/src", root / "src-tauri/src"):
        if src.is_dir():
            return "\n".join(read_text(p) for p in sorted(src.rglob("*.rs")))
    return ""


def rust_port_range(rust: str) -> tuple[int, int] | None:
    start = re.search(r"DEFAULT_BACKEND_PORT[^=;]*=\s*(\d+)", rust)
    offset = re.search(r"MAX_PORT_OFFSET[^=;]*=\s*(\d+)", rust)
    if not start:
        return None
    first = int(start.group(1))
    return first, first + (int(offset.group(1)) if offset else 0)


def csp_sources(csp: object, directive: str) -> list[str]:
    """Sources of a directive. Like the browser, falls back to default-src."""
    if isinstance(csp, dict):
        parsed = {k: v.split() if isinstance(v, str) else list(v) for k, v in csp.items()}
    else:
        parsed = {}
        for part in str(csp).split(";"):
            words = part.split()
            if words:
                parsed.setdefault(words[0], words[1:])
    return parsed.get(directive, parsed.get("default-src", []))


# ---------------------------------------------------------------------------
# Tauri layer checks
# ---------------------------------------------------------------------------

def check_tauri_conf(root: Path) -> list[Result]:
    results = []
    layer = "tauri"

    conf_path = find_file(root, [
        "frontend/src-tauri/tauri.conf.json",
        "src-tauri/tauri.conf.json",
    ])

    if conf_path is None:
        results.append(Result(
            Result.FAIL, "tauri.conf.json not found",
            fix="Create frontend/src-tauri/tauri.conf.json (run scaffold.py)",
            layer=layer,
        ))
        return results

    try:
        conf = json.loads(conf_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError) as e:
        results.append(Result(
            Result.FAIL, f"tauri.conf.json parse error: {e}",
            layer=layer,
        ))
        return results

    # CSP checks
    csp = ""
    try:
        csp = conf.get("app", {}).get("security", {}).get("csp", "")
    except AttributeError:
        pass

    if not csp:
        results.append(Result(
            Result.FAIL, "No CSP defined in tauri.conf.json",
            fix="Add app.security.csp with connect-src allowing backend origins",
            layer=layer,
        ))
    else:
        connect = csp_sources(csp, "connect-src")
        if "ipc:" not in connect:
            results.append(Result(
                Result.FAIL, "CSP connect-src missing 'ipc:' (Tauri IPC)",
                fix="Add 'ipc:' to connect-src in CSP",
                layer=layer,
            ))
        else:
            results.append(Result(Result.PASS, "CSP includes ipc: origin", layer=layer))

        if "http://ipc.localhost" not in connect:
            results.append(Result(
                Result.FAIL, "CSP connect-src missing 'http://ipc.localhost'",
                fix="Add 'http://ipc.localhost' to connect-src in CSP",
                layer=layer,
            ))
        else:
            results.append(Result(Result.PASS, "CSP includes http://ipc.localhost", layer=layer))

        ports = rust_port_range(read_rust_sources(root))
        if ports is None:
            results.append(Result(
                Result.SKIP, "CSP not compared with the backend ports (no port range found in Rust)",
                layer=layer,
            ))
        else:
            missing = [
                port for port in range(ports[0], ports[1] + 1)
                if not {f"http://127.0.0.1:{port}", "http://127.0.0.1:*"} & set(connect)
            ]
            if missing:
                results.append(Result(
                    Result.FAIL,
                    "CSP connect-src blocks backend ports " + ", ".join(map(str, missing)),
                    fix="Add http://127.0.0.1:PORT to connect-src for every port the backend may take",
                    layer=layer,
                ))
            else:
                results.append(Result(
                    Result.PASS, f"CSP connect-src allows backend ports {ports[0]}-{ports[1]}",
                    layer=layer,
                ))

    # Bundle resources
    resources = []
    try:
        resources = conf.get("bundle", {}).get("resources", [])
    except AttributeError:
        pass

    backend_resources = [str(r) for r in resources if "backend" in str(r)]
    if not backend_resources:
        results.append(Result(
            Result.FAIL, "Bundle resources missing the backend directory",
            fix='Set bundle.resources to {"resources/python-backend/": "python-backend/"}',
            layer=layer,
        ))
    elif any("*" in r for r in backend_resources) and isinstance(resources, dict):
        results.append(Result(
            Result.FAIL, "Bundle resources use a glob key, which flattens the backend directory",
            fix='Use the directory as key: {"resources/python-backend/": "python-backend/"}',
            layer=layer,
        ))
    elif (
        isinstance(resources, list)
        and any(r.startswith("resources/") for r in backend_resources)
        and "resources/" not in read_rust_sources(root)
    ):
        results.append(Result(
            Result.FAIL,
            "Bundle resources in list form install below resources/, but Rust does not look there",
            fix='Use the map form {"resources/python-backend/": "python-backend/"}',
            layer=layer,
        ))
    else:
        results.append(Result(
            Result.PASS, "Bundle resources include the backend directory", layer=layer,
        ))

    # devUrl
    dev_url = ""
    try:
        dev_url = conf.get("build", {}).get("devUrl", "")
    except AttributeError:
        pass

    if dev_url:
        results.append(Result(
            Result.PASS, f"devUrl configured: {dev_url}", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "No devUrl in tauri.conf.json build section",
            fix="Set build.devUrl to match your Vite dev server (e.g. http://localhost:5173)",
            layer=layer,
        ))

    # frontendDist
    frontend_dist = ""
    try:
        frontend_dist = conf.get("build", {}).get("frontendDist", "")
    except AttributeError:
        pass

    if frontend_dist:
        results.append(Result(
            Result.PASS, f"frontendDist configured: {frontend_dist}", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "No frontendDist in tauri.conf.json",
            fix='Set build.frontendDist to your Vite output (typically "../dist")',
            layer=layer,
        ))

    return results


def check_cargo_toml(root: Path) -> list[Result]:
    results = []
    layer = "tauri"

    cargo_path = find_file(root, [
        "frontend/src-tauri/Cargo.toml",
        "src-tauri/Cargo.toml",
    ])

    if cargo_path is None:
        results.append(Result(
            Result.SKIP, "Cargo.toml not found (Tauri layer may not be initialized)",
            layer=layer,
        ))
        return results

    content = read_text(cargo_path)

    required_deps = ["tauri", "reqwest", "serde", "serde_json"]
    for dep in required_deps:
        pattern = rf'(?m)^{re.escape(dep)}\s*='
        if re.search(pattern, content):
            results.append(Result(Result.PASS, f"Cargo.toml has {dep} dependency", layer=layer))
        else:
            results.append(Result(
                Result.FAIL, f"Cargo.toml missing {dep} dependency",
                fix=f"Add {dep} to [dependencies] in Cargo.toml",
                layer=layer,
            ))

    if "blocking" in content:
        results.append(Result(
            Result.PASS, "reqwest has blocking feature (needed for health checks)",
            layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "reqwest may be missing 'blocking' feature",
            fix='Ensure reqwest has features = ["blocking", "json"]',
            layer=layer,
        ))

    if "tauri-build" in content:
        results.append(Result(
            Result.PASS, "tauri-build present in build-dependencies", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "tauri-build missing from build-dependencies",
            fix="Add tauri-build to [build-dependencies]",
            layer=layer,
        ))

    return results


def check_build_rs(root: Path) -> list[Result]:
    results = []
    layer = "tauri"

    build_rs = find_file(root, [
        "frontend/src-tauri/build.rs",
        "src-tauri/build.rs",
    ])

    if build_rs is None:
        results.append(Result(
            Result.WARN, "build.rs not found",
            fix="Create frontend/src-tauri/build.rs with tauri_build::build() call",
            layer=layer,
        ))
        return results

    content = read_text(build_rs)

    if re.search(r"tauri_build::(try_)?build\(", content):
        results.append(Result(Result.PASS, "build.rs calls tauri_build::build()", layer=layer))
    else:
        results.append(Result(
            Result.FAIL, "build.rs does not call tauri_build::build()",
            fix="Add tauri_build::build(); to the main() function",
            layer=layer,
        ))

    return results


def check_lib_rs(root: Path) -> list[Result]:
    results = []
    layer = "tauri"

    lib_rs = find_file(root, [
        "frontend/src-tauri/src/lib.rs",
        "frontend/src-tauri/src/main.rs",
        "src-tauri/src/lib.rs",
        "src-tauri/src/main.rs",
    ])

    if lib_rs is None:
        results.append(Result(
            Result.FAIL, "No lib.rs or main.rs found in src-tauri/src/",
            fix="Create the Tauri entry point (run scaffold.py)",
            layer=layer,
        ))
        return results

    content = read_rust_sources(root)

    if "find_available_port" in content or "TcpListener::bind" in content:
        results.append(Result(
            Result.PASS, "Port selection logic present in Rust code", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "No port selection logic found in Rust entry point",
            fix="Implement find_available_port() using TcpListener::bind probing",
            layer=layer,
        ))

    if "backend-ready" in content:
        results.append(Result(
            Result.PASS, 'Rust code emits "backend-ready" event', layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, 'No "backend-ready" event emission found',
            fix='Emit "backend-ready" with port payload after health check passes',
            layer=layer,
        ))

    if "/api/health" in content:
        results.append(Result(
            Result.PASS, "Rust code polls /api/health/ endpoint", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "No health endpoint polling found in Rust code",
            fix="Add health polling loop before emitting backend-ready",
            layer=layer,
        ))

    if "kill" in content.lower() or "taskkill" in content.lower():
        results.append(Result(
            Result.PASS, "Process cleanup logic present", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "No process cleanup logic found",
            fix="Add kill_backend_process() with taskkill /T on Windows",
            layer=layer,
        ))

    return results


# ---------------------------------------------------------------------------
# Django layer checks
# ---------------------------------------------------------------------------

def check_django_auth(root: Path) -> list[Result]:
    results = []
    layer = "django"

    auth_path = find_file(root, [
        "backend/api/authentication.py",
        "api/authentication.py",
        "backend/authentication.py",
    ])

    if auth_path is None:
        results.append(Result(
            Result.FAIL, "authentication.py not found",
            fix="Create backend/api/authentication.py with HybridSessionAuthentication",
            layer=layer,
        ))
        return results

    content = read_text(auth_path)

    if "HybridSessionAuthentication" in content:
        results.append(Result(
            Result.PASS, "HybridSessionAuthentication class defined", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "HybridSessionAuthentication not found in authentication.py",
            fix="Add HybridSessionAuthentication that checks Session header before cookies",
            layer=layer,
        ))

    if "SessionTokenAuthentication" in content:
        results.append(Result(
            Result.PASS, "SessionTokenAuthentication class defined", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "SessionTokenAuthentication helper class not found",
            fix="Add SessionTokenAuthentication for Authorization: Session header parsing",
            layer=layer,
        ))

    return results


def check_django_settings(root: Path) -> list[Result]:
    results = []
    layer = "django"

    settings_candidates = [
        "backend/config/settings/base.py",
        "backend/config/settings.py",
        "backend/settings/base.py",
        "backend/settings.py",
        "config/settings/base.py",
        "config/settings.py",
        "settings.py",
    ]
    settings_path = find_file(root, settings_candidates)

    if settings_path is None:
        results.append(Result(
            Result.SKIP, "Django settings file not found (checked common locations)",
            layer=layer,
        ))
        return results

    content = read_text(settings_path)

    # CORS
    if "CORS_ALLOWED_ORIGIN" in content:
        results.append(Result(Result.PASS, "CORS origin configuration present", layer=layer))
    else:
        results.append(Result(
            Result.FAIL, "No CORS origin configuration found in settings",
            fix="Add CORS_ALLOWED_ORIGIN_REGEXES with tauri://localhost and localhost patterns",
            layer=layer,
        ))

    tauri_origin_patterns = ["tauri://localhost", "tauri.localhost", r"tauri\.localhost"]
    has_tauri_cors = any(p in content for p in tauri_origin_patterns)
    if has_tauri_cors:
        results.append(Result(
            Result.PASS, "CORS includes Tauri origins (tauri://localhost)", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "CORS missing Tauri origins",
            fix='Add r"^tauri://localhost$" and r"^https?://tauri\\.localhost$" to CORS_ALLOWED_ORIGIN_REGEXES',
            layer=layer,
        ))

    if "CORS_ALLOW_CREDENTIALS" in content:
        if re.search(r"CORS_ALLOW_CREDENTIALS\s*=\s*True", content):
            results.append(Result(
                Result.PASS, "CORS_ALLOW_CREDENTIALS = True", layer=layer,
            ))
        else:
            results.append(Result(
                Result.FAIL, "CORS_ALLOW_CREDENTIALS is not True",
                fix="Set CORS_ALLOW_CREDENTIALS = True for session cookie support",
                layer=layer,
            ))
    else:
        results.append(Result(
            Result.FAIL, "CORS_ALLOW_CREDENTIALS not set",
            fix="Add CORS_ALLOW_CREDENTIALS = True",
            layer=layer,
        ))

    # CSRF
    if "CSRF_TRUSTED_ORIGINS" in content:
        results.append(Result(
            Result.PASS, "CSRF_TRUSTED_ORIGINS configured", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "CSRF_TRUSTED_ORIGINS not configured",
            fix="Add CSRF_TRUSTED_ORIGINS with Tauri origins and localhost port range",
            layer=layer,
        ))

    has_tauri_csrf = any(p in content for p in ["tauri://localhost", "tauri.localhost"])
    if "CSRF_TRUSTED_ORIGINS" in content and has_tauri_csrf:
        results.append(Result(
            Result.PASS, "CSRF_TRUSTED_ORIGINS includes Tauri origins", layer=layer,
        ))
    elif "CSRF_TRUSTED_ORIGINS" in content:
        results.append(Result(
            Result.WARN, "CSRF_TRUSTED_ORIGINS may be missing Tauri origins",
            fix='Add "tauri://localhost" and "https://tauri.localhost" to CSRF_TRUSTED_ORIGINS',
            layer=layer,
        ))

    if has_tauri_cors and not re.search(r"http(s\?)?://tauri\\?\.localhost", content):
        results.append(Result(
            Result.FAIL, "http://tauri.localhost missing (the app's origin on Windows in Tauri v2)",
            fix="Add http://tauri.localhost to the CORS and CSRF origins",
            layer=layer,
        ))

    # Auth classes
    if "HybridSessionAuthentication" in content:
        results.append(Result(
            Result.PASS, "HybridSessionAuthentication in DRF settings", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "HybridSessionAuthentication not referenced in settings",
            fix="Add to REST_FRAMEWORK DEFAULT_AUTHENTICATION_CLASSES",
            layer=layer,
        ))

    # Session
    match = re.search(r"SESSION_EXPIRE_AT_BROWSER_CLOSE\s*=\s*(\w+)", content)
    if match:
        if match.group(1) == "False":
            results.append(Result(
                Result.PASS, "SESSION_EXPIRE_AT_BROWSER_CLOSE = False", layer=layer,
            ))
        else:
            results.append(Result(
                Result.FAIL, "SESSION_EXPIRE_AT_BROWSER_CLOSE should be False for Tauri",
                fix="Set SESSION_EXPIRE_AT_BROWSER_CLOSE = False so desktop users stay logged in",
                layer=layer,
            ))
    else:
        results.append(Result(
            Result.WARN, "SESSION_EXPIRE_AT_BROWSER_CLOSE not explicitly set",
            fix="Add SESSION_EXPIRE_AT_BROWSER_CLOSE = False",
            layer=layer,
        ))

    return results


def check_health_endpoint(root: Path) -> list[Result]:
    results = []
    layer = "django"

    health_candidates = [
        "backend/api/views/health.py",
        "backend/api/health.py",
        "api/views/health.py",
        "api/health.py",
    ]
    health_path = find_file(root, health_candidates)

    if health_path is None:
        results.append(Result(
            Result.FAIL, "Health endpoint file not found",
            fix="Create backend/api/views/health.py with an AllowAny health_check view",
            layer=layer,
        ))
        return results

    content = read_text(health_path)

    if "health_check" in content or "health" in content.lower():
        results.append(Result(Result.PASS, "Health check view defined", layer=layer))
    else:
        results.append(Result(
            Result.WARN, "No health_check function found in health file",
            layer=layer,
        ))

    if "AllowAny" in content:
        results.append(Result(
            Result.PASS, "Health endpoint uses AllowAny permission", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "Health endpoint not marked AllowAny",
            fix="Add @permission_classes([AllowAny]) -- Tauri polls before login",
            layer=layer,
        ))

    return results


def check_tauri_entry(root: Path) -> list[Result]:
    results = []
    layer = "django"

    entry_path = find_file(root, [
        "backend/tauri_entry.py",
        "tauri_entry.py",
    ])

    if entry_path is None:
        results.append(Result(
            Result.FAIL, "tauri_entry.py not found",
            fix="Create backend/tauri_entry.py as the PyInstaller entry point",
            layer=layer,
        ))
        return results

    content = read_text(entry_path)

    if "--noreload" in content:
        results.append(Result(
            Result.PASS, "tauri_entry.py uses --noreload (required for PyInstaller)",
            layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "tauri_entry.py missing --noreload flag",
            fix="Add --noreload to the runserver command (Django reloader breaks in PyInstaller)",
            layer=layer,
        ))

    if "BACKEND_PORT" in content:
        results.append(Result(
            Result.PASS, "tauri_entry.py reads BACKEND_PORT env var", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "tauri_entry.py doesn't read BACKEND_PORT",
            fix="Read port from os.environ.get('BACKEND_PORT', '8000')",
            layer=layer,
        ))

    if "migrate" in content:
        results.append(Result(
            Result.PASS, "tauri_entry.py runs migrations on startup", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "tauri_entry.py doesn't appear to run migrations",
            fix="Add execute_from_command_line(['manage.py', 'migrate', '--noinput'])",
            layer=layer,
        ))

    return results


# ---------------------------------------------------------------------------
# React / TypeScript checks
# ---------------------------------------------------------------------------

def check_tauri_ts(root: Path) -> list[Result]:
    results = []
    layer = "react"

    tauri_ts = find_file(root, [
        "frontend/src/utils/tauri.ts",
        "frontend/src/utils/tauri.tsx",
        "src/utils/tauri.ts",
        "src/utils/tauri.tsx",
    ])

    if tauri_ts is None:
        results.append(Result(
            Result.FAIL, "Tauri utility file (utils/tauri.ts) not found",
            fix="Create frontend/src/utils/tauri.ts with isTauriApp() and port management",
            layer=layer,
        ))
        return results

    content = read_text(tauri_ts)

    if "isTauriApp" in content:
        results.append(Result(Result.PASS, "isTauriApp() utility defined", layer=layer))
    else:
        results.append(Result(
            Result.FAIL, "isTauriApp() not found in tauri.ts",
            fix="Add isTauriApp() checking __TAURI_INTERNALS__ or __TAURI__",
            layer=layer,
        ))

    if "__TAURI_INTERNALS__" in content or "__TAURI__" in content:
        results.append(Result(
            Result.PASS, "Tauri detection checks window globals", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "Tauri detection may not check the correct window globals",
            fix='Check "__TAURI_INTERNALS__" in window (Tauri v2) or "__TAURI__" (v1)',
            layer=layer,
        ))

    if "setTauriBackendPort" in content and "getTauriBackendPort" in content:
        results.append(Result(
            Result.PASS, "Port getter/setter functions defined", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, "Missing setTauriBackendPort/getTauriBackendPort",
            fix="Add port management functions for dynamic backend port",
            layer=layer,
        ))

    return results


def check_static_tauri_imports(root: Path) -> list[Result]:
    results = []
    layer = "react"

    src_dirs = [root / "frontend" / "src", root / "src"]
    ts_files: list[Path] = []
    for src_dir in src_dirs:
        if src_dir.is_dir():
            ts_files.extend(find_files_by_glob(src_dir, "**/*.ts"))
            ts_files.extend(find_files_by_glob(src_dir, "**/*.tsx"))

    if not ts_files:
        results.append(Result(
            Result.SKIP, "No TypeScript files found to check", layer=layer,
        ))
        return results

    static_import_pattern = re.compile(
        r'^\s*import\s+(?!type\b)[^;"\']*?from\s+["\']@tauri-apps/', re.MULTILINE
    )

    # The opener plugin (v2) exports openUrl, openPath and revealItemInDir.
    wrong_opener = re.compile(
        r'\{[^}]*\bopen\b[^}]*\}\s*(?:=\s*await\s+import\(|from\s+)["\']@tauri-apps/plugin-opener'
    )
    for f in ts_files:
        if wrong_opener.search(read_text(f)):
            results.append(Result(
                Result.FAIL, f"{f.relative_to(root).as_posix()} uses 'open', which plugin-opener does not export",
                fix="Use openUrl for URLs and openPath for files",
                layer=layer,
            ))

    bad_files = []
    for f in ts_files:
        content = read_text(f)
        matches = static_import_pattern.findall(content)
        if matches:
            rel = f.relative_to(root).as_posix() if f.is_relative_to(root) else f.as_posix()
            bad_files.append(rel)

    if bad_files:
        file_list = ", ".join(bad_files[:5])
        suffix = f" (+{len(bad_files) - 5} more)" if len(bad_files) > 5 else ""
        results.append(Result(
            Result.WARN,
            f"Static @tauri-apps imports found in: {file_list}{suffix}",
            fix="Use dynamic imports: await import('@tauri-apps/...') behind isTauriApp() guard",
            layer=layer,
        ))
    else:
        results.append(Result(
            Result.PASS, "No static @tauri-apps imports found (all dynamic)", layer=layer,
        ))

    return results


def check_session_token(root: Path) -> list[Result]:
    results = []
    layer = "react"

    api_candidates = [
        "frontend/src/services/api-tauri.ts",
        "frontend/src/services/api.ts",
        "src/services/api-tauri.ts",
        "src/services/api.ts",
    ]

    found = False
    for candidate in api_candidates:
        p = root / candidate
        if p.exists():
            content = read_text(p)
            found = True

            if "session_token" in content.lower() or "SESSION_TOKEN" in content:
                results.append(Result(
                    Result.PASS, f"Session token management in {candidate}", layer=layer,
                ))
            else:
                results.append(Result(
                    Result.WARN, f"No session token management found in {candidate}",
                    fix="Add getSessionToken/setSessionToken/clearSessionToken using localStorage",
                    layer=layer,
                ))

            if "Authorization" in content and "Session" in content:
                results.append(Result(
                    Result.PASS, "Axios interceptor sends Authorization: Session header",
                    layer=layer,
                ))
            else:
                results.append(Result(
                    Result.WARN, "Authorization: Session header not found in API client",
                    fix="Add axios request interceptor that sets Authorization: Session <token>",
                    layer=layer,
                ))
            break

    if not found:
        results.append(Result(
            Result.FAIL, "API service file not found (api-tauri.ts or api.ts)",
            fix="Create frontend/src/services/api-tauri.ts with session token and dynamic URL",
            layer=layer,
        ))

    return results


def check_loading_screen(root: Path) -> list[Result]:
    results = []
    layer = "react"

    ls_candidates = [
        "frontend/src/components/LoadingScreen.tsx",
        "frontend/src/components/LoadingScreen.jsx",
        "src/components/LoadingScreen.tsx",
        "src/components/LoadingScreen.jsx",
    ]
    ls_path = find_file(root, ls_candidates)

    if ls_path is None:
        results.append(Result(
            Result.FAIL, "LoadingScreen component not found",
            fix="Create frontend/src/components/LoadingScreen.tsx (run scaffold.py)",
            layer=layer,
        ))
        return results

    content = read_text(ls_path)

    if "backend-ready" in content:
        results.append(Result(
            Result.PASS, "LoadingScreen listens for backend-ready event", layer=layer,
        ))
    else:
        results.append(Result(
            Result.FAIL, 'LoadingScreen missing "backend-ready" event listener',
            fix='Listen for "backend-ready" Tauri event to receive the backend port',
            layer=layer,
        ))

    if "backend_status" in content or "backend_port" in content or "/api/health" in content:
        results.append(Result(
            Result.PASS, "LoadingScreen has a fallback for a missed event", layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN, "LoadingScreen may lack a fallback for a missed event",
            fix="Poll a Rust command that returns the chosen port and the startup error",
            layer=layer,
        ))

    return results


def check_update_system(root: Path) -> list[Result]:
    results = []

    service_path = find_file(root, [
        "backend/api/services/update_service.py",
        "backend/api/update_service.py",
        "api/services/update_service.py",
        "api/update_service.py",
    ])

    if service_path is None:
        results.append(Result(
            Result.WARN,
            "Optional filesystem update service not found (ok if using Tauri's built-in updater or no self-updater; confirm with user)",
            fix="Create backend/api/services/update_service.py if using folder-based LAN updates, or use tauri-plugin-updater",
            layer="django",
        ))
    else:
        service = read_text(service_path)
        results.append(Result(Result.PASS, f"Update service exists: {service_path.relative_to(root)}", layer="django"))

        service_patterns = [
            ("UpdateInfo", "UpdateInfo dataclass/result object present", "Return structured availability/current/latest/installer/source/error data"),
            ("check_for_update", "check_for_update() implemented", "Implement directory scanning and version comparison"),
            ("get_update_source_path", "configurable update source getter present", "Read update path from config/settings/env instead of hardcoding it"),
            ("set_update_source_path", "configurable update source setter present", "Persist update_source_path to the app config from an authenticated settings endpoint"),
            ("update_source_path", "update_source_path config key used", "Use settings.update_source_path as the canonical app-config key"),
            ("APP_UPDATE_SOURCE_PATH", "APP_UPDATE_SOURCE_PATH env override supported", "Allow ops/dev overrides via APP_UPDATE_SOURCE_PATH"),
            ("APP_UPDATE_INSTALLER_PATTERNS", "installer filename patterns are configurable", "Allow app-specific installer filename regexes with semantic-version capture groups"),
            ("start_update_installer", "installer launch helper present", "Launch only validated installers from the configured update source path"),
            ("relative_to", "installer path is constrained to update source directory", "Validate installer paths are inside the configured update source directory before launching"),
        ]
        for needle, ok_message, fix in service_patterns:
            if needle in service:
                results.append(Result(Result.PASS, ok_message, layer="django"))
            else:
                results.append(Result(Result.FAIL, ok_message.replace("present", "missing").replace("implemented", "missing").replace("used", "missing").replace("supported", "missing"), fix=fix, layer="django"))

        if re.search(r"\(\\d\+\).*\(\\d\+\).*\(\\d\+\)", service) or "_version_tuple" in service:
            results.append(Result(Result.PASS, "semantic version extraction/comparison present", layer="django"))
        else:
            results.append(Result(
                Result.FAIL,
                "semantic version extraction/comparison not found",
                fix="Extract X.Y.Z from installer filenames and compare as integer tuples",
                layer="django",
            ))

    views_path = find_file(root, [
        "backend/api/views/updates.py",
        "backend/api/updates.py",
        "api/views/updates.py",
        "api/updates.py",
    ])

    if views_path is None:
        results.append(Result(
            Result.WARN,
            "Optional update API views not found (ok if using Tauri's built-in updater or no custom update endpoints; confirm with user)",
            fix="Create backend/api/views/updates.py if using folder-based LAN updates",
            layer="django",
        ))
    else:
        views = read_text(views_path)
        results.append(Result(Result.PASS, f"Update API views exist: {views_path.relative_to(root)}", layer="django"))
        view_patterns = [
            ("check_update", "update check endpoint view present", "Expose GET /api/updates/check/"),
            ("update_settings", "update settings endpoint view present", "Expose authenticated GET/PATCH /api/updates/settings/ for update_source_path"),
            ("install_update", "install update endpoint view present", "Expose authenticated POST /api/updates/install/"),
            ("AllowAny", "update check can run before login", "Mark check_update AllowAny if the menu should show updates before auth"),
            ("IsAuthenticated", "mutating update endpoints require authentication", "Require authentication for settings changes and installer launch"),
        ]
        for needle, ok_message, fix in view_patterns:
            if needle in views:
                results.append(Result(Result.PASS, ok_message, layer="django"))
            else:
                results.append(Result(Result.FAIL, ok_message.replace("present", "missing").replace("can", "may not").replace("require", "may not require"), fix=fix, layer="django"))

    urls_text = "\n".join(read_text(p) for p in root.glob("**/urls.py"))
    if "updates/check" in urls_text and "updates/install" in urls_text:
        results.append(Result(Result.PASS, "Django URLs wire update check/install endpoints", layer="django"))
    else:
        results.append(Result(
            Result.WARN,
            "Django URLs may not wire update endpoints",
            fix='Add paths such as path("api/updates/check/", check_update), path("api/updates/settings/", update_settings), path("api/updates/install/", install_update)',
            layer="django",
        ))

    update_service_ts = find_file(root, [
        "frontend/src/services/update-service.ts",
        "frontend/src/services/updateService.ts",
        "src/services/update-service.ts",
        "src/services/updateService.ts",
    ])

    if update_service_ts is None:
        results.append(Result(
            Result.WARN,
            "Optional React update service not found (ok if using Tauri's built-in updater or no custom update UI; confirm with user)",
            fix="Create frontend/src/services/update-service.ts if using folder-based LAN updates",
            layer="react",
        ))
    else:
        update_ts = read_text(update_service_ts)
        results.append(Result(Result.PASS, f"React update service exists: {update_service_ts.relative_to(root)}", layer="react"))
        frontend_patterns = [
            ("checkForUpdate", "frontend checkForUpdate() helper present", "Add a helper calling /api/updates/check/"),
            ("installUpdate", "frontend installUpdate() helper present", "Add a helper calling /api/updates/install/"),
            ("getUpdateSettings", "frontend getUpdateSettings() helper present", "Add a helper reading /api/updates/settings/"),
            ("saveUpdateSettings", "frontend saveUpdateSettings() helper present", "Add a helper saving update_source_path"),
            ("update_source_path", "frontend transports update_source_path", "Use update_source_path as the canonical payload key"),
        ]
        for needle, ok_message, fix in frontend_patterns:
            if needle in update_ts:
                results.append(Result(Result.PASS, ok_message, layer="react"))
            else:
                results.append(Result(Result.FAIL, ok_message.replace("present", "missing").replace("transports", "does not transport"), fix=fix, layer="react"))

    update_button = find_file(root, [
        "frontend/src/components/UpdateButton.tsx",
        "frontend/src/components/UpdateButton.jsx",
        "src/components/UpdateButton.tsx",
        "src/components/UpdateButton.jsx",
    ])
    if update_button:
        results.append(Result(Result.PASS, "Update UI component exists", layer="react"))
    else:
        results.append(Result(
            Result.WARN,
            "No UpdateButton component found",
            fix="Wire the update service into a menu/button whose label changes between Check update and Install update",
            layer="react",
        ))

    env_text = "\n".join(read_text(p) for p in [root / ".env.example", root / "frontend" / ".env.example"])
    if "APP_UPDATE_SOURCE_PATH" in env_text:
        results.append(Result(Result.PASS, "APP_UPDATE_SOURCE_PATH documented in env example", layer="environment"))
    else:
        results.append(Result(
            Result.WARN,
            "APP_UPDATE_SOURCE_PATH not documented in env example",
            fix="Document APP_UPDATE_SOURCE_PATH in .env.example for local/network update-source configuration",
            layer="environment",
        ))

    return results


# ---------------------------------------------------------------------------
# Cross-layer consistency checks
# ---------------------------------------------------------------------------

def check_port_consistency(root: Path) -> list[Result]:
    results = []
    layer = "cross-layer"

    # Check tauri.conf.json devUrl vs Vite config
    conf_path = find_file(root, [
        "frontend/src-tauri/tauri.conf.json",
        "src-tauri/tauri.conf.json",
    ])
    vite_path = find_file(root, [
        "frontend/vite.config.ts",
        "frontend/vite.config.js",
        "vite.config.ts",
        "vite.config.js",
    ])

    if conf_path and vite_path:
        try:
            conf = json.loads(read_text(conf_path))
            dev_url = conf.get("build", {}).get("devUrl", "")
            dev_port_match = re.search(r":(\d+)", dev_url)

            vite_content = read_text(vite_path)
            vite_port_match = re.search(r"port\s*:\s*(\d+)", vite_content)

            if dev_port_match and vite_port_match:
                tauri_port = dev_port_match.group(1)
                vite_port = vite_port_match.group(1)
                if tauri_port == vite_port:
                    results.append(Result(
                        Result.PASS,
                        f"tauri.conf.json devUrl port ({tauri_port}) matches Vite config",
                        layer=layer,
                    ))
                else:
                    results.append(Result(
                        Result.FAIL,
                        f"Port mismatch: tauri.conf.json devUrl uses {tauri_port}, Vite uses {vite_port}",
                        fix=f"Align devUrl port with Vite server port",
                        layer=layer,
                    ))
        except (json.JSONDecodeError, AttributeError):
            pass

    return results


# ---------------------------------------------------------------------------
# Environment checks
# ---------------------------------------------------------------------------

def check_env_files(root: Path) -> list[Result]:
    results = []
    layer = "environment"

    env_files = [
        root / ".env",
        root / ".env.example",
        root / "frontend" / ".env",
        root / "frontend" / ".env.example",
    ]

    any_env = False
    has_signing_key = False
    has_updater_pat = False

    for env_file in env_files:
        if env_file.exists():
            any_env = True
            content = read_text(env_file)
            if "TAURI_SIGNING_PRIVATE_KEY" in content:
                has_signing_key = True
            if "GITHUB_PAT_UPDATER" in content:
                has_updater_pat = True

    if not any_env:
        results.append(Result(
            Result.WARN, "No .env or .env.example file found",
            fix="Create a .env.example documenting TAURI_SIGNING_PRIVATE_KEY and other vars",
            layer=layer,
        ))
        return results

    # Only warn about PAT if updater is configured
    conf_path = find_file(root, [
        "frontend/src-tauri/tauri.conf.json",
        "src-tauri/tauri.conf.json",
    ])
    has_updater = False
    if conf_path:
        try:
            conf = json.loads(read_text(conf_path))
            has_updater = bool(conf.get("plugins", {}).get("updater", {}))
        except (json.JSONDecodeError, AttributeError):
            pass

    if has_updater and has_signing_key:
        results.append(Result(
            Result.PASS, "TAURI_SIGNING_PRIVATE_KEY documented in env", layer=layer,
        ))
    elif has_updater:
        results.append(Result(
            Result.WARN, "TAURI_SIGNING_PRIVATE_KEY not found in any env file",
            fix="Add TAURI_SIGNING_PRIVATE_KEY to .env.example (required for signed builds)",
            layer=layer,
        ))

    if has_updater and not has_updater_pat:
        results.append(Result(
            Result.WARN, "Updater configured but GITHUB_PAT_UPDATER not in env",
            fix="Add GITHUB_PAT_UPDATER to .env (required for private repo updates)",
            layer=layer,
        ))
    elif has_updater and has_updater_pat:
        results.append(Result(
            Result.PASS, "GITHUB_PAT_UPDATER documented for updater", layer=layer,
        ))

    return results


# ---------------------------------------------------------------------------
# Local runner checks
# ---------------------------------------------------------------------------

def check_start_script(root: Path) -> list[Result]:
    results = []
    layer = "development"

    script = root / "scripts" / "start.sh"
    if not script.exists():
        results.append(Result(
            Result.WARN,
            "Optional scripts/start.sh not found (ok if the project uses another dev runner or Windows PowerShell scripts; confirm with user)",
            fix="Create scripts/start.sh if using the POSIX combined dev runner, or use the project's existing dev runner",
            layer=layer,
        ))
        return results

    content = read_text(script)

    if os.name == "nt":
        results.append(Result(Result.SKIP, "POSIX executable bit check skipped on Windows for scripts/start.sh", layer=layer))
    elif script.stat().st_mode & 0o111:
        results.append(Result(Result.PASS, "scripts/start.sh is executable", layer=layer))
    else:
        results.append(Result(
            Result.WARN,
            "scripts/start.sh is not executable",
            fix="Run chmod +x scripts/start.sh on POSIX hosts",
            layer=layer,
        ))

    required_patterns = [
        ("uv", "scripts/start.sh uses uv for backend commands", "Confirm backend package manager (uv, poetry, or venv) with user"),
        ("bun", "scripts/start.sh uses bun for frontend commands", "Confirm frontend package manager (bun, npm, pnpm, or yarn) with user"),
        ("manage.py migrate", "scripts/start.sh runs Django migrations", "Run Django migrations before starting the backend"),
        ("manage.py runserver", "scripts/start.sh starts the Django backend", "Start Django runserver in dev mode"),
        ("bun run dev", "scripts/start.sh starts the React/Vite frontend", "Start the frontend dev server (bun/npm/pnpm run dev)"),
        ("VITE_API_BASE_URL", "scripts/start.sh exports/provides VITE_API_BASE_URL", "Set VITE_API_BASE_URL to the Django /api base URL unless already set"),
        ("trap cleanup EXIT INT TERM", "scripts/start.sh traps EXIT/INT/TERM for cleanup", "Trap EXIT, INT, and TERM and kill child processes"),
        ("kill", "scripts/start.sh stops child processes", "Track backend/frontend PIDs and kill them in cleanup()"),
    ]

    for needle, ok_message, fix in required_patterns:
        if needle in content:
            results.append(Result(Result.PASS, ok_message, layer=layer))
        else:
            results.append(Result(Result.WARN, ok_message.replace("uses", "missing").replace("runs", "missing").replace("starts", "missing"), fix=fix, layer=layer))

    if "seed_demo" in content or "manage.py help" in content:
        results.append(Result(
            Result.PASS,
            "scripts/start.sh handles optional demo/seed command discovery",
            layer=layer,
        ))
    else:
        results.append(Result(
            Result.WARN,
            "scripts/start.sh does not handle optional demo/seed commands",
            fix="If the project has demo data, run a clearly named seed command conditionally (for example manage.py help seed_demo)",
            layer=layer,
        ))

    return results



# ---------------------------------------------------------------------------
# Release automation checks
# ---------------------------------------------------------------------------

def check_release_automation(root: Path) -> list[Result]:
    results = []
    layer = "release"

    workflow = root / ".github" / "workflows" / "release.yml"
    if not workflow.exists():
        results.append(Result(
            Result.WARN,
            "Optional GitHub release workflow (.github/workflows/release.yml) not found (ok if using another forge or manual releases; confirm with user)",
            fix="Create .github/workflows/release.yml for GitHub releases, or use your forge's CI workflow",
            layer=layer,
        ))
    else:
        workflow_text = read_text(workflow)
        results.append(Result(Result.PASS, ".github/workflows/release.yml exists", layer=layer))

        workflow_patterns = [
            ("push:", "release workflow has a push trigger", "Add an on.push.tags trigger for v* tags"),
            ("tags:", "release workflow declares tag filtering", "Add tags: ['v*'] under on.push"),
            ("v*", "release workflow listens for v* tags", "Configure the workflow to run for v* tags"),
            ("workflow_dispatch", "release workflow supports manual dispatch", "Add workflow_dispatch with a version input"),
            ("dev/RELEASES/RELEASE_${VERSION}.md", "release workflow uses dev/RELEASES release notes", "Confirm release notes path with user"),
            ("scripts/build-backend.ps1", "release workflow builds the Python backend bundle", "Run backend build script before Tauri build"),
            ("bunx tauri build", "release workflow builds the Tauri desktop app", "Run the project's Tauri build command (bunx/npx/pnpm tauri build)"),
            ("softprops/action-gh-release", "release workflow publishes a GitHub Release", "Use softprops/action-gh-release or an equivalent release publishing action"),
            ("GITHUB_TOKEN", "release workflow uses GITHUB_TOKEN for publishing", "Pass secrets.GITHUB_TOKEN to the release publishing step"),
        ]
        for needle, ok_message, fix in workflow_patterns:
            if needle in workflow_text:
                results.append(Result(Result.PASS, ok_message, layer=layer))
            else:
                results.append(Result(Result.WARN, ok_message.replace("has", "missing").replace("uses", "missing").replace("builds", "missing").replace("publishes", "missing"), fix=fix, layer=layer))

        if "Release-docs" in workflow_text:
            results.append(Result(
                Result.WARN,
                "release workflow references Release-docs path",
                fix="Confirm whether this project still uses Release-docs or should migrate to dev/RELEASES or another notes path",
                layer=layer,
            ))

    release_script = root / "scripts" / "release.sh"
    if not release_script.exists():
        results.append(Result(
            Result.WARN,
            "Optional release helper script (scripts/release.sh) not found (confirm release workflow with user)",
            fix="Create scripts/release.sh if using tag-triggered template releases",
            layer=layer,
        ))
    else:
        script_text = read_text(release_script)
        results.append(Result(Result.PASS, "scripts/release.sh exists", layer=layer))

        if os.name == "nt":
            results.append(Result(Result.SKIP, "POSIX executable bit check skipped on Windows for scripts/release.sh", layer=layer))
        elif release_script.stat().st_mode & 0o111:
            results.append(Result(Result.PASS, "scripts/release.sh is executable", layer=layer))
        else:
            results.append(Result(
                Result.WARN,
                "scripts/release.sh is not executable",
                fix="Run chmod +x scripts/release.sh on POSIX hosts",
                layer=layer,
            ))

        script_patterns = [
            ("frontend/src-tauri/tauri.conf.json", "release script updates Tauri app version", "Update frontend/src-tauri/tauri.conf.json during releases"),
            ("frontend/package.json", "release script updates frontend package version", "Update frontend/package.json during releases"),
            ("frontend/src-tauri/Cargo.toml", "release script updates Cargo package version", "Update frontend/src-tauri/Cargo.toml during releases"),
            ("backend/pyproject.toml", "release script updates Python package version", "Update backend/pyproject.toml during releases"),
            ("uv lock", "release script can regenerate uv.lock", "Regenerate lockfile for the project's Python package manager"),
            ("cargo update", "release script can regenerate Cargo.lock", "Regenerate frontend/src-tauri/Cargo.lock when cargo is available"),
            ("dev/RELEASES", "release script uses dev/RELEASES release notes", "Confirm release notes path with user"),
            ("git tag -a", "release script creates annotated tags", "Create annotated vX.X.X tags so the workflow can use tag notes as fallback release notes"),
            ("git push origin", "release script pushes the release tag", "Push the vX.X.X tag to origin to trigger CI"),
        ]
        for needle, ok_message, fix in script_patterns:
            if needle in script_text:
                results.append(Result(Result.PASS, ok_message, layer=layer))
            else:
                results.append(Result(Result.WARN, ok_message.replace("updates", "missing").replace("uses", "missing").replace("creates", "missing").replace("pushes", "missing"), fix=fix, layer=layer))

        if "Release-docs" in script_text:
            results.append(Result(
                Result.WARN,
                "release script references Release-docs path",
                fix="Confirm whether this project still uses Release-docs or should migrate to dev/RELEASES or another notes path",
                layer=layer,
            ))

    releases_dir = root / "dev" / "RELEASES"
    if releases_dir.is_dir():
        results.append(Result(Result.PASS, "dev/RELEASES directory exists", layer=layer))
    else:
        results.append(Result(
            Result.WARN,
            "Optional dev/RELEASES release-notes directory not found (ok if release notes live elsewhere; confirm with user)",
            fix="Create dev/RELEASES/ if using the template release-notes path",
            layer=layer,
        ))

    return results

# ---------------------------------------------------------------------------
# Runner
# ---------------------------------------------------------------------------

ALL_CHECKS = [
    ("Tauri Configuration", check_tauri_conf),
    ("Cargo Dependencies", check_cargo_toml),
    ("Build Script", check_build_rs),
    ("Rust Entry Point", check_lib_rs),
    ("Django Authentication", check_django_auth),
    ("Django Settings", check_django_settings),
    ("Health Endpoint", check_health_endpoint),
    ("Tauri Entry Point", check_tauri_entry),
    ("Tauri Utilities (TS)", check_tauri_ts),
    ("Static Import Check", check_static_tauri_imports),
    ("Session Token Management", check_session_token),
    ("Loading Screen", check_loading_screen),
    ("Filesystem Update System", check_update_system),
    ("Port Consistency", check_port_consistency),
    ("Environment Files", check_env_files),
    ("Start Script", check_start_script),
    ("Release Automation", check_release_automation),
]

COLORS = {
    Result.PASS: "\033[32m",  # green
    Result.FAIL: "\033[31m",  # red
    Result.WARN: "\033[33m",  # yellow
    Result.SKIP: "\033[36m",  # cyan
}
RESET = "\033[0m"


def format_text(all_results: list[tuple[str, list[Result]]], fix_suggestions: bool) -> str:
    lines = []
    for section, results in all_results:
        lines.append(f"\n{'='*60}")
        lines.append(f"  {section}")
        lines.append(f"{'='*60}")
        for r in results:
            color = COLORS.get(r.status, "") if sys.stdout.isatty() else ""
            reset = RESET if color else ""
            lines.append(f"  {color}[{r.status:4s}]{reset} {r.message}")
            if fix_suggestions and r.fix:
                lines.append(f"         Fix: {r.fix}")
    return "\n".join(lines)


def format_json(all_results: list[tuple[str, list[Result]]]) -> str:
    output = {}
    for section, results in all_results:
        output[section] = [r.to_dict() for r in results]
    return json.dumps(output, indent=2)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate Tauri + Django + React project setup"
    )
    parser.add_argument(
        "--project-root", required=True, type=Path,
        help="Path to the project root directory",
    )
    parser.add_argument(
        "--format", choices=["text", "json"], default="text",
        help="Output format (default: text)",
    )
    parser.add_argument(
        "--fix-suggestions", action="store_true",
        help="Include fix suggestions for failures and warnings",
    )
    args = parser.parse_args()

    project_root = args.project_root.resolve()
    if not project_root.is_dir():
        print(f"Error: project root does not exist: {project_root}", file=sys.stderr)
        return 2

    all_results: list[tuple[str, list[Result]]] = []
    for section_name, check_fn in ALL_CHECKS:
        results = check_fn(project_root)
        all_results.append((section_name, results))

    if args.format == "json":
        print(format_json(all_results))
    else:
        print(format_text(all_results, args.fix_suggestions))

        # Summary
        total = sum(len(r) for _, r in all_results)
        passed = sum(1 for _, rs in all_results for r in rs if r.status == Result.PASS)
        failed = sum(1 for _, rs in all_results for r in rs if r.status == Result.FAIL)
        warned = sum(1 for _, rs in all_results for r in rs if r.status == Result.WARN)
        skipped = sum(1 for _, rs in all_results for r in rs if r.status == Result.SKIP)

        print(f"\n{'='*60}")
        print(f"  Summary: {passed} passed, {failed} failed, {warned} warnings, {skipped} skipped ({total} total)")
        print(f"{'='*60}\n")

    has_failures = any(
        r.status == Result.FAIL for _, rs in all_results for r in rs
    )
    return 1 if has_failures else 0


if __name__ == "__main__":
    sys.exit(main())
