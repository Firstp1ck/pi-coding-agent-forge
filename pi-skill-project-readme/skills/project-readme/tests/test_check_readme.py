import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "check_readme.py"
HOME = "/" + "home/"


class CheckReadmeTests(unittest.TestCase):
    def run_check(self, text, *extra):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "GUIDE.md").write_text("# Guide\n\n## Set up\n", encoding="utf-8")
            readme = root / "README.md"
            readme.write_text(text, encoding="utf-8")
            result = subprocess.run([sys.executable, str(SCRIPT), str(readme), *extra], capture_output=True, text=True, timeout=30)
        return result.returncode, json.loads(result.stdout)

    def test_clean_readme_passes(self):
        code, report = self.run_check(
            "# Tool\n\n[Start](#quick-start) [Set up](GUIDE.md#set-up) [Web](https://example.com)\n\n"
            "## Quick start\n\n```bash\n# not a heading\ntool --in " + HOME + "user/file\n```\n\nUse `[x](missing.md)`.\n"
        )
        self.assertEqual((code, report["findings"]), (0, []))

    def test_defects_are_reported_with_their_line(self):
        code, report = self.run_check(
            "# Tool\n\n[A](missing.md) [B](#nowhere) [C](GUIDE.md#nowhere)\n\n### Jump\n\n"
            "{{PURPOSE}}\n\n" + HOME + "alice/tool\n\n# Second\n\n```bash\ntool\n"
        )
        self.assertEqual(code, 1)
        self.assertEqual(
            sorted((item["line"], item["rule"]) for item in report["findings"]),
            [(3, "broken-anchor"), (3, "broken-anchor"), (3, "broken-link"), (5, "heading-jump"), (7, "placeholder"),
             (9, "private-path"), (11, "several-titles"), (13, "unclosed-fence")],
        )

    def test_missing_file_is_a_usage_error(self):
        result = subprocess.run([sys.executable, str(SCRIPT), "/nonexistent/README.md"], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 2)


if __name__ == "__main__":
    unittest.main()
