import base64
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[1]
PIXEL = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUB"
    "AScY42YAAAAASUVORK5CYII="
)


class GalleryTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.output = self.directory / "gallery.html"
        (self.directory / "screen.png").write_bytes(PIXEL)
        self.row = dict(app="Demo", page="Home", size="Phone", theme="Dark",
                        current="screen.png")

    def render(self, rows, *options):
        manifest = self.directory / "captures.json"
        manifest.write_text(json.dumps({"captures": rows}), encoding="utf-8")
        return subprocess.run(
            [sys.executable, ROOT / "scripts/render.py", manifest, self.output, *options],
            capture_output=True, text=True, timeout=10,
        )

    def test_self_contained_current_report(self):
        label = "</script><script>alert(1)</script>"
        result = self.render([dict(self.row, app=label)])
        self.assertEqual(result.returncode, 0, result.stderr)
        html = self.output.read_text(encoding="utf-8")
        self.assertNotIn(label, html)
        self.assertNotIn("screen.png", html)
        self.assertIn("data:image/png;base64," + base64.b64encode(PIXEL).decode(), html)
        self.assertEqual((self.directory / "screen.png").read_bytes(), PIXEL)

    def test_variants_and_original_pair_format(self):
        row = self.row.copy()
        row.update(before=row.pop("current"), after="screen.png", frames=[[0, 0, 100, 8]])
        self.assertEqual(self.render([row]).returncode, 0)
        result = self.render([dict(row, variant=v) for v in ["A", "B"]], "--inline")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('class="inline"', self.output.read_text(encoding="utf-8"))

    def test_bad_input_preserves_previous_report(self):
        self.output.write_text("previous", encoding="utf-8")
        for rows in [
            [], [self.row, self.row], [dict(self.row, app=" ")],
            [dict(self.row, current="missing.png")], [dict(self.row, current="bad.txt")],
            [self.row, dict(self.row, variant="B")], [dict(self.row, after="screen.png")],
            [dict(self.row, frames=[[0, 0, 10, 10]])],
            [dict(app="App", page="Home", size="Phone", theme="Dark", before="screen.png")],
            [dict(app="App", page="Home", size="Phone", theme="Dark",
                  before="screen.png", after="screen.png", frames=[[98, 0, 5, 5]])],
        ]:
            with self.subTest(rows=rows):
                self.assertNotEqual(self.render(rows).returncode, 0)
                self.assertEqual(self.output.read_text(encoding="utf-8"), "previous")
