"""Exercise the completion gate against isolated Git repositories."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


AUDITOR = Path(__file__).resolve().parents[1] / 'audit-evidence.py'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK7sAAAAASUVORK5CYII=')


class EvidenceAuditTests(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory(prefix='omp-audit-test-')
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name)
        self.env = {**os.environ, 'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_GLOBAL': os.devnull}
        self.packages = ['pi-skill-first', 'pi-skill-second']
        self.ledger = {'packages': [{'path': name, 'applicable': True, 'status': 'verified-local'}
                                    for name in self.packages]}
        (self.root / 'dev/omp').mkdir(parents=True)
        shutil.copy2(AUDITOR, self.root / 'dev/omp/audit-evidence.py')
        (self.root / '.gitignore').write_text('reports/\n')
        (self.root / 'dev/omp/readiness').mkdir(parents=True)
        self.write_ledger()
        for name in self.packages:
            (self.root / name).mkdir()
            (self.root / name / 'package.json').write_text(json.dumps({'name': name, 'version': '0.1.0'}))
        self.git('init', '--quiet', '--initial-branch=fixture')
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('add', '.')
        self.git('commit', '--quiet', '-m', 'Fixture baseline')

    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.root, env=self.env,
                                       text=True, stderr=subprocess.PIPE, timeout=15).strip()

    def write_ledger(self):
        (self.root / 'dev/omp/readiness/omp-package-readiness.json').write_text(json.dumps(self.ledger))

    def evidence(self, name):
        folder = self.root / 'reports/omp-readiness/screenshots' / name
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'screen.png').write_bytes(PNG)
        metadata = {'version': '0.1.0', 'packageTree': self.git('rev-parse', 'HEAD:' + name),
                    'screenshots': ['screen.png'],
                    'artifactSha256': {'screen.png': hashlib.sha256(PNG).hexdigest()},
                    'sourceSha256': {'package.json': hashlib.sha256((self.root / name / 'package.json').read_bytes()).hexdigest()}}
        path = folder / 'provenance.json'
        path.write_text(json.dumps(metadata))
        return path, metadata

    def audit(self, strict=False):
        output = self.root / 'reports/result.json'
        output.unlink(missing_ok=True)
        args = [sys.executable, str(self.root / 'dev/omp/audit-evidence.py'), '--output', str(output)]
        if strict:
            args.append('--require-complete')
        result = subprocess.run(args, cwd=self.root, env=self.env, capture_output=True, text=True, timeout=20)
        self.assertTrue(output.exists(), result.stderr)
        return result.returncode, json.loads(output.read_text())

    def test_completion_requires_every_package_and_review(self):
        self.evidence(self.packages[0])
        code, result = self.audit()
        self.assertEqual(code, 0)
        self.assertEqual(result['status'], 'partial')
        self.assertEqual(result['missingEvidence'], [self.packages[1]])
        self.assertEqual(self.audit(strict=True)[0], 2)
        self.evidence(self.packages[1])
        self.ledger['packages'][1]['status'] = 'integrated-awaiting-review'
        self.write_ledger()
        code, result = self.audit(strict=True)
        self.assertEqual(code, 2)
        self.assertEqual(result['reviewIncomplete'], [self.packages[1]])
        self.ledger['packages'][1]['status'] = 'verified-local'
        self.write_ledger()
        code, result = self.audit(strict=True)
        self.assertEqual(code, 0)
        self.assertEqual(result['status'], 'complete')
        self.assertEqual(result['packageCount'], 2)

    def test_tampered_artifacts_and_changed_source_block_completion(self):
        path, metadata = self.evidence(self.packages[0])
        self.evidence(self.packages[1])
        (path.parent / 'screen.png').write_bytes(PNG + b'tampered')
        code, result = self.audit(strict=True)
        self.assertEqual(code, 1)
        self.assertIn('SHA256 mismatch', result['errors'][0]['error'])
        (path.parent / 'screen.png').write_bytes(PNG)
        source = self.root / self.packages[0] / 'package.json'
        source.write_text(json.dumps({'name': self.packages[0], 'version': '0.1.1'}))
        code, result = self.audit(strict=True)
        self.assertEqual(code, 1)
        self.assertIn('Uncommitted package source', result['errors'][0]['error'])
        self.git('add', str(source))
        self.git('commit', '--quiet', '-m', 'New package version')
        code, result = self.audit(strict=True)
        self.assertEqual(code, 1)
        self.assertIn('package tree mismatch', result['errors'][0]['error'])
        self.assertEqual(json.loads(path.read_text()), metadata)

    def test_recorded_hash_paths_cannot_escape_their_root(self):
        path, metadata = self.evidence(self.packages[0])
        self.evidence(self.packages[1])
        for field in ['artifactSha256', 'sourceSha256']:
            with self.subTest(field=field):
                altered = {**metadata, field: {'../outside': '0' * 64}}
                path.write_text(json.dumps(altered))
                code, result = self.audit(strict=True)
                self.assertEqual(code, 1)
                self.assertIn('Path escapes', result['errors'][0]['error'])

    def test_present_source_hash_fields_must_be_maps(self):
        path, metadata = self.evidence(self.packages[0])
        self.evidence(self.packages[1])
        fields = ['sourceSha256', 'sourceFilesSha256', 'packageFilesSha256',
                  'instructionSha256', 'policySha256']
        for field in fields:
            for invalid in [None, 'not-a-sha256-map', ['package.json', '0' * 64]]:
                with self.subTest(field=field, invalid=invalid):
                    path.write_text(json.dumps({**metadata, field: invalid}))
                    for strict in [False, True]:
                        code, result = self.audit(strict=strict)
                        self.assertEqual(code, 1)
                        self.assertIn(field, result['errors'][0]['error'])

    def test_source_digest_must_match_after_map_normalization(self):
        path, metadata = self.evidence(self.packages[0])
        self.evidence(self.packages[1])
        path.write_text(json.dumps({**metadata, 'sourceSha256': {'package.json': '0' * 64}}))
        code, result = self.audit(strict=True)
        self.assertEqual(code, 1)
        self.assertIn('SHA256 mismatch', result['errors'][0]['error'])
        path.write_text(json.dumps(metadata))
        code, result = self.audit(strict=True)
        self.assertEqual(code, 0)
        self.assertEqual(result['packages'][0]['sourceHashesChecked'], 1)


if __name__ == '__main__':
    unittest.main()
