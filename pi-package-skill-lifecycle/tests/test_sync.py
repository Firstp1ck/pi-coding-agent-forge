"""The approved exception is six literal path substitutions and four policy files."""
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


class SyncTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='lifecycle-sync-')
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / 'bundle'
        shutil.copytree(ROOT, self.root, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))

    def run_sync(self, flag, expected=0):
        result = subprocess.run(['python3', '-B', str(self.root / 'scripts/sync-skills.py'), flag], capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        return result

    def test_exact_approved_inventory_and_idempotence(self):
        self.run_sync('--write')
        before = {str(f.relative_to(self.root)): (f.read_bytes(), f.stat().st_mode & 0o777) for f in (self.root / 'skills').rglob('*') if f.is_file()}
        self.run_sync('--write')
        self.run_sync('--check')
        after = {str(f.relative_to(self.root)): (f.read_bytes(), f.stat().st_mode & 0o777) for f in (self.root / 'skills').rglob('*') if f.is_file()}
        self.assertEqual(before, after)
        actual = set()
        expected = set()
        for source in (self.root / 'vendor').glob('*/skills/*'):
            for file in source.rglob('*'):
                if not file.is_file():
                    continue
                relative = Path(source.name) / file.relative_to(source)
                expected.add(relative)
                generated = self.root / 'skills' / relative
                data = generated.read_bytes()
                if file.name == 'SKILL.md' and file.parent == source:
                    self.assertEqual(data.count(b'`references/SKILL-LIFECYCLE-POLICY.md`'), 1)
                    data = data.replace(b'`references/SKILL-LIFECYCLE-POLICY.md`', b'`../../../../references/SKILL-LIFECYCLE-POLICY.md`')
                    if source.name == 'skill-bank-manager':
                        self.assertIn(b'(cd ../../vendor/pi-skill-skill-bank-manager && npm test)', data)
                        self.assertIn(b'bun ../../vendor/pi-skill-skill-bank-manager/scripts/skillbank-audit.ts ', data)
                        data = data.replace(b'../../vendor/pi-skill-skill-bank-manager/scripts/skillbank-audit.ts', b'../../scripts/skillbank-audit.ts')
                        data = data.replace(b'(cd ../../vendor/pi-skill-skill-bank-manager && npm test)', b'(cd ../.. && npm test)')
                self.assertEqual(data, file.read_bytes(), str(relative))
            policy = Path(source.name) / 'references/SKILL-LIFECYCLE-POLICY.md'
            expected.add(policy)
            self.assertEqual((self.root / 'skills' / policy).read_bytes(), (self.root / 'references/SKILL-LIFECYCLE-POLICY.md').read_bytes())
        actual = {f.relative_to(self.root / 'skills') for f in (self.root / 'skills').rglob('*') if f.is_file()}
        self.assertEqual(actual, expected)

    def test_reject_missing_extra_changed_and_mode_drift(self):
        skill = self.root / 'skills/skill-bank-manager/SKILL.md'
        for change in ('missing', 'extra', 'changed', 'mode', 'directory', 'symlink'):
            with self.subTest(change=change):
                self.run_sync('--write')
                if change == 'missing': skill.unlink()
                elif change == 'extra': (skill.parent / 'unexpected.txt').write_text('not canonical')
                elif change == 'changed': skill.write_bytes(skill.read_bytes() + b'\nUnapproved wording\n')
                elif change == 'mode': skill.chmod(0o755)
                elif change == 'directory': (skill.parent / 'empty-extra').mkdir()
                else:
                    skill.unlink()
                    skill.symlink_to(self.root / 'vendor/pi-skill-skill-bank-manager/skills/skill-bank-manager/SKILL.md')
                self.run_sync('--check', 1)
        self.run_sync('--write')
        self.run_sync('--check')

    def test_refuse_changed_canonical_replacement_count_before_writing(self):
        self.run_sync('--write')
        file = self.root / 'vendor/pi-skill-skill-evaluator/skills/skill-evaluator/SKILL.md'
        original = file.read_bytes()
        generated = self.root / 'skills/skill-evaluator/SKILL.md'
        before = generated.read_bytes()
        for new in (original.replace(b'../../../../references/SKILL-LIFECYCLE-POLICY.md', b'other-policy.md'), original + b'../../../../references/SKILL-LIFECYCLE-POLICY.md'):
            file.write_bytes(new)
            self.run_sync('--write', 1)
            self.assertEqual(generated.read_bytes(), before)


if __name__ == '__main__':
    unittest.main()
