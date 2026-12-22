import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).parents[1] / "skills/code-security/scripts/scan_secrets.py"
# Built at runtime, so that this file itself holds no token.
TOKEN = "ghp_" + "aB3dE6gH9jK2mN5pQ8sT1vW4yZ7bC0eF3hJ6"


def git(repo, *args):
    subprocess.run(["git", "-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                   check=True, capture_output=True)


def scan(*args, env=None):
    r = subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, timeout=60, env=env)
    return r, json.loads(r.stdout) if r.stdout else None


class ScanSecrets(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.repo = temp.name
        git(self.repo, "init", "-q")

    def write(self, name, text):
        Path(self.repo, name).write_text(text)

    @unittest.skipUnless(shutil.which("gitleaks"), "gitleaks is not installed")
    def test_finds_removed_and_ignored_secrets_without_printing_them(self):
        self.write("app.py", f'token = "{TOKEN}"\n')
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "add")
        self.write("app.py", "token = None\n")
        self.write(".gitignore", ".env\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "remove")
        self.write(".env", f"GITHUB_TOKEN={TOKEN}\n")
        r, data = scan(self.repo)
        self.assertEqual(r.returncode, 1)
        self.assertNotIn(TOKEN, r.stdout + r.stderr)
        by_place = {f["where"]: f for f in data["findings"]}
        self.assertEqual((by_place["files"]["file"], by_place["files"]["git"]), (".env", "ignored"))
        self.assertEqual(by_place["history"]["file"], "app.py")
        self.assertFalse(by_place["history"]["on_remote_branch"])

    @unittest.skipUnless(shutil.which("gitleaks"), "gitleaks is not installed")
    def test_clean_repository(self):
        self.write("app.py", "print(1)\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "add")
        r, data = scan(self.repo)
        self.assertEqual((r.returncode, data["findings"]), (0, []))

    def test_missing_scanner_is_not_a_clean_result(self):
        tools = Path(self.repo, "bin")
        tools.mkdir()
        os.symlink(shutil.which("git"), tools / "git")
        r, data = scan(self.repo, env={"PATH": str(tools)})
        self.assertEqual(r.returncode, 2)
        self.assertIn("not run", data["scans"]["files"])

    def test_missing_directory(self):
        self.assertEqual(scan(self.repo + "/nope")[0].returncode, 2)


if __name__ == "__main__":
    unittest.main()
