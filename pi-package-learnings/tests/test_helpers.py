"""Independent bytes and boundary checks for the shipped CLI helpers."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

SCRIPTS = Path(os.environ.get("LEARNINGS_PACKAGE", Path(__file__).resolve().parents[1])) / "scripts"
STAMP = "2024-01-02T03:04:05+00:00"
NOTE = "# Amber route recovery\n\n- Issue: amber route missing.\n- Solution: restored fixture route.\n"

class FixedDateTime:
    @staticmethod
    def now(_tz): return datetime(2024, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
    fromtimestamp = staticmethod(datetime.fromtimestamp)


def load(name, root):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / (name.replace("_", "-") + ".py"))
    module = importlib.util.module_from_spec(spec)
    with patch.dict(os.environ, {"LEARNINGS_DIR": str(root)}): spec.loader.exec_module(module)
    module.datetime = FixedDateTime
    return module

class Helpers(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="learnings-helper-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "archive"
        self.root.mkdir()
        self.note = self.root / "amber.md"
        self.note.write_text(NOTE)
        os.utime(self.note, (1704164645, 1704164645))

    def test_exact_index_summary_and_manifest_with_source_reference(self):
        sync, summary = load("sync_learnings", self.root), load("summarize_learnings", self.root)
        sync.main(); summary.main()
        digest = hashlib.sha256(NOTE.encode()).hexdigest()
        archive = f"archive/amber-{digest[:12]}.md"
        expected_index = f"# LEARNINGS Index\n\nGenerated: {STAMP}\n\nEntries: 1\n\n- [amber]({archive}) — source: `amber.md`\n"
        expected_summary = f"# LEARNINGS Summary\n\nGenerated: {STAMP}\nArchive root: `{self.root}`\nEntries: 1\n\nUse this file as a routing summary. For actual troubleshooting, read the referenced archive/source file before applying a lesson.\n\n## amber\n\n- Source: `amber.md`\n- Archive: `{archive}`\n- - Issue: amber route missing.\n- - Solution: restored fixture route.\n"
        self.assertEqual((self.root / "INDEX.md").read_text(), expected_index)
        self.assertEqual((self.root / "LEARNINGS-SUMMARY.md").read_text(), expected_summary)
        self.assertEqual((self.root / archive).read_text(), NOTE)
        manifest = json.loads((self.root / "manifest.json").read_text())
        self.assertEqual(manifest, {"generated_at": STAMP, "root": str(self.root), "entries": [{"title": "amber", "source": "amber.md", "archive": archive, "sha256": digest, "bytes": len(NOTE.encode()), "mtime": STAMP}]})
        before = (self.root / "INDEX.md").read_bytes()
        sync.main(); summary.main()
        self.assertEqual((self.root / "INDEX.md").read_bytes(), before)

    def test_symlink_escape_is_refused_without_copying_private_note(self):
        outside = Path(self.tmp.name) / "outside.md"; outside.write_text("private")
        (self.root / "escape.md").symlink_to(outside)
        with self.assertRaisesRegex(SystemExit, "escapes"):
            load("sync_learnings", self.root).main()
        self.assertFalse((self.root / "manifest.json").exists())
        self.assertEqual(outside.read_text(), "private")

    def test_manifest_escape_is_refused(self):
        (self.root / "manifest.json").write_text(json.dumps({"entries": [{"source": "a", "archive": "../outside.md"}]}))
        with self.assertRaisesRegex(SystemExit, "escapes"):
            load("summarize_learnings", self.root).main()
        self.assertFalse((self.root / "LEARNINGS-SUMMARY.md").exists())

    def test_wrapper_through_symlink_honors_explicit_private_root(self):
        entry = Path(self.tmp.name) / "linked-summary"
        entry.symlink_to(SCRIPTS / "learnings-summary")
        env_file = Path(self.tmp.name) / "private.env"
        env_file.write_text(f"LEARNINGS_DIR={Path(self.tmp.name) / 'unselected-archive'}\n")
        env = {**os.environ, "LEARNINGS_DIR": str(self.root), "LEARNINGS_ENV": str(env_file)}
        result = subprocess.run(["bash", str(entry)], env=env, capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / "amber.md").read_text(), NOTE)
        self.assertTrue((self.root / "LEARNINGS-SUMMARY.md").exists())
