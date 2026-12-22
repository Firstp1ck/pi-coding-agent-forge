import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SKILL_DIR / "scripts" / "validate_deck.py"
ASSETS = SKILL_DIR / "assets"


class ValidateDeckTests(unittest.TestCase):
    def run_check(self, html, source=None):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ("lab-qc-theme.css", "lab-qc-deck.js"):
                shutil.copy(ASSETS / name, root)
            (root / "deck.html").write_text(html, encoding="utf-8")
            command = [sys.executable, str(SCRIPT), str(root / "deck.html")]
            if source is not None:
                (root / "notes.md").write_text(source, encoding="utf-8")
                command += ["--source", str(root / "notes.md")]
            result = subprocess.run(command, capture_output=True, text=True, timeout=30)
        return result.returncode, json.loads(result.stdout)

    def test_untouched_template_fails(self):
        code, report = self.run_check((ASSETS / "starter-template.html").read_text(encoding="utf-8"))
        self.assertEqual(code, 1)
        self.assertEqual({item["rule"] for item in report["errors"]}, {"missing-file", "empty-element"})

    def test_filled_template_passes_and_lists_unsupported_numbers(self):
        html = (ASSETS / "starter-template.html").read_text(encoding="utf-8")
        html = re.sub(r"\s*<img [^>]*>", "", html)
        html = re.sub(r"<!--.*?-->", "1.200 Proben, 0,5 % und 37 °C", html)
        code, report = self.run_check(html, "1200 Proben mit 0.5 % Abweichung")
        self.assertEqual((code, report["slides"], report["errors"]), (0, 2, []))
        self.assertEqual(report["numbers_not_in_source"], ["37"])

    def test_external_file_and_untitled_slide_fail(self):
        code, report = self.run_check(
            '<html lang="en"><head><script src="https://example.com/x.js"></script></head>'
            '<body><section class="slide"><p>Text</p></section></body></html>'
        )
        self.assertEqual(code, 1)
        self.assertEqual(
            sorted(item["rule"] for item in report["errors"]),
            ["external-file", "language", "no-data-title", "no-heading", "no-print-style"],
        )


if __name__ == "__main__":
    unittest.main()
