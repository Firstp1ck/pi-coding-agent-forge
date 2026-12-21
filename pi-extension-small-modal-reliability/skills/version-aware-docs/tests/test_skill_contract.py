import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKILL = (ROOT / "SKILL.md").read_text(encoding="utf-8")
SCRIPT = ROOT / "scripts" / "dep_version.py"


class VersionAwareDocsSkillContractTests(unittest.TestCase):
    def test_portable_contract_and_adapter_boundary(self):
        self.assertRegex(SKILL, r"^---\s*\n[\s\S]*?name:\s*version-aware-docs[\s\S]*?license:\s*MIT[\s\S]*?\n---")
        core, marker, adapter = SKILL.partition("## Pi Adapter")
        self.assertEqual(marker, "## Pi Adapter")
        self.assertNotIn("reliability_evidence", core)
        self.assertIn("reliability_evidence", adapter)

    def test_exact_version_safety_and_routing(self):
        for phrase in ["manifest range alone", "cross-major", "feature flags", "lockfile", "conflict"]:
            self.assertIn(phrase, SKILL)
        routing = json.loads((ROOT / "tests" / "routing.json").read_text(encoding="utf-8"))
        self.assertEqual(routing["skill"], "version-aware-docs")
        self.assertFalse(set(routing["should_trigger"]) & set(routing["should_not_trigger"]))


class DependencyVersionTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def write(self, path, text):
        file = self.root / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_text(text, encoding="utf-8")

    def run_script(self, name):
        result = subprocess.run([sys.executable, "-B", str(SCRIPT), name, "--dir", str(self.root)], capture_output=True, text=True, timeout=30)
        return result.returncode, json.loads(result.stdout)

    def npm(self, locked, installed):
        self.write("package.json", json.dumps({"dependencies": {"zod": "^3.0.0"}}))
        self.write("package-lock.json", json.dumps({"packages": {"node_modules/zod": {"version": locked}}}))
        self.write("node_modules/zod/package.json", json.dumps({"version": installed}))

    def test_matching_npm_versions(self):
        self.npm("3.23.8", "3.23.8")
        code, data = self.run_script("zod")
        self.assertEqual((code, data["exactVersion"]), (0, "3.23.8"))

    def test_lock_and_installed_conflict(self):
        self.npm("3.23.8", "3.22.0")
        code, data = self.run_script("zod")
        self.assertEqual((code, data["exactVersion"], data["exactVersions"]), (1, None, ["3.22.0", "3.23.8"]))

    def test_manifest_range_is_not_an_exact_version(self):
        self.write("package.json", json.dumps({"dependencies": {"zod": "^3.0.0"}}))
        self.write("pnpm-lock.yaml", "lockfileVersion: 9\n")
        code, data = self.run_script("zod")
        self.assertEqual((code, data["exactVersion"]), (1, None))
        self.assertIn("pnpm-lock.yaml", data["notRead"][0])

    @unittest.skipIf(sys.version_info < (3, 11), "tomllib needs Python 3.11")
    def test_cargo_and_python(self):
        self.write("Cargo.toml", '[dependencies]\nserde = { version = "1", features = ["derive"] }\n')
        self.write("Cargo.lock", '[[package]]\nname = "serde"\nversion = "1.0.210"\n')
        self.write("pyproject.toml", '[project]\nname = "x"\ndependencies = ["Typing_Extensions>=4"]\n')
        self.write("uv.lock", '[[package]]\nname = "typing-extensions"\nversion = "4.12.2"\n')
        self.assertEqual(self.run_script("serde")[1]["exactVersion"], "1.0.210")
        code, data = self.run_script("typing.extensions")
        self.assertEqual((code, [entry["kind"] for entry in data["found"]]), (0, ["declared", "locked"]))

    def test_broken_lockfile_is_reported(self):
        self.write("package-lock.json", "{")
        code, data = self.run_script("zod")
        self.assertEqual(code, 1)
        self.assertIn("package-lock.json", data["notRead"][0])


if __name__ == "__main__":
    unittest.main()
