"""The search and add command, run against a private archive."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

PACKAGE = Path(os.environ.get("LEARNINGS_PACKAGE", Path(__file__).resolve().parents[1]))
SCRIPT = PACKAGE / "skills/learnings/scripts/learnings.py"
NOTE = """# DHCP lease without default route

- Issue: NetworkManager got a lease, but no default route.
- Tried: Restarted the service.
- Solution: Removed the stale `never-default` setting.
- Verification: `ip route` shows the gateway after a reboot.
"""


class LearningsCli(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="learnings-cli-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "archive"
        self.root.mkdir()

    def run_cli(self, *args, note="", root=None):
        env = {**os.environ, "HOME": self.tmp.name, "LEARNINGS_DIR": str(root or self.root)}
        r = subprocess.run([sys.executable, "-B", str(SCRIPT), *args], input=note, env=env, capture_output=True, text=True, timeout=60)
        return r.returncode, json.loads(r.stdout)

    def test_added_note_is_indexed_and_found(self):
        code, data = self.run_cli("add", note=NOTE)
        self.assertEqual((code, data["index"]), (0, "done"))
        self.assertEqual(Path(data["added"]).read_text(), NOTE)
        self.assertIn("dhcp-lease-without-default-route", (self.root / "LEARNINGS-SUMMARY.md").read_text())
        code, data = self.run_cli("search", "lost default route")
        self.assertEqual((code, data["matches"]), (0, 1))
        self.assertIn("never-default", data["shown"][0]["solution"])

    def test_unverified_note_is_refused(self):
        code, data = self.run_cli("add", note=NOTE.split("- Verification")[0] + "- Verification:\n")
        self.assertEqual((code, data["missing"]), (1, ["Verification"]))
        self.assertEqual(list(self.root.iterdir()), [])

    def test_similar_note_is_refused_unless_distinct(self):
        self.run_cli("add", note=NOTE)
        other = NOTE.replace("# DHCP lease without default route", "# DHCP lease without route on wifi")
        code, data = self.run_cli("add", note=other)
        self.assertEqual((code, len(data["similar"])), (1, 1))
        self.assertEqual(self.run_cli("add", "--distinct", note=other)[0], 0)
        self.assertEqual(self.run_cli("add", "--distinct", note=other)[0], 1)

    def test_search_skips_links_that_leave_the_archive(self):
        outside = Path(self.tmp.name) / "outside.md"
        outside.write_text("private route")
        (self.root / "escape.md").symlink_to(outside)
        self.assertEqual(self.run_cli("search", "private")[0], 1)

    def test_missing_archive(self):
        self.assertEqual(self.run_cli("search", "route", root=self.root / "nope")[0], 2)


if __name__ == "__main__":
    unittest.main()
