#!/usr/bin/env python3
"""
Scaffold Tauri + Django + React integration files for a new project.

Generates all cross-layer boilerplate: Rust backend lifecycle, Django hybrid auth,
React Tauri detection, build scripts, configuration files, mandatory scripts/start.sh,
and mandatory GitHub release workflow/script automation.

Usage:
    python3 scaffold.py --project-root /path/to/project --app-name "My App" --app-id com.example.myapp
    python3 scaffold.py --project-root /path/to/project --app-name "My App" --app-id com.example.myapp --dry-run
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path
from textwrap import dedent


# ---------------------------------------------------------------------------
# Template registry: (relative_path, template_function)
# ---------------------------------------------------------------------------

def get_templates(ctx: dict) -> list[tuple[str, str]]:
    """Return list of (relative_path, content) tuples for all integration files."""
    return [
        ("frontend/src-tauri/src/lib.rs", _tmpl_lib_rs(ctx)),
        ("frontend/src-tauri/src/main.rs", _tmpl_main_rs(ctx)),
        ("frontend/src-tauri/resources/python-backend/.gitkeep", ""),
        ("frontend/src-tauri/build.rs", _tmpl_build_rs(ctx)),
        ("frontend/src-tauri/Cargo.toml", _tmpl_cargo_toml(ctx)),
        ("frontend/src-tauri/tauri.conf.json", _tmpl_tauri_conf(ctx)),
        ("frontend/src-tauri/capabilities/default.json", _tmpl_capabilities(ctx)),
        ("backend/tauri_entry.py", _tmpl_tauri_entry(ctx)),
        ("backend/api/authentication.py", _tmpl_authentication(ctx)),
        ("backend/api/views/__init__.py", ""),
        ("backend/api/views/health.py", _tmpl_health_view(ctx)),
        ("backend/api/services/__init__.py", ""),
        ("backend/api/services/update_service.py", _tmpl_update_service_py(ctx)),
        ("backend/api/views/updates.py", _tmpl_update_views_py(ctx)),
        ("backend/pyinstaller.spec", _tmpl_pyinstaller_spec(ctx)),
        ("frontend/src/utils/tauri.ts", _tmpl_tauri_ts(ctx)),
        ("frontend/src/services/api-tauri.ts", _tmpl_api_tauri_ts(ctx)),
        ("frontend/src/services/update-service.ts", _tmpl_update_service_ts(ctx)),
        ("frontend/src/components/LoadingScreen.tsx", _tmpl_loading_screen(ctx)),
        ("frontend/src/components/UpdateButton.tsx", _tmpl_update_button_tsx(ctx)),
        ("scripts/build-backend.sh", _tmpl_build_backend_sh(ctx)),
        ("scripts/build-backend.ps1", _tmpl_build_backend_ps1(ctx)),
        ("scripts/release.sh", _tmpl_release_sh(ctx)),
        (".github/workflows/release.yml", _tmpl_release_workflow_yml(ctx)),
        ("dev/RELEASES/.gitkeep", _tmpl_release_gitkeep(ctx)),
        ("scripts/start.sh", _tmpl_start_sh(ctx)),
        ("scripts/start.ps1", _tmpl_start_ps1(ctx)),
        (".env.example", _tmpl_env_example(ctx)),
    ]


# ---------------------------------------------------------------------------
# Tauri / Rust templates
# ---------------------------------------------------------------------------

def _tmpl_main_rs(ctx: dict) -> str:
    return dedent(f"""\
        // Without this, a release build on Windows opens a console window.
        #![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

        fn main() {{
            {ctx["crate_name"]}_lib::run();
        }}
    """)


def _tmpl_lib_rs(ctx: dict) -> str:
    return dedent(r"""
        use std::net::TcpListener;
        use std::path::{Path, PathBuf};
        use std::process::{Child, Command};
        use std::sync::Mutex;
        use std::time::Duration;

        use serde::Serialize;
        use serde_json::json;
        use tauri::{AppHandle, Emitter, Manager, State};

        const DEFAULT_BACKEND_PORT: u16 = __PORT_START__;
        const MAX_PORT_OFFSET: u16 = __PORT_OFFSET__;
        const HEALTH_CHECK_MAX_RETRIES: u32 = 60;
        const HEALTH_CHECK_INTERVAL_MS: u64 = 500;

        type BackendChild = Mutex<Option<Child>>;

        /// Last known startup result. The frontend polls it, because an event sent
        /// before its listener is registered is lost.
        #[derive(Clone, Default, Serialize)]
        struct BackendStatus {
            port: Option<u16>,
            error: Option<String>,
        }

        #[tauri::command]
        fn backend_status(status: State<'_, Mutex<BackendStatus>>) -> BackendStatus {
            status.lock().unwrap().clone()
        }

        #[tauri::command]
        fn quit_app(app: AppHandle) {
            app.exit(0);
        }

        fn report_ready(app: &AppHandle, port: u16) {
            app.state::<Mutex<BackendStatus>>().lock().unwrap().port = Some(port);
            let _ = app.emit("backend-ready", json!({ "port": port }));
        }

        fn report_error(app: &AppHandle, error: String) {
            eprintln!("Backend startup failed: {error}");
            app.state::<Mutex<BackendStatus>>().lock().unwrap().error = Some(error.clone());
            let _ = app.emit("backend-error", json!({ "error": error }));
        }

        fn find_available_port() -> Option<u16> {
            (0..=MAX_PORT_OFFSET)
                .map(|offset| DEFAULT_BACKEND_PORT + offset)
                .find(|port| TcpListener::bind(("127.0.0.1", *port)).is_ok())
        }

        /// Tauri returns `\\?\C:\...` paths on Windows, which Python cannot handle.
        fn without_verbatim_prefix(path: PathBuf) -> PathBuf {
            match path.to_string_lossy().strip_prefix(r"\\?\") {
                Some(stripped) => PathBuf::from(stripped),
                None => path,
            }
        }

        fn packaged_backend(app: &AppHandle) -> Result<Command, String> {
            let resource_dir = app
                .path()
                .resource_dir()
                .map_err(|e| format!("Failed to get resource dir: {e}"))?;
            let backend_dir = without_verbatim_prefix(resource_dir.join("python-backend"));
            let executable =
                backend_dir.join(format!("tauri_entry{}", std::env::consts::EXE_SUFFIX));
            if !executable.is_file() {
                return Err(format!(
                    "Bundled backend not found at {}. Run scripts/build-backend before packaging.",
                    executable.display()
                ));
            }
            let mut cmd = Command::new(executable);
            cmd.current_dir(backend_dir);
            Ok(cmd)
        }

        /// Debug builds run the source tree. The virtual environment's Python is started
        /// directly, because killing `uv run` would leave its Python child running.
        fn dev_backend() -> Result<Command, String> {
            let backend_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../backend");
            let python = backend_dir.join(if cfg!(windows) {
                ".venv/Scripts/python.exe"
            } else {
                ".venv/bin/python"
            });
            if !python.is_file() {
                return Err(format!("{} not found. Run `uv sync` in backend/.", python.display()));
            }
            let mut cmd = Command::new(python);
            cmd.arg("tauri_entry.py").current_dir(backend_dir);
            Ok(cmd)
        }

        fn spawn_backend(app: &AppHandle, port: u16) -> Result<Child, String> {
            let mut cmd = if cfg!(debug_assertions) {
                dev_backend()?
            } else {
                packaged_backend(app)?
            };

            let app_data = app
                .path()
                .app_data_dir()
                .map(without_verbatim_prefix)
                .map_err(|e| format!("App data dir: {e}"))?;
            std::fs::create_dir_all(&app_data).map_err(|e| format!("Create app data dir: {e}"))?;

            let version = app.package_info().version.to_string();
            cmd.env("BACKEND_PORT", port.to_string())
                .env("DJANGO_DATABASE_PATH", app_data.join("db.sqlite3"))
                .env("TAURI_APP_DATA_DIR", &app_data)
                .env("TAURI_APP_VERSION", &version)
                .env("APP_VERSION", &version);

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
            }

            cmd.spawn().map_err(|e| format!("Failed to spawn backend: {e}"))
        }

        fn backend_exit_status(app: &AppHandle) -> Option<String> {
            let state = app.state::<BackendChild>();
            let mut guard = state.lock().unwrap();
            let status = guard.as_mut()?.try_wait().ok()??;
            Some(status.to_string())
        }

        fn poll_health(app: &AppHandle, port: u16) -> Result<(), String> {
            let client = reqwest::blocking::Client::builder()
                .timeout(Duration::from_secs(2))
                .build()
                .map_err(|e| format!("HTTP client: {e}"))?;
            let url = format!("http://127.0.0.1:{port}/api/health/");

            for _attempt in 0..HEALTH_CHECK_MAX_RETRIES {
                if let Some(status) = backend_exit_status(app) {
                    return Err(format!("Backend stopped during startup ({status})"));
                }
                if matches!(client.get(&url).send(), Ok(resp) if resp.status().is_success()) {
                    return Ok(());
                }
                std::thread::sleep(Duration::from_millis(HEALTH_CHECK_INTERVAL_MS));
            }
            Err(format!("Backend did not become healthy after {HEALTH_CHECK_MAX_RETRIES} attempts"))
        }

        fn start_backend(app: &AppHandle) -> Result<u16, String> {
            let port = find_available_port().ok_or("No available port")?;
            let child = spawn_backend(app, port)?;
            *app.state::<BackendChild>().lock().unwrap() = Some(child);
            poll_health(app, port)?;
            Ok(port)
        }

        fn kill_backend_process(app: &AppHandle) {
            let Some(mut child) = app.state::<BackendChild>().lock().unwrap().take() else {
                return;
            };
            // PyInstaller starts child processes that survive a plain kill on Windows.
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                let _ = Command::new("taskkill")
                    .args(["/F", "/T", "/PID", &child.id().to_string()])
                    .creation_flags(0x08000000)
                    .output();
            }
            #[cfg(not(target_os = "windows"))]
            let _ = child.kill();
            let _ = child.wait();
        }

        /// Closing the window hides it on Windows, so the tray is the only way back.
        #[cfg(target_os = "windows")]
        fn create_tray(app: &tauri::App) -> tauri::Result<()> {
            use tauri::menu::{Menu, MenuItem};
            use tauri::tray::TrayIconBuilder;

            let show = MenuItem::with_id(app, "show", "Open", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let mut tray = TrayIconBuilder::new()
                .menu(&Menu::with_items(app, &[&show, &quit])?)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        }

        #[cfg_attr(mobile, tauri::mobile_entry_point)]
        pub fn run() {
            tauri::Builder::default()
                .manage(BackendChild::new(None))
                .manage(Mutex::new(BackendStatus::default()))
                .plugin(tauri_plugin_opener::init())
                .invoke_handler(tauri::generate_handler![backend_status, quit_app])
                .setup(|app| {
                    #[cfg(target_os = "windows")]
                    create_tray(app)?;

                    let handle = app.handle().clone();
                    std::thread::spawn(move || match start_backend(&handle) {
                        Ok(port) => report_ready(&handle, port),
                        Err(error) => report_error(&handle, error),
                    });
                    Ok(())
                })
                .on_window_event(|_window, _event| {
                    #[cfg(target_os = "windows")]
                    if let tauri::WindowEvent::CloseRequested { api, .. } = _event {
                        api.prevent_close();
                        let _ = _window.hide();
                    }
                })
                .build(tauri::generate_context!())
                .expect("error while building tauri application")
                .run(|app, event| {
                    if let tauri::RunEvent::Exit = event {
                        kill_backend_process(app);
                    }
                });
        }
    """).lstrip("\n").replace("__PORT_START__", str(ctx["port_start"])).replace(
        "__PORT_OFFSET__", str(ctx["port_end"] - ctx["port_start"])
    )


def _tmpl_build_rs(ctx: dict) -> str:
    return dedent("""\
        use std::fs;
        use std::path::Path;

        fn load_dotenv(repo_root: &Path) {
            let env_path = repo_root.join(".env");
            println!("cargo:rerun-if-changed={}", env_path.display());
            if env_path.exists() {
                if let Ok(content) = fs::read_to_string(&env_path) {
                    for line in content.lines() {
                        let line = line.trim();
                        if line.is_empty() || line.starts_with('#') {
                            continue;
                        }
                        if let Some((key, value)) = line.split_once('=') {
                            let key = key.trim();
                            // Signing keys belong to the build, never in compiler output.
                            if key.starts_with("TAURI_SIGNING_") {
                                continue;
                            }
                            let value = value.trim().trim_matches('"');
                            println!("cargo:rustc-env={key}={value}");
                        }
                    }
                }
            }
        }

        fn sync_directory(src: &Path, dst: &Path) {
            if src.is_dir() {
                let _ = fs::create_dir_all(dst);
                if let Ok(entries) = fs::read_dir(src) {
                    for entry in entries.flatten() {
                        let src_path = entry.path();
                        let dst_path = dst.join(entry.file_name());
                        if src_path.is_dir() {
                            sync_directory(&src_path, &dst_path);
                        } else {
                            let _ = fs::copy(&src_path, &dst_path);
                        }
                    }
                }
            }
        }

        fn main() {
            let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
            let repo_root = manifest_dir
                .parent()
                .expect("frontend/")
                .parent()
                .expect("repo root");

            // Sync additional resources from repo root into src-tauri/resources/
            let resources_dir = manifest_dir.join("resources");
            let _ = fs::create_dir_all(&resources_dir);

            let templates_src = repo_root.join("templates");
            if templates_src.is_dir() {
                sync_directory(&templates_src, &resources_dir.join("templates"));
            }

            load_dotenv(repo_root);

            tauri_build::build();
        }
    """)


def _tmpl_cargo_toml(ctx: dict) -> str:
    crate_name = ctx["crate_name"]
    return dedent(f"""\
        [package]
        name = "{crate_name}"
        version = "0.1.0"
        edition = "2021"

        [lib]
        name = "{crate_name}_lib"

        [build-dependencies]
        tauri-build = {{ version = "2", features = [] }}

        [dependencies]
        tauri = {{ version = "2", features = ["tray-icon"] }}
        tauri-plugin-opener = "2"
        serde = {{ version = "1", features = ["derive"] }}
        serde_json = "1"
        reqwest = {{ version = "0.12", default-features = false, features = ["blocking"] }}

        [profile.release]
        strip = true
        lto = true
        codegen-units = 1
    """)


def _tmpl_tauri_conf(ctx: dict) -> str:
    # The backend takes the first free port, so the CSP has to allow the whole range.
    backend_origins = " ".join(
        f"http://{host}:{port}"
        for host in ("127.0.0.1", "localhost")
        for port in range(ctx["port_start"], ctx["port_end"] + 1)
    )
    # A map, because the list form installs to resources/python-backend/. A directory key keeps
    # subdirectories; a glob key would flatten them.
    resources = {"resources/python-backend/": "python-backend/"}
    if ctx["has_templates"]:
        resources["resources/templates/"] = "templates/"
    conf = {
        "$schema": "https://schema.tauri.app/config/2",
        "productName": ctx["app_name"],
        "version": "0.1.0",
        "identifier": ctx["app_id"],
        "build": {
            "frontendDist": "../dist",
            "devUrl": "http://localhost:5173",
            "beforeDevCommand": "bun run dev",
            "beforeBuildCommand": "bun run build",
        },
        "app": {
            "windows": [
                {
                    "title": ctx["app_name"],
                    "width": 1200,
                    "height": 800,
                    "minWidth": 800,
                    "minHeight": 600,
                }
            ],
            "security": {
                "csp": (
                    f"default-src 'self'; "
                    f"connect-src 'self' ipc: http://ipc.localhost "
                    f"{backend_origins}; "
                    f"img-src 'self' data: {backend_origins}; "
                    f"font-src 'self' data:; "
                    f"style-src 'self' 'unsafe-inline';"
                )
            },
        },
        "bundle": {
            "active": True,
            "icon": [
                "icons/32x32.png",
                "icons/128x128.png",
                "icons/128x128@2x.png",
                "icons/icon.icns",
                "icons/icon.ico",
            ],
            "resources": resources,
            "targets": ["nsis", "dmg", "deb", "appimage"],
        },
    }
    return json.dumps(conf, indent=2) + "\n"


def _tmpl_capabilities(ctx: dict) -> str:
    caps = {
        "$schema": "../gen/schemas/desktop-schema.json",
        "identifier": "default",
        "description": f"{ctx['app_name']} default capabilities",
        "windows": ["main"],
        "permissions": [
            "core:default",
            "opener:default",
        ],
    }
    return json.dumps(caps, indent=2) + "\n"


# ---------------------------------------------------------------------------
# Django / Python templates
# ---------------------------------------------------------------------------

def _tmpl_tauri_entry(ctx: dict) -> str:
    settings_module = ctx["settings_module"]
    return dedent(f"""\
        #!/usr/bin/env python3
        \"\"\"
        PyInstaller entry point for the Django backend when bundled inside Tauri.

        Modes:
            Default:     Serve Django with Waitress when frozen, else runserver --noreload
            --init-db:   Run migrations and optionally create a superuser (called by installer)
        \"\"\"
        import argparse
        import os
        import sys
        from pathlib import Path


        def is_frozen() -> bool:
            return getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS")


        def ensure_standard_streams(app_data_dir: Path) -> None:
            \"\"\"A windowed PyInstaller executable has no stdout, and manage.py commands write to it.\"\"\"
            if sys.stdout is not None and sys.stderr is not None:
                return
            log = (app_data_dir / "backend.log").open("a", encoding="utf-8", buffering=1)
            sys.stdout = sys.stdout or log
            sys.stderr = sys.stderr or log


        def setup_environment(db_path: Path | None = None) -> tuple[Path, Path]:
            if is_frozen():
                base_dir = Path(sys._MEIPASS)  # type: ignore[attr-defined]
            else:
                base_dir = Path(__file__).resolve().parent

            app_data_dir = Path(os.environ.get("TAURI_APP_DATA_DIR", str(base_dir / "data")))
            app_data_dir.mkdir(parents=True, exist_ok=True)

            if db_path is None:
                configured = os.environ.get("DJANGO_DATABASE_PATH")
                db_path = Path(configured) if configured else app_data_dir / "db.sqlite3"

            os.environ.setdefault("DJANGO_SETTINGS_MODULE", "{settings_module}")
            os.environ["DJANGO_DATABASE_PATH"] = str(db_path)
            os.environ.setdefault(
                "CORS_ALLOWED_ORIGINS",
                "tauri://localhost,http://tauri.localhost,https://tauri.localhost",
            )
            ensure_standard_streams(app_data_dir)

            return app_data_dir, db_path


        def run_server() -> None:
            setup_environment()

            import django

            django.setup()
            from django.core.management import execute_from_command_line

            execute_from_command_line(["manage.py", "migrate", "--noinput"])

            port = os.environ.get("BACKEND_PORT", "{ctx["port_start"]}")
            if is_frozen():
                from django.core.wsgi import get_wsgi_application
                from waitress import serve

                serve(get_wsgi_application(), host="127.0.0.1", port=int(port), threads=4)
                return
            execute_from_command_line(
                ["manage.py", "runserver", f"127.0.0.1:{{port}}", "--noreload"]
            )


        def init_database(
            db_path: Path,
            admin_user: str | None = None,
            admin_email: str | None = None,
            admin_password: str | None = None,
        ) -> int:
            setup_environment(db_path)

            import django

            django.setup()
            from django.core.management import execute_from_command_line

            execute_from_command_line(["manage.py", "migrate", "--noinput"])

            if admin_user and admin_password:
                from django.contrib.auth import get_user_model

                User = get_user_model()
                if not User.objects.filter(username=admin_user).exists():
                    User.objects.create_superuser(
                        admin_user, admin_email or "", admin_password
                    )

            return 0


        def main() -> None:
            parser = argparse.ArgumentParser(description="Tauri backend entry point")
            parser.add_argument("--init-db", action="store_true", help="Initialize database only")
            parser.add_argument("--db-path", type=Path, help="Database file path")
            parser.add_argument("--admin-user", help="Admin username for --init-db")
            parser.add_argument("--admin-email", help="Admin email for --init-db")
            parser.add_argument("--admin-password", help="Admin password for --init-db")
            parser.add_argument("--app-data-dir", type=Path, help="App data directory")
            args = parser.parse_args()

            if args.app_data_dir:
                os.environ["TAURI_APP_DATA_DIR"] = str(args.app_data_dir)

            if args.init_db:
                db_path = args.db_path or Path("db.sqlite3")
                sys.exit(
                    init_database(db_path, args.admin_user, args.admin_email, args.admin_password)
                )
            else:
                run_server()


        if __name__ == "__main__":
            main()
    """)


def _tmpl_authentication(ctx: dict) -> str:
    return dedent("""\
        \"\"\"
        Hybrid authentication for Tauri desktop + browser web deployment.

        Tauri WebView runs from tauri://localhost, making cross-origin cookies unreliable.
        This module provides header-based session auth for Tauri alongside standard cookie
        auth for browsers.
        \"\"\"
        from importlib import import_module
        from types import SimpleNamespace

        from django.conf import settings
        from django.contrib.auth import get_user
        from rest_framework import authentication
        from rest_framework.exceptions import AuthenticationFailed


        class SessionTokenAuthentication:
            \"\"\"Authenticate via Authorization: Session <session_key> header.\"\"\"

            def authenticate(self, request):
                session_key = self._extract_key(request)
                if not session_key:
                    return None

                engine = import_module(settings.SESSION_ENGINE)
                session = engine.SessionStore(session_key=session_key)
                # get_user() also rejects inactive users and sessions from before a
                # password change. Reading _auth_user_id directly would accept both.
                user = get_user(SimpleNamespace(session=session))
                if not user.is_authenticated:
                    raise AuthenticationFailed("Invalid or expired session")

                # Sliding expiration
                session.set_expiry(settings.SESSION_COOKIE_AGE)
                session.save()

                return (user, None)

            @staticmethod
            def _extract_key(request) -> str | None:
                auth_header = authentication.get_authorization_header(request)
                if not auth_header:
                    return None
                parts = auth_header.decode("utf-8").split()
                if len(parts) == 2 and parts[0].lower() == "session":
                    return parts[1]
                return None


        class HybridSessionAuthentication(authentication.SessionAuthentication):
            \"\"\"
            Try header-based session token first (Tauri), then fall back to cookie
            session (browser).
            \"\"\"

            def authenticate(self, request):
                auth_header = authentication.get_authorization_header(request)
                if auth_header:
                    parts = auth_header.decode("utf-8").split()
                    if parts and parts[0].lower() == "session":
                        token_auth = SessionTokenAuthentication()
                        return token_auth.authenticate(request)
                return super().authenticate(request)
    """)


def _tmpl_health_view(ctx: dict) -> str:
    return dedent("""\
        from rest_framework import status
        from rest_framework.decorators import api_view, permission_classes
        from rest_framework.permissions import AllowAny
        from rest_framework.response import Response


        @api_view(["GET"])
        @permission_classes([AllowAny])
        def health_check(_request):
            return Response({"status": "ok"}, status=status.HTTP_200_OK)
    """)


def _tmpl_update_service_py(ctx: dict) -> str:
    return dedent("""\
        \"\"\"
        Configurable filesystem update checker for Tauri + Django desktop builds.

        Check a configured directory for installer files named with semantic versions, compare against the current app version, and
        launch the selected installer when the user confirms from the frontend.
        \"\"\"
        from __future__ import annotations

        import json
        import os
        import re
        import subprocess
        import sys
        from dataclasses import asdict, dataclass
        from pathlib import Path

        from django.conf import settings

        APP_NAME = "__APP_NAME__"
        APP_SLUG = "__APP_SLUG__"

        DEFAULT_INSTALLER_PATTERNS = (
            # Slug artifact: my-app-1.2.3-Setup.exe
            rf"^{re.escape(APP_SLUG)}-(\\d+)\\.(\\d+)\\.(\\d+)-Setup\\.exe$",
            # Tauri/NSIS-style artifact: my-app_1.2.3_x64-setup.exe
            rf"^{re.escape(APP_SLUG)}_(\\d+)\\.(\\d+)\\.(\\d+)(?:_[A-Za-z0-9-]+)?-setup\\.exe$",
            # Product name, as Tauri writes it (My App_1.2.3_x64-setup.exe) or as GitHub
            # renames it on upload (My.App_1.2.3_x64-setup.exe).
            rf"^{'[ ._-]+'.join(re.escape(part) for part in APP_NAME.split())}[-_ ](\\d+)\\.(\\d+)\\.(\\d+)(?:[-_ ].*)?setup\\.exe$",
        )


        @dataclass(frozen=True)
        class UpdateInfo:
            available: bool
            current_version: str
            latest_version: str | None = None
            installer_path: str | None = None
            current_installer_path: str | None = None
            source_path: str | None = None
            error: str | None = None

            def to_dict(self) -> dict:
                return asdict(self)


        def _version_tuple(version: str) -> tuple[int, int, int]:
            cleaned = str(version or "").strip().lstrip("v")
            match = re.match(r"^(\\d+)\\.(\\d+)\\.(\\d+)$", cleaned)
            if not match:
                return (0, 0, 0)
            return (int(match.group(1)), int(match.group(2)), int(match.group(3)))


        def _config_path() -> Path:
            configured = str(
                os.environ.get("APP_CONFIG_PATH")
                or getattr(settings, "APP_CONFIG_PATH", "")
                or ""
            ).strip()
            if configured:
                return Path(configured).expanduser()
            app_data = str(os.environ.get("TAURI_APP_DATA_DIR") or "").strip()
            if app_data:
                return Path(app_data).expanduser() / "config.json"
            return Path.cwd() / "config.json"


        def get_update_source_path() -> str:
            env_value = str(
                os.environ.get("APP_UPDATE_SOURCE_PATH")
                or os.environ.get("TAURI_UPDATE_SOURCE_PATH")
                or ""
            ).strip()
            if env_value:
                return env_value

            config_path = _config_path()
            if config_path.exists():
                try:
                    data = json.loads(config_path.read_text(encoding="utf-8"))
                    settings_data = data.get("settings", {}) if isinstance(data, dict) else {}
                    configured = str(
                        settings_data.get("update_source_path")
                        or data.get("update_source_path")
                        or data.get("updates", {}).get("source_path")
                        or ""
                    ).strip()
                    if configured:
                        return configured
                except (OSError, json.JSONDecodeError, AttributeError):
                    pass

            return str(getattr(settings, "APP_UPDATE_SOURCE_PATH", "") or "").strip()


        def set_update_source_path(source_path: str) -> str:
            cleaned = str(source_path or "").strip()
            config_path = _config_path()
            data: dict = {}
            if config_path.exists():
                try:
                    loaded = json.loads(config_path.read_text(encoding="utf-8"))
                    if isinstance(loaded, dict):
                        data = loaded
                except (OSError, json.JSONDecodeError):
                    data = {}
            data.setdefault("settings", {})["update_source_path"] = cleaned
            config_path.parent.mkdir(parents=True, exist_ok=True)
            config_path.write_text(json.dumps(data, indent=2), encoding="utf-8")
            return cleaned


        def is_desktop_backend() -> bool:
            \"\"\"True when Tauri started this backend. A web server must not launch installers.\"\"\"
            return bool(os.environ.get("TAURI_APP_DATA_DIR"))


        def _configured_source_path() -> str:
            return get_update_source_path()


        def _configured_patterns() -> tuple[re.Pattern[str], ...]:
            configured = getattr(settings, "APP_UPDATE_INSTALLER_PATTERNS", None)
            if isinstance(configured, str):
                configured = [p for p in configured.split(os.pathsep) if p.strip()]
            if not configured:
                env_value = os.environ.get("APP_UPDATE_INSTALLER_PATTERNS", "")
                configured = [p for p in env_value.split(os.pathsep) if p.strip()]
            raw_patterns = tuple(configured or DEFAULT_INSTALLER_PATTERNS)
            return tuple(re.compile(pattern, re.IGNORECASE) for pattern in raw_patterns)


        def _read_version_from_pyproject() -> str:
            for parent in Path(__file__).resolve().parents:
                candidate = parent / "pyproject.toml"
                if not candidate.exists():
                    continue
                try:
                    content = candidate.read_text(encoding="utf-8")
                except OSError:
                    continue
                match = re.search(r'^\\s*version\\s*=\\s*"(\\d+\\.\\d+\\.\\d+)"\\s*$', content, re.MULTILINE)
                if match:
                    return match.group(1)
            return "0.0.0"


        def get_current_app_version() -> str:
            configured = str(
                os.environ.get("TAURI_APP_VERSION")
                or os.environ.get("APP_VERSION")
                or getattr(settings, "APP_VERSION", "")
                or ""
            ).strip()
            return configured.lstrip("v") if configured else _read_version_from_pyproject()


        def _match_installer(filename: str) -> tuple[str, tuple[int, int, int]] | None:
            for pattern in _configured_patterns():
                match = pattern.match(filename)
                if not match:
                    continue
                version = f"{match.group(1)}.{match.group(2)}.{match.group(3)}"
                return version, _version_tuple(version)
            return None


        def check_for_update(source_path: str | None = None) -> UpdateInfo:
            configured_source = str(source_path or _configured_source_path()).strip()
            current_version = get_current_app_version()
            current_tuple = _version_tuple(current_version)

            if not configured_source:
                return UpdateInfo(
                    available=False,
                    current_version=current_version,
                    error="No update source path configured.",
                )

            source_dir = Path(configured_source).expanduser()
            if not source_dir.exists():
                return UpdateInfo(
                    available=False,
                    current_version=current_version,
                    source_path=str(source_dir),
                    error=f'Update source path not found: "{source_dir}"',
                )
            if not source_dir.is_dir():
                return UpdateInfo(
                    available=False,
                    current_version=current_version,
                    source_path=str(source_dir),
                    error=f'Update source path is not a directory: "{source_dir}"',
                )

            latest_tuple = current_tuple
            latest_version: str | None = None
            latest_installer: str | None = None
            current_installer: str | None = None

            try:
                entries = sorted(source_dir.iterdir(), key=lambda p: p.name.lower())
            except OSError as exc:
                return UpdateInfo(
                    available=False,
                    current_version=current_version,
                    source_path=str(source_dir),
                    error=str(exc),
                )

            for entry in entries:
                if not entry.is_file():
                    continue
                matched = _match_installer(entry.name)
                if not matched:
                    continue
                version, version_tuple = matched
                resolved = str(entry.resolve())
                if version_tuple == current_tuple:
                    current_installer = resolved
                if version_tuple > latest_tuple:
                    latest_tuple = version_tuple
                    latest_version = version
                    latest_installer = resolved

            if latest_version and latest_installer:
                return UpdateInfo(
                    available=True,
                    current_version=current_version,
                    latest_version=latest_version,
                    installer_path=latest_installer,
                    current_installer_path=current_installer,
                    source_path=str(source_dir),
                )

            return UpdateInfo(
                available=False,
                current_version=current_version,
                current_installer_path=current_installer,
                source_path=str(source_dir),
            )


        def _validate_installer_path(installer_path: str) -> Path:
            source_path = _configured_source_path()
            if not source_path:
                raise ValueError("No update source path configured.")

            source_dir = Path(source_path).expanduser().resolve()
            installer = Path(installer_path).expanduser().resolve()

            if not installer.exists() or not installer.is_file():
                raise ValueError(f"Installer not found: {installer}")
            try:
                installer.relative_to(source_dir)
            except ValueError as exc:
                raise ValueError("Installer is outside the configured update source path.") from exc
            if _match_installer(installer.name) is None:
                raise ValueError("Installer filename does not match the configured update pattern.")
            return installer


        def start_update_installer(installer_path: str | None = None) -> str:
            if not installer_path:
                info = check_for_update()
                installer_path = info.installer_path or info.current_installer_path
            if not installer_path:
                raise ValueError("No update or reinstall installer is available.")

            installer = _validate_installer_path(installer_path)

            if sys.platform.startswith("win") and hasattr(os, "startfile"):
                os.startfile(str(installer))  # type: ignore[attr-defined]
            else:
                subprocess.Popen(
                    [str(installer)],
                    cwd=str(installer.parent),
                    start_new_session=True,
                )
            return str(installer)
    """).replace("__APP_NAME__", ctx["app_name"]).replace("__APP_SLUG__", ctx["app_slug"])


def _tmpl_update_views_py(ctx: dict) -> str:
    return dedent('''\
        from rest_framework import status
        from rest_framework.decorators import api_view, permission_classes
        from rest_framework.permissions import AllowAny, IsAuthenticated
        from rest_framework.response import Response

        from api.services.update_service import (
            check_for_update,
            get_update_source_path,
            is_desktop_backend,
            set_update_source_path,
            start_update_installer,
        )


        DESKTOP_ONLY = {"error": "Updates are managed by the desktop app."}


        @api_view(["GET"])
        @permission_classes([AllowAny])
        def check_update(request):
            """Return update availability from the configured filesystem source path."""
            data = check_for_update().to_dict()
            # Avoid leaking local/network paths before authentication in dual desktop/web deployments.
            if not getattr(request.user, "is_authenticated", False):
                data["source_path"] = None
                data["installer_path"] = None
                data["current_installer_path"] = None
            return Response(data, status=status.HTTP_200_OK)


        @api_view(["GET", "PATCH"])
        @permission_classes([IsAuthenticated])
        def update_settings(request):
            """Read or update the configurable filesystem update source path."""
            if not is_desktop_backend():
                return Response(DESKTOP_ONLY, status=status.HTTP_403_FORBIDDEN)
            if request.method == "GET":
                return Response({"update_source_path": get_update_source_path()})

            source_path = ""
            if isinstance(request.data, dict):
                source_path = str(request.data.get("update_source_path", "") or "").strip()
            saved_path = set_update_source_path(source_path)
            return Response({"update_source_path": saved_path}, status=status.HTTP_200_OK)


        @api_view(["POST"])
        @permission_classes([IsAuthenticated])
        def install_update(request):
            """Launch a validated installer from the configured update source path."""
            if not is_desktop_backend():
                return Response(DESKTOP_ONLY, status=status.HTTP_403_FORBIDDEN)
            installer_path = ""
            if isinstance(request.data, dict):
                installer_path = str(request.data.get("installer_path", "") or "").strip()
            try:
                started_path = start_update_installer(installer_path or None)
            except ValueError as exc:
                return Response(
                    {"started": False, "error": str(exc)},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            return Response(
                {"started": True, "installer_path": started_path, "should_exit": True},
                status=status.HTTP_200_OK,
            )
    ''')


def _tmpl_pyinstaller_spec(ctx: dict) -> str:
    packages = json.dumps([*ctx["django_apps"], ctx["settings_module"].split(".", 1)[0]])
    return dedent(f"""\
        # -*- mode: python ; coding: utf-8 -*-
        # PyInstaller spec for bundling the Django backend inside Tauri.
        # Run: pyinstaller pyinstaller.spec

        import sys

        from PyInstaller.utils.hooks import collect_submodules

        # Django imports settings, URLs and migrations by name, so PyInstaller cannot see them.
        sys.path.insert(0, SPECPATH)
        project_modules = [
            module for package in {packages} for module in collect_submodules(package)
        ]

        a = Analysis(
            ["tauri_entry.py"],
            pathex=["."],
            binaries=[],
            datas=[],
            hiddenimports=[
                *project_modules,
                "django.contrib.admin",
                "django.contrib.auth",
                "django.contrib.contenttypes",
                "django.contrib.sessions",
                "django.contrib.messages",
                "django.contrib.staticfiles",
                "rest_framework",
                "corsheaders",
                "waitress",
            ],
            hookspath=[],
            hooksconfig={{}},
            runtime_hooks=[],
            excludes=["pytest", "debug_toolbar", "django_extensions"],
            noarchive=False,
        )

        pyz = PYZ(a.pure)

        exe = EXE(
            pyz,
            a.scripts,
            [],
            exclude_binaries=True,
            name="tauri_entry",
            debug=False,
            bootloader_ignore_signals=False,
            strip=False,
            upx=False,
            console=False,
        )

        coll = COLLECT(
            exe,
            a.binaries,
            a.datas,
            strip=False,
            upx=False,
            name="python-backend",
        )
    """)


# ---------------------------------------------------------------------------
# React / TypeScript templates
# ---------------------------------------------------------------------------

def _tmpl_tauri_ts(ctx: dict) -> str:
    return dedent("""\
        /**
         * Tauri runtime detection and utilities.
         * All Tauri API imports are dynamic to maintain browser compatibility.
         */

        let tauriBackendPort: number = __PORT_START__;

        export function isTauriApp(): boolean {
            if (typeof window === "undefined") return false;
            return "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
        }

        export function setTauriBackendPort(port: number): void {
            tauriBackendPort = port;
        }

        export function getTauriBackendPort(): number {
            return tauriBackendPort;
        }

        export async function openUrlInBrowser(url: string): Promise<void> {
            if (isTauriApp()) {
                const { openUrl } = await import("@tauri-apps/plugin-opener");
                await openUrl(url);
            } else {
                window.open(url, "_blank");
            }
        }

        /** Needs an "opener:allow-open-path" permission with a path scope in capabilities. */
        export async function openFileWithDefaultApp(path: string): Promise<void> {
            if (isTauriApp()) {
                const { openPath } = await import("@tauri-apps/plugin-opener");
                await openPath(path);
            }
        }
    """).replace("__PORT_START__", str(ctx["port_start"]))


def _tmpl_api_tauri_ts(ctx: dict) -> str:
    return dedent("""\
        /**
         * API client utilities for Tauri + Django integration.
         *
         * Provides dynamic base URL resolution, session token management,
         * and an axios interceptor for the Authorization: Session header.
         */
        import axios from "axios";
        import { isTauriApp, getTauriBackendPort } from "../utils/tauri";

        const SESSION_TOKEN_KEY = "session_token";

        // --- Base URL ---

        /** Backend origin without "/api". Empty means same origin (Vite proxy or Nginx). */
        export function getBackendBaseUrl(): string {
            // The port chosen at runtime wins over a URL fixed at build time.
            if (isTauriApp()) {
                return `http://127.0.0.1:${getTauriBackendPort()}`;
            }
            const envUrl: string = import.meta.env.VITE_API_BASE_URL ?? "";
            return envUrl.replace(/\\/+$/, "").replace(/\\/api$/, "");
        }

        export function getApiBaseUrl(): string {
            return `${getBackendBaseUrl()}/api`;
        }

        // --- Axios client ---

        export const apiClient = axios.create({
            baseURL: getApiBaseUrl(),
            withCredentials: true,
            headers: { "Content-Type": "application/json" },
        });

        /** Call after setTauriBackendPort(): axios keeps the URL it was created with. */
        export function updateApiBaseUrl(): void {
            apiClient.defaults.baseURL = getApiBaseUrl();
        }

        // --- Session token (Tauri path) ---

        export function getSessionToken(): string | null {
            return localStorage.getItem(SESSION_TOKEN_KEY);
        }

        export function setSessionToken(token: string): void {
            localStorage.setItem(SESSION_TOKEN_KEY, token);
        }

        export function clearSessionToken(): void {
            localStorage.removeItem(SESSION_TOKEN_KEY);
        }

        apiClient.interceptors.request.use((config) => {
            const token = getSessionToken();
            if (token) {
                config.headers.Authorization = `Session ${token}`;
            }
            return config;
        });
    """)


def _tmpl_update_service_ts(ctx: dict) -> str:
    return dedent("""\
        import { apiClient } from "./api-tauri";

        export interface UpdateInfo {
            available: boolean;
            current_version: string;
            latest_version?: string | null;
            installer_path?: string | null;
            current_installer_path?: string | null;
            source_path?: string | null;
            error?: string | null;
        }

        export interface InstallUpdateResponse {
            started: boolean;
            installer_path?: string;
            should_exit?: boolean;
            error?: string;
        }

        export interface UpdateSettings {
            update_source_path: string;
        }

        export async function getUpdateSettings(): Promise<UpdateSettings> {
            const response = await apiClient.get<UpdateSettings>("/updates/settings/");
            return response.data;
        }

        export async function saveUpdateSettings(updateSourcePath: string): Promise<UpdateSettings> {
            const response = await apiClient.patch<UpdateSettings>("/updates/settings/", {
                update_source_path: updateSourcePath,
            });
            return response.data;
        }

        export async function checkForUpdate(): Promise<UpdateInfo> {
            const response = await apiClient.get<UpdateInfo>("/updates/check/");
            return response.data;
        }

        export async function installUpdate(installerPath?: string): Promise<InstallUpdateResponse> {
            const response = await apiClient.post<InstallUpdateResponse>("/updates/install/", {
                installer_path: installerPath ?? "",
            });
            return response.data;
        }
    """)



def _tmpl_update_button_tsx(ctx: dict) -> str:
    return dedent("""\
        import { useCallback, useEffect, useState } from "react";
        import { checkForUpdate, installUpdate, type UpdateInfo } from "../services/update-service";
        import { isTauriApp } from "../utils/tauri";

        export default function UpdateButton() {
            const [info, setInfo] = useState<UpdateInfo | null>(null);
            const [checking, setChecking] = useState(false);
            const [error, setError] = useState<string | null>(null);

            const refresh = useCallback(async (showFeedback = false) => {
                setChecking(true);
                setError(null);
                try {
                    const nextInfo = await checkForUpdate();
                    setInfo(nextInfo);
                    if (showFeedback && !nextInfo.available && nextInfo.error) {
                        setError(nextInfo.error);
                    }
                } catch (err) {
                    setError(err instanceof Error ? err.message : "Update check failed");
                } finally {
                    setChecking(false);
                }
            }, []);

            useEffect(() => {
                void refresh(false);
                const id = window.setInterval(() => void refresh(false), 5 * 60 * 1000);
                return () => window.clearInterval(id);
            }, [refresh]);

            const onClick = async () => {
                if (!info?.available) {
                    await refresh(true);
                    return;
                }

                const confirmed = window.confirm(
                    `A new version is available: ${info.latest_version}\\n` +
                    `Current version: ${info.current_version}\\n\\n` +
                    "Start the installer now? The app should be closed afterwards.",
                );
                if (!confirmed) return;

                try {
                    await installUpdate(info.installer_path ?? undefined);
                    if (isTauriApp()) {
                        window.alert("Installer started. The app will close now to finish the update.");
                        const { invoke } = await import("@tauri-apps/api/core");
                        await invoke("quit_app");
                    } else {
                        window.alert("Installer started. Please close this browser session if needed.");
                    }
                } catch (err) {
                    setError(err instanceof Error ? err.message : "Could not start installer");
                }
            };

            return (
                <div>
                    <button type="button" onClick={onClick} disabled={checking}>
                        {info?.available ? "Install update" : checking ? "Checking..." : "Check update"}
                    </button>
                    {info?.available ? (
                        <span role="status" style={{ marginLeft: 8 }}>
                            Version {info.latest_version} available
                        </span>
                    ) : null}
                    {error ? (
                        <div role="alert" style={{ color: "#b91c1c", marginTop: 4 }}>
                            {error}
                        </div>
                    ) : null}
                </div>
            );
        }
    """)



def _tmpl_loading_screen(ctx: dict) -> str:
    return dedent("""\
        import { useEffect, useRef, useState } from "react";
        import { isTauriApp, setTauriBackendPort } from "../utils/tauri";
        import { updateApiBaseUrl } from "../services/api-tauri";

        interface BackendStatus {
            port: number | null;
            error: string | null;
        }

        interface LoadingScreenProps {
            onReady: () => void;
            pollIntervalMs?: number;
        }

        export default function LoadingScreen({ onReady, pollIntervalMs = 500 }: LoadingScreenProps) {
            const [error, setError] = useState<string | null>(null);
            const onReadyRef = useRef(onReady);
            onReadyRef.current = onReady;

            useEffect(() => {
                if (!isTauriApp()) {
                    onReadyRef.current();
                    return;
                }

                let settled = false;
                const cleanups: Array<() => void> = [];
                const stop = () => {
                    settled = true;
                    cleanups.splice(0).forEach((cleanup) => cleanup());
                };

                const settle = (status: Partial<BackendStatus>) => {
                    if (settled) return;
                    if (status.port) {
                        stop();
                        setTauriBackendPort(status.port);
                        updateApiBaseUrl();
                        onReadyRef.current();
                    } else if (status.error) {
                        stop();
                        setError(status.error);
                    }
                };

                const connect = async () => {
                    const { listen } = await import("@tauri-apps/api/event");
                    const { invoke } = await import("@tauri-apps/api/core");
                    const unlisten = await Promise.all([
                        listen<{ port: number }>("backend-ready", (event) => settle(event.payload)),
                        listen<{ error: string }>("backend-error", (event) => settle(event.payload)),
                    ]);
                    if (settled) {
                        unlisten.forEach((cleanup) => cleanup());
                        return;
                    }
                    cleanups.push(...unlisten);

                    // Rust knows the port. Probing /api/health/ on the default port here could
                    // reach another program. This also covers an event sent before listen().
                    const poll = async () => settle(await invoke<BackendStatus>("backend_status"));
                    const timer = window.setInterval(() => void poll(), pollIntervalMs);
                    cleanups.push(() => window.clearInterval(timer));
                    await poll();
                };

                connect().catch((cause: unknown) => settle({ error: String(cause) }));
                return stop;
            }, [pollIntervalMs]);

            if (error) {
                return (
                    <div role="alert" style={{ padding: 40, textAlign: "center" }}>
                        <h2>Failed to start</h2>
                        <p style={{ color: "#c33" }}>{error}</p>
                        <p>Try restarting the application.</p>
                    </div>
                );
            }

            return (
                <div role="status" style={{ padding: 40, textAlign: "center" }}>
                    <h2>Loading...</h2>
                    <p>Starting backend...</p>
                </div>
            );
        }
    """)


# ---------------------------------------------------------------------------
# Build script templates
# ---------------------------------------------------------------------------

def _tmpl_build_backend_sh(ctx: dict) -> str:
    return dedent("""\
        #!/usr/bin/env bash
        set -euo pipefail

        SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
        PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
        BACKEND_DIR="$PROJECT_ROOT/backend"
        RESOURCES_DIR="$PROJECT_ROOT/frontend/src-tauri/resources/python-backend"

        echo "==> Building Python backend with PyInstaller..."
        cd "$BACKEND_DIR"
        uv sync --all-groups
        uv run pyinstaller pyinstaller.spec --noconfirm --clean

        echo "==> Copying backend to Tauri resources..."
        rm -rf "$RESOURCES_DIR"
        cp -R "$BACKEND_DIR/dist/python-backend" "$RESOURCES_DIR"

        echo "==> Backend build complete."
        echo "    Output: $RESOURCES_DIR"
    """)


def _tmpl_build_backend_ps1(ctx: dict) -> str:
    return dedent("""\
        $ErrorActionPreference = "Stop"

        $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
        $ProjectRoot = Split-Path -Parent $ScriptDir
        $BackendDir = Join-Path $ProjectRoot "backend"
        $ResourcesDir = Join-Path $ProjectRoot "frontend" "src-tauri" "resources" "python-backend"

        Write-Host "==> Building Python backend with PyInstaller..."
        Set-Location $BackendDir
        uv sync --all-groups
        if ($LASTEXITCODE -ne 0) { throw "uv sync failed" }
        uv run pyinstaller pyinstaller.spec --noconfirm --clean
        if ($LASTEXITCODE -ne 0) { throw "PyInstaller failed" }

        Write-Host "==> Copying backend to Tauri resources..."
        if (Test-Path $ResourcesDir) {
            Remove-Item -Recurse -Force $ResourcesDir
        }
        Copy-Item -Recurse (Join-Path $BackendDir "dist" "python-backend") $ResourcesDir

        Write-Host "==> Backend build complete."
        Write-Host "    Output: $ResourcesDir"
    """)


def _tmpl_start_sh(ctx: dict) -> str:
    return dedent("""\
        #!/usr/bin/env bash
        set -Eeuo pipefail

        SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
        ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
        BACKEND_DIR="$ROOT_DIR/backend"
        FRONTEND_DIR="$ROOT_DIR/frontend"

        BACKEND_HOST="${BACKEND_HOST:-127.0.0.1}"
        BACKEND_PORT="${BACKEND_PORT:-__PORT_START__}"
        FRONTEND_URL="http://localhost:5173"
        BACKEND_URL="http://${BACKEND_HOST}:${BACKEND_PORT}"

        backend_pid=""
        frontend_pid=""

        cleanup() {
          echo
          echo "Stopping application..."
          if [[ -n "$frontend_pid" ]] && kill -0 "$frontend_pid" 2>/dev/null; then
            kill "$frontend_pid" 2>/dev/null || true
          fi
          if [[ -n "$backend_pid" ]] && kill -0 "$backend_pid" 2>/dev/null; then
            kill "$backend_pid" 2>/dev/null || true
          fi
          wait 2>/dev/null || true
        }

        trap cleanup EXIT INT TERM

        echo "Preparing backend..."
        (
          cd "$BACKEND_DIR"
          uv sync --all-groups
          uv run python manage.py migrate
          if uv run python manage.py help seed_demo >/dev/null 2>&1; then
            uv run python manage.py seed_demo
          fi
        )

        echo "Preparing frontend..."
        (
          cd "$FRONTEND_DIR"
          bun install
        )

        echo "Starting backend at $BACKEND_URL"
        (
          cd "$BACKEND_DIR"
          exec uv run python manage.py runserver "${BACKEND_HOST}:${BACKEND_PORT}"
        ) &
        backend_pid=$!

        echo "Starting frontend at $FRONTEND_URL"
        (
          cd "$FRONTEND_DIR"
          export VITE_API_BASE_URL="${VITE_API_BASE_URL:-${BACKEND_URL}/api}"
          exec bun run dev
        ) &
        frontend_pid=$!

        echo
        echo "Application is starting:"
        echo "  Frontend: $FRONTEND_URL"
        echo "  Backend:  $BACKEND_URL/api"
        echo
        echo "Press Ctrl+C to stop both processes."

        exit_code=0
        if (( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 3) )); then
          wait -n || exit_code=$?
        else
          # Bash 3.2 fallback (stock macOS lacks `wait -n`).
          while kill -0 "$backend_pid" 2>/dev/null && kill -0 "$frontend_pid" 2>/dev/null; do
            sleep 0.2 2>/dev/null || sleep 1
          done
          if ! kill -0 "$backend_pid" 2>/dev/null; then
            wait "$backend_pid" || exit_code=$?
          elif ! kill -0 "$frontend_pid" 2>/dev/null; then
            wait "$frontend_pid" || exit_code=$?
          fi
        fi
        exit "$exit_code"
    """).replace("__PORT_START__", str(ctx["port_start"]))


def _tmpl_start_ps1(ctx: dict) -> str:
    return dedent("""\
        $ErrorActionPreference = "Stop"

        $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
        $RootDir = Split-Path -Parent $ScriptDir
        $BackendDir = Join-Path $RootDir "backend"
        $FrontendDir = Join-Path $RootDir "frontend"

        $BackendHost = if ($env:BACKEND_HOST) { $env:BACKEND_HOST } else { "127.0.0.1" }
        $BackendPort = if ($env:BACKEND_PORT) { $env:BACKEND_PORT } else { "__PORT_START__" }
        $FrontendUrl = "http://localhost:5173"
        $BackendUrl = "http://${BackendHost}:${BackendPort}"

        function Stop-ProcessTree([System.Diagnostics.Process]$Proc) {
            if ($null -eq $Proc) { return }
            try {
                if (-not $Proc.HasExited) {
                    & taskkill.exe /PID $Proc.Id /T /F 2>$null | Out-Null
                }
            } catch {
                try { Stop-Process -Id $Proc.Id -Force -ErrorAction SilentlyContinue } catch {}
            }
        }

        Write-Host "Preparing backend..."
        Push-Location $BackendDir
        try {
            & uv sync --all-groups
            if ($LASTEXITCODE -ne 0) { throw "uv sync failed" }
            & uv run python manage.py migrate
            if ($LASTEXITCODE -ne 0) { throw "manage.py migrate failed" }
            & uv run python manage.py help seed_demo 2>$null | Out-Null
            if ($LASTEXITCODE -eq 0) {
                & uv run python manage.py seed_demo
                if ($LASTEXITCODE -ne 0) { throw "manage.py seed_demo failed" }
            }
        } finally {
            Pop-Location
        }

        Write-Host "Preparing frontend..."
        Push-Location $FrontendDir
        try {
            & bun install
            if ($LASTEXITCODE -ne 0) { throw "bun install failed" }
        } finally {
            Pop-Location
        }

        $backendProc = $null
        $frontendProc = $null
        $exitCode = 0
        $previousViteBase = $env:VITE_API_BASE_URL
        try {
            Write-Host "Starting backend at $BackendUrl"
            $backendProc = Start-Process -FilePath "uv" -ArgumentList @("run", "python", "manage.py", "runserver", "${BackendHost}:${BackendPort}") -WorkingDirectory $BackendDir -NoNewWindow -PassThru

            Write-Host "Starting frontend at $FrontendUrl"
            if (-not $env:VITE_API_BASE_URL) {
                $env:VITE_API_BASE_URL = "${BackendUrl}/api"
            }
            $frontendProc = Start-Process -FilePath "bun" -ArgumentList @("run", "dev") -WorkingDirectory $FrontendDir -NoNewWindow -PassThru

            Write-Host ""
            Write-Host "Application is starting:"
            Write-Host "  Frontend: $FrontendUrl"
            Write-Host "  Backend:  $BackendUrl/api"
            Write-Host ""
            Write-Host "Press Ctrl+C to stop both processes."

            while (-not $backendProc.HasExited -and -not $frontendProc.HasExited) {
                Start-Sleep -Milliseconds 200
            }
            if ($backendProc.HasExited) {
                $exitCode = $backendProc.ExitCode
            } elseif ($frontendProc.HasExited) {
                $exitCode = $frontendProc.ExitCode
            }
        } finally {
            Write-Host ""
            Write-Host "Stopping application..."
            Stop-ProcessTree $frontendProc
            Stop-ProcessTree $backendProc
            if ($null -eq $previousViteBase) {
                Remove-Item Env:VITE_API_BASE_URL -ErrorAction SilentlyContinue
            } else {
                $env:VITE_API_BASE_URL = $previousViteBase
            }
        }
        exit $exitCode
    """).replace("__PORT_START__", str(ctx["port_start"]))



def _tmpl_env_example(ctx: dict) -> str:
    return dedent("""\
        # Optional filesystem update checker configuration.
        # Configure this to a local/network directory containing versioned installer files,
        # for example: My-App-1.2.3-Setup.exe or my-app_1.2.3_x64-setup.exe
        APP_UPDATE_SOURCE_PATH=

        # Optional explicit runtime config file. Defaults to $TAURI_APP_DATA_DIR/config.json
        # in packaged Tauri runs, or ./config.json in development.
        APP_CONFIG_PATH=

        # Optional os.pathsep-separated regex patterns with three version capture groups.
        APP_UPDATE_INSTALLER_PATTERNS=

        # Tauri signing/updater variables when using Tauri's built-in updater in addition
        # to, or instead of, the filesystem update-source pattern.
        TAURI_SIGNING_PRIVATE_KEY=
        GITHUB_PAT_UPDATER=
    """)



def _tmpl_release_gitkeep(ctx: dict) -> str:
    return ""


def _tmpl_release_workflow_yml(ctx: dict) -> str:
    return dedent("""\
        name: Release

        on:
          push:
            tags:
              - 'v*'
          workflow_dispatch:
            inputs:
              version:
                description: 'Release version (e.g., v0.1.0)'
                required: true
                type: string

        permissions:
          contents: write

        concurrency:
          group: release-${{ github.ref }}
          cancel-in-progress: false

        jobs:
          get-version:
            name: Get Version
            runs-on: ubuntu-latest
            outputs:
              version: ${{ steps.version.outputs.version }}
              release_notes: ${{ steps.version.outputs.release_notes }}
              has_custom_notes: ${{ steps.version.outputs.has_custom_notes }}
            steps:
              - name: Checkout repository
                uses: actions/checkout@v4
                with:
                  fetch-depth: 0

              - name: Get version and release notes
                id: version
                shell: bash
                env:
                  INPUT_VERSION: ${{ inputs.version }}
                run: |
                  if [ "${{ github.event_name }}" = "workflow_dispatch" ]; then
                    VERSION="$INPUT_VERSION"
                    IS_TAG_PUSH="false"
                  else
                    VERSION=${GITHUB_REF#refs/tags/}
                    IS_TAG_PUSH="true"
                  fi

                  if [[ ! "$VERSION" =~ ^v[0-9]+\\.[0-9]+\\.[0-9]+$ ]]; then
                    echo "::error::Invalid release version '$VERSION'. Expected format: vX.X.X"
                    exit 1
                  fi

                  echo "Release version: $VERSION"
                  echo "version=$VERSION" >> "$GITHUB_OUTPUT"

                  HAS_CUSTOM_NOTES="false"
                  RELEASE_FILE="dev/RELEASES/RELEASE_${VERSION}.md"
                  DELIMITER="RELEASE_NOTES_$(date +%s)_$$"

                  if [ -f "$RELEASE_FILE" ]; then
                    echo "Found release notes file: $RELEASE_FILE"
                    RELEASE_NOTES=$(tail -n +3 "$RELEASE_FILE")
                    HAS_CUSTOM_NOTES="true"
                    echo "release_notes<<$DELIMITER" >> "$GITHUB_OUTPUT"
                    echo "$RELEASE_NOTES" >> "$GITHUB_OUTPUT"
                    echo "$DELIMITER" >> "$GITHUB_OUTPUT"
                  elif [ "$IS_TAG_PUSH" = "true" ]; then
                    TAG_TYPE=$(git cat-file -t "$VERSION" 2>/dev/null || echo "")
                    if [ "$TAG_TYPE" = "tag" ]; then
                      TAG_NOTES=$(git show "$VERSION" --format='%B' --no-patch 2>/dev/null || echo "")
                      TAG_NOTES=$(echo "$TAG_NOTES" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')
                      if [ -n "$TAG_NOTES" ]; then
                        echo "Found release notes in tag annotation"
                        HAS_CUSTOM_NOTES="true"
                        echo "release_notes<<$DELIMITER" >> "$GITHUB_OUTPUT"
                        echo "$TAG_NOTES" >> "$GITHUB_OUTPUT"
                        echo "$DELIMITER" >> "$GITHUB_OUTPUT"
                      else
                        echo "release_notes<<$DELIMITER" >> "$GITHUB_OUTPUT"
                        echo "Release $VERSION" >> "$GITHUB_OUTPUT"
                        echo "$DELIMITER" >> "$GITHUB_OUTPUT"
                      fi
                    else
                      echo "release_notes<<$DELIMITER" >> "$GITHUB_OUTPUT"
                      echo "Release $VERSION" >> "$GITHUB_OUTPUT"
                      echo "$DELIMITER" >> "$GITHUB_OUTPUT"
                    fi
                  else
                    echo "release_notes<<$DELIMITER" >> "$GITHUB_OUTPUT"
                    echo "Release $VERSION" >> "$GITHUB_OUTPUT"
                    echo "$DELIMITER" >> "$GITHUB_OUTPUT"
                  fi

                  echo "has_custom_notes=$HAS_CUSTOM_NOTES" >> "$GITHUB_OUTPUT"

          build-windows:
            name: Build Windows
            needs: get-version
            runs-on: windows-latest
            steps:
              - name: Checkout repository
                uses: actions/checkout@v4

              - name: Install Bun
                uses: oven-sh/setup-bun@v2
                with:
                  bun-version: latest

              - name: Install Rust
                uses: dtolnay/rust-toolchain@stable

              - name: Set up Python
                uses: actions/setup-python@v5
                with:
                  python-version: '3.12'

              - name: Install uv
                uses: astral-sh/setup-uv@v4
                with:
                  version: latest

              - name: Build Python backend bundle
                shell: pwsh
                run: |
                  ./scripts/build-backend.ps1

              - name: Install frontend dependencies
                working-directory: frontend
                run: bun install

              - name: Build frontend
                working-directory: frontend
                run: bun run build

              - name: Build Tauri Windows installer
                working-directory: frontend
                shell: pwsh
                run: bunx tauri build --bundles nsis

              - name: Upload Windows artifacts
                uses: actions/upload-artifact@v4
                with:
                  name: __ARTIFACT_NAME__-windows
                  path: |
                    frontend/src-tauri/target/release/bundle/nsis/*_x64-setup.exe
                    frontend/src-tauri/target/release/bundle/nsis/*-setup.exe
                  if-no-files-found: error

          publish-release:
            name: Publish Release
            needs: [get-version, build-windows]
            runs-on: ubuntu-latest
            steps:
              - name: Download Windows artifacts
                uses: actions/download-artifact@v4
                with:
                  name: __ARTIFACT_NAME__-windows
                  path: artifacts/windows

              - name: Prepare release artifacts
                shell: bash
                run: |
                  set -euo pipefail
                  find artifacts -type f | sort
                  mkdir -p release_artifacts
                  find artifacts/windows -type f -name "*.exe" -print0 | while IFS= read -r -d '' file; do
                    cp "$file" release_artifacts/
                    echo "Added Windows installer: $(basename "$file")"
                  done
                  if ! find release_artifacts -type f -name "*.exe" | grep -q .; then
                    echo "::error::No Windows installer artifacts found"
                    exit 1
                  fi

              - name: Create release body
                id: release-body
                env:
                  RELEASE_NOTES: ${{ needs.get-version.outputs.release_notes }}
                  HAS_CUSTOM_NOTES: ${{ needs.get-version.outputs.has_custom_notes }}
                  VERSION: ${{ needs.get-version.outputs.version }}
                shell: bash
                run: |
                  if [ "$HAS_CUSTOM_NOTES" = "true" ]; then
                    printf '%s' "$RELEASE_NOTES" > /tmp/release_body.txt
                  else
                    echo "Release $VERSION" > /tmp/release_body.txt
                  fi
                  echo "body_path=/tmp/release_body.txt" >> "$GITHUB_OUTPUT"

              - name: Create and publish release
                uses: softprops/action-gh-release@v2
                with:
                  tag_name: ${{ needs.get-version.outputs.version }}
                  name: Release ${{ needs.get-version.outputs.version }}
                  body_path: ${{ steps.release-body.outputs.body_path }}
                  files: release_artifacts/*
                  draft: false
                  prerelease: false
                  fail_on_unmatched_files: true
                env:
                  GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
    """).replace("__ARTIFACT_NAME__", ctx["artifact_name"])


def _tmpl_release_sh(ctx: dict) -> str:
    return dedent(r"""
        #!/usr/bin/env bash
        # Release helper for Tauri + Django + React desktop apps.
        # Usage: ./scripts/release.sh 0.1.0
        set -Eeuo pipefail

        RED='\033[0;31m'
        GREEN='\033[0;32m'
        YELLOW='\033[1;33m'
        BLUE='\033[0;34m'
        NC='\033[0m'

        print_info() { echo -e "${BLUE}ℹ${NC} $1"; }
        print_success() { echo -e "${GREEN}✓${NC} $1"; }
        print_warning() { echo -e "${YELLOW}⚠${NC} $1"; }
        print_error() { echo -e "${RED}✗${NC} $1"; }

        command_exists() { command -v "$1" >/dev/null 2>&1; }
        confirm() {
          local prompt="$1"
          local reply=""
          echo "$prompt"
          echo "Enter y to continue, anything else to cancel:"
          if ! IFS= read -r reply; then
            echo
            return 1
          fi
          [[ "$reply" =~ ^[Yy]$ ]]
        }
        sed_in_place() {
          local expression="$1"
          local file="$2"
          if [[ "${OSTYPE:-}" == darwin* ]]; then
            sed -i '' "$expression" "$file"
          else
            sed -i "$expression" "$file"
          fi
        }

        SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
        PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
        cd "$PROJECT_ROOT"

        if ! command_exists git; then
          print_error "git is not installed."
          exit 1
        fi
        if ! git rev-parse --git-dir >/dev/null 2>&1; then
          print_error "Not in a git repository: $PROJECT_ROOT"
          exit 1
        fi

        if [ $# -eq 0 ]; then
          print_info "No version argument provided."
          echo "Please enter the release version."
          echo "Examples: 0.1.0, 1.2.3, v2.0.0"
          while true; do
            echo "Version (X.X.X or vX.X.X, q to cancel):"
            if ! IFS= read -r VERSION_INPUT; then
              echo
              print_error "No version provided."
              exit 1
            fi
            if [[ "$VERSION_INPUT" =~ ^[Qq]$ ]]; then
              print_info "Release cancelled."
              exit 0
            fi
            VERSION_NUMBER="${VERSION_INPUT#v}"
            if [[ "$VERSION_NUMBER" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
              break
            fi
            print_error "Invalid version: $VERSION_INPUT"
            echo "Expected X.X.X or vX.X.X, for example 0.1.0 or v0.1.0."
          done
        else
          VERSION_INPUT="$1"
          VERSION_NUMBER="${VERSION_INPUT#v}"
          if [[ ! "$VERSION_NUMBER" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
            print_error "Invalid version: $VERSION_INPUT"
            echo "Expected X.X.X or vX.X.X, for example 0.1.0 or v0.1.0."
            exit 1
          fi
        fi
        VERSION="v$VERSION_NUMBER"
        print_success "Release version: $VERSION"

        if ! git remote get-url origin >/dev/null 2>&1; then
          print_error "No remote 'origin' configured."
          exit 1
        fi
        REMOTE_URL="$(git remote get-url origin)"
        # Strip embedded userinfo (user[:pass]@) for any URL scheme or SCP-style remote before logging.
        SAFE_REMOTE_URL="$(printf '%s' "$REMOTE_URL" | sed -E 's#^([a-zA-Z][a-zA-Z0-9+.-]*://)[^/@]*@#\1#; s#^[^/@:]+:[^/@]*@##')"
        REMOTE_HOST=""
        REPO_NAME=""
        FORGE="generic"
        if [[ "$SAFE_REMOTE_URL" =~ ^[a-zA-Z][a-zA-Z0-9+.-]*://([^/]+)/(.+)$ ]]; then
          REMOTE_HOST="${BASH_REMATCH[1]}"
          REMOTE_HOST="${REMOTE_HOST%%:*}"
          REPO_NAME="${BASH_REMATCH[2]%.git}"
        elif [[ "$SAFE_REMOTE_URL" =~ ^([^/@]+@)?([^/:]+):(.+)$ ]]; then
          REMOTE_HOST="${BASH_REMATCH[2]}"
          REPO_NAME="${BASH_REMATCH[3]%.git}"
        fi
        REMOTE_HOST_LOWER="$(printf '%s' "$REMOTE_HOST" | tr '[:upper:]' '[:lower:]')"
        if [ "$REMOTE_HOST_LOWER" = "github.com" ] && [ -n "$REPO_NAME" ]; then
          FORGE="github"
        elif [ -n "$REPO_NAME" ]; then
          print_warning "Origin is not GitHub ($SAFE_REMOTE_URL); continuing with repository $REPO_NAME."
        else
          print_warning "Could not parse repository slug from origin ($SAFE_REMOTE_URL); continuing without forge URL links."
        fi

        TRACKED_CHANGES="$(git status --porcelain | grep -v '^??' || true)"
        if [ -n "$TRACKED_CHANGES" ]; then
          print_warning "You have uncommitted changes in tracked files."
          if ! confirm "Continue anyway?"; then
            print_info "Release cancelled."
            exit 0
          fi
        fi

        CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
        if [[ "$CURRENT_BRANCH" != "main" && "$CURRENT_BRANCH" != "master" ]]; then
          print_warning "You are not on main/master."
          if ! confirm "Continue anyway?"; then
            print_info "Release cancelled."
            exit 0
          fi
        fi

        GH_AVAILABLE=false
        if command_exists gh; then
          GH_AVAILABLE=true
        fi

        RELEASE_EXISTS=false
        if [ "$FORGE" = "github" ] && [ "$GH_AVAILABLE" = true ] && [ -n "$REPO_NAME" ] && gh release view "$VERSION" --repo "$REPO_NAME" >/dev/null 2>&1; then
          RELEASE_EXISTS=true
        fi
        TAG_EXISTS_LOCAL=false
        TAG_EXISTS_REMOTE=false
        if git rev-parse "$VERSION" >/dev/null 2>&1; then
          TAG_EXISTS_LOCAL=true
        fi
        if git ls-remote --tags origin "refs/tags/$VERSION" | grep -q "refs/tags/$VERSION"; then
          TAG_EXISTS_REMOTE=true
        fi

        if [ "$RELEASE_EXISTS" = true ] || [ "$TAG_EXISTS_LOCAL" = true ] || [ "$TAG_EXISTS_REMOTE" = true ]; then
          print_error "Release or tag $VERSION already exists. Installed apps may have it; use a new version."
          exit 1
        fi

        TAURI_CONF="$PROJECT_ROOT/frontend/src-tauri/tauri.conf.json"
        PACKAGE_JSON="$PROJECT_ROOT/frontend/package.json"
        CARGO_TOML="$PROJECT_ROOT/frontend/src-tauri/Cargo.toml"
        PYPROJECT_TOML="$PROJECT_ROOT/backend/pyproject.toml"
        UV_LOCK="$PROJECT_ROOT/backend/uv.lock"
        CARGO_LOCK="$PROJECT_ROOT/frontend/src-tauri/Cargo.lock"

        for required_file in "$TAURI_CONF" "$PACKAGE_JSON" "$CARGO_TOML" "$PYPROJECT_TOML"; do
          if [ ! -f "$required_file" ]; then
            print_error "Required file not found: $required_file"
            exit 1
          fi
        done

        print_warning "This commits the version bump on $CURRENT_BRANCH, then pushes the branch and tag $VERSION."
        if [ "$FORGE" = "github" ]; then
          print_info "The tag starts .github/workflows/release.yml, which publishes the release."
        else
          print_info "The tag triggers your forge's configured release workflow."
        fi
        if ! confirm "Continue?"; then
          print_info "Release cancelled."
          exit 0
        fi

        print_info "Updating version files..."
        sed_in_place "s/\"version\": \"[^\"]*\"/\"version\": \"$VERSION_NUMBER\"/" "$TAURI_CONF"
        sed_in_place "s/\"version\": \"[^\"]*\"/\"version\": \"$VERSION_NUMBER\"/" "$PACKAGE_JSON"
        sed_in_place "s/^version = \"[^\"]*\"/version = \"$VERSION_NUMBER\"/" "$CARGO_TOML"
        sed_in_place "s/^version = \"[^\"]*\"/version = \"$VERSION_NUMBER\"/" "$PYPROJECT_TOML"

        if [ -f "$UV_LOCK" ] && command_exists uv; then
          (cd "$PROJECT_ROOT/backend" && uv lock --no-upgrade --native-tls >/dev/null 2>&1 || uv lock --native-tls >/dev/null 2>&1)
        fi

        if [ -f "$CARGO_LOCK" ] && command_exists cargo; then
          CARGO_PACKAGE_NAME="$(awk '
            /^\[package\]/ { in_package=1; next }
            /^\[/ { in_package=0 }
            in_package && /^name[[:space:]]*=/ {
              value=$0
              sub(/^[^=]*=[[:space:]]*\"/, "", value)
              sub(/\".*$/, "", value)
              print value
              exit
            }
          ' "$CARGO_TOML")"
          (cd "$PROJECT_ROOT/frontend/src-tauri" && cargo update --package "$CARGO_PACKAGE_NAME" >/dev/null 2>&1 || cargo generate-lockfile >/dev/null 2>&1)
        fi

        VERSION_FILES=("$TAURI_CONF" "$PACKAGE_JSON" "$CARGO_TOML" "$PYPROJECT_TOML")
        if [ -f "$UV_LOCK" ]; then VERSION_FILES+=("$UV_LOCK"); fi
        if [ -f "$CARGO_LOCK" ]; then VERSION_FILES+=("$CARGO_LOCK"); fi
        git add -- "${VERSION_FILES[@]}"

        if [ -n "$(git diff --cached --name-only -- "${VERSION_FILES[@]}")" ]; then
          git commit -m "chore: bump version to $VERSION_NUMBER" -- "${VERSION_FILES[@]}"
          git push origin "$CURRENT_BRANCH"
        else
          print_warning "No version changes detected; continuing to tag creation."
        fi

        RELEASES_DIR="$PROJECT_ROOT/dev/RELEASES"
        RELEASE_FILE="$RELEASES_DIR/RELEASE_${VERSION}.md"
        mkdir -p "$RELEASES_DIR"
        if [ -f "$RELEASE_FILE" ]; then
          RELEASE_NOTES="$(cat "$RELEASE_FILE")"
          git add "$RELEASE_FILE"
          if [ -n "$(git diff --cached --name-only -- "$RELEASE_FILE")" ]; then
            git commit -m "docs: add release notes for $VERSION" -- "$RELEASE_FILE"
            git push origin "$CURRENT_BRANCH"
          fi
        else
          print_warning "Release notes not found: $RELEASE_FILE"
          RELEASE_NOTES="Release $VERSION"
        fi

        TEMP_NOTES_FILE="$(mktemp)"
        printf '%s\n' "$RELEASE_NOTES" > "$TEMP_NOTES_FILE"
        git tag -a "$VERSION" -F "$TEMP_NOTES_FILE"
        rm -f "$TEMP_NOTES_FILE"
        git push origin "$VERSION"

        print_success "Release $VERSION triggered successfully."
        if [ "$FORGE" = "github" ] && [ -n "$REPO_NAME" ]; then
          print_info "Actions:  https://github.com/$REPO_NAME/actions"
          print_info "Release:  https://github.com/$REPO_NAME/releases/tag/$VERSION"
        else
          print_info "Tag $VERSION pushed to origin ($SAFE_REMOTE_URL)."
        fi
    """).lstrip("\n")


# ---------------------------------------------------------------------------
# Main logic
# ---------------------------------------------------------------------------

def parse_port_range(value: str) -> tuple[int, int]:
    parts = value.split("-")
    if len(parts) != 2:
        raise argparse.ArgumentTypeError(f"Expected PORT_START-PORT_END, got: {value}")
    try:
        start, end = int(parts[0]), int(parts[1])
    except ValueError:
        raise argparse.ArgumentTypeError(f"Ports must be integers: {value}")
    if start > end or start < 1 or end > 65535:
        raise argparse.ArgumentTypeError(f"Invalid port range: {value}")
    return start, end


def build_context(args: argparse.Namespace) -> dict:
    port_start, port_end = parse_port_range(args.port_range)
    django_apps = [a.strip() for a in args.django_apps.split(",") if a.strip()]
    app_slug = re.sub(r"[^a-z0-9]+", "-", args.app_name.lower()).strip("-")
    if not app_slug:
        app_slug = args.app_id.rsplit(".", 1)[-1].lower().replace("_", "-")
    crate_name = re.sub(r"[^a-z0-9_]", "_", args.app_id.rsplit(".", 1)[-1].lower())
    return {
        "crate_name": crate_name,
        "has_templates": (args.project_root / "templates").is_dir(),
        "app_name": args.app_name,
        "app_id": args.app_id,
        "app_slug": app_slug,
        "artifact_name": app_slug,
        "port_start": port_start,
        "port_end": port_end,
        "django_apps": django_apps,
        "settings_module": args.settings_module,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Scaffold Tauri + Django + React integration files"
    )
    parser.add_argument(
        "--project-root", required=True, type=Path,
        help="Path to the project root directory",
    )
    parser.add_argument("--app-name", required=True, help="Human-readable app name")
    parser.add_argument(
        "--app-id", required=True,
        help="Reverse-domain app identifier (e.g. com.example.myapp)",
    )
    parser.add_argument(
        "--port-range", default="8000-8010",
        help="Backend port range as START-END (default: 8000-8010)",
    )
    parser.add_argument(
        "--django-apps", default="api",
        help="Comma-separated Django app names for PyInstaller hidden imports",
    )
    parser.add_argument(
        "--settings-module", default="config.settings.base",
        help="Django settings module path (default: config.settings.base)",
    )
    parser.add_argument(
        "--dry-run", action="store_true",
        help="Show what would be created without writing files",
    )
    parser.add_argument(
        "--force", action="store_true",
        help="Overwrite existing files",
    )
    args = parser.parse_args()

    project_root = args.project_root.resolve()
    if not project_root.is_dir():
        print(f"Error: project root does not exist: {project_root}", file=sys.stderr)
        return 2

    if re.search(r'["\\\n]', args.app_name):
        parser.error("--app-name must not contain quotes or backslashes")
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+", args.app_id):
        parser.error("--app-id must be a reverse-domain identifier such as com.example.myapp")
    try:
        ctx = build_context(args)
    except argparse.ArgumentTypeError as exc:
        parser.error(str(exc))
    templates = get_templates(ctx)

    created = []
    skipped = []
    would_create = []

    for rel_path, content in templates:
        target = project_root / rel_path

        if args.dry_run:
            marker = "exists" if target.exists() else "new"
            would_create.append((rel_path, marker))
            continue

        if target.exists() and not args.force:
            skipped.append(rel_path)
            continue

        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

        if rel_path.endswith(".sh"):
            target.chmod(target.stat().st_mode | 0o755)

        created.append(rel_path)

    # Report
    if args.dry_run:
        print(f"\nDry run: {len(would_create)} files would be processed\n")
        for path, marker in would_create:
            print(f"  [{marker:>6}]  {path}")
        print()
        return 0

    if created:
        print(f"\nCreated {len(created)} files:\n")
        for path in created:
            print(f"  + {path}")

    if skipped:
        print(f"\nSkipped {len(skipped)} existing files (use --force to overwrite):\n")
        for path in skipped:
            print(f"  ~ {path}")

    print("\n--- Next steps ---")
    print("1. cd frontend && bun add axios @tauri-apps/api @tauri-apps/plugin-opener && bun add -d @tauri-apps/cli")
    print("2. cd backend && uv add django djangorestframework django-cors-headers waitress && uv add --dev pyinstaller")
    print("3. Create icons from one PNG: cd frontend && bunx tauri icon path/to/icon.png")
    print("4. Add the URLs to Django:")
    print('     path("api/health/", health_check)')
    print('     path("api/updates/check/", check_update)')
    print('     path("api/updates/settings/", update_settings)')
    print('     path("api/updates/install/", install_update)')
    print("5. Add the CORS, CSRF, session and DRF settings shown in SKILL.md")
    print("6. Make the login response return the session key, and store it only in the desktop app")
    print("7. Render LoadingScreen until it calls onReady, and place UpdateButton in the menu")
    print("8. Check the result: python3 validate.py --project-root . --fix-suggestions")
    print("scripts/start.sh (macOS/Linux) or scripts/start.ps1 (Windows) runs Django and React. scripts/release.sh X.Y.Z publishes a release.")
    print()

    return 0


if __name__ == "__main__":
    sys.exit(main())
