import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "skills/tauri-django-react/scripts"


def run(script, *args):
    return subprocess.run(
        [sys.executable, "-B", str(SCRIPTS / script), *map(str, args)],
        capture_output=True, text=True, timeout=30,
    )


class ScaffoldAndValidate(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.conf = self.root / "frontend/src-tauri/tauri.conf.json"

    def scaffold(self, *extra):
        result = run("scaffold.py", "--project-root", self.root, "--app-name", "My App",
                     "--app-id", "com.example.myapp", "--port-range", "9000-9002", *extra)
        self.assertEqual(result.returncode, 0, result.stderr)

    def failures(self):
        result = run("validate.py", "--project-root", self.root, "--format", "json")
        found = [r["message"] for rs in json.loads(result.stdout).values() for r in rs if r["status"] == "FAIL"]
        self.assertEqual(result.returncode, 1 if found else 0)
        return found

    def test_generated_project_is_consistent(self):
        self.scaffold()
        self.assertEqual(self.failures(), [])
        for script in self.root.glob("scripts/*.sh"):
            self.assertTrue(script.read_text().startswith("#!/usr/bin/env bash\n"), script)
            subprocess.run(["bash", "-n", script], check=True, timeout=10)
        start_ps1 = self.root / "scripts/start.ps1"
        self.assertTrue(start_ps1.is_file(), "scripts/start.ps1 should be generated")
        self.assertIn("9000", start_ps1.read_text())
        self.assertIn(r's/\"version\": \"[^\"]*\"/', (self.root / "scripts/release.sh").read_text())
        for source in self.root.glob("backend/**/*.py"):
            compile(source.read_text(), str(source), "exec")

    def test_dry_run_writes_nothing(self):
        self.scaffold("--dry-run")
        self.assertEqual(list(self.root.iterdir()), [])

    def test_reports_ports_blocked_by_csp(self):
        self.scaffold()
        self.conf.write_text(self.conf.read_text().replace("http://127.0.0.1:9002", ""))
        self.assertEqual(self.failures(), ["CSP connect-src blocks backend ports 9002"])

    def test_reports_backend_bundled_to_the_wrong_place(self):
        self.scaffold()
        for resources in (["resources/python-backend/**/*"], {"resources/python-backend/**/*": "python-backend"}):
            conf = json.loads(self.conf.read_text())
            conf["bundle"]["resources"] = resources
            self.conf.write_text(json.dumps(conf))
            self.assertEqual(len(self.failures()), 1, resources)

    def test_reports_missing_opener_export(self):
        self.scaffold()
        page = self.root / "frontend/src/link.ts"
        page.write_text('const { open } = await import("@tauri-apps/plugin-opener");\n')
        self.assertIn("frontend/src/link.ts uses 'open', which plugin-opener does not export", self.failures())

    def test_missing_project_is_a_usage_error(self):
        self.assertEqual(run("validate.py", "--project-root", self.root / "none").returncode, 2)


if __name__ == "__main__":
    unittest.main()
