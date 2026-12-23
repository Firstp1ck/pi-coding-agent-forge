"""Keep saved review results and current inventory coverage distinct."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest


GENERATOR = Path(__file__).resolve().parents[1] / 'build-screenshot-index.py'


class ScreenshotIndexTests(unittest.TestCase):
    def setUp(self):
        self.scratch = tempfile.TemporaryDirectory(prefix='omp-gallery-test-')
        self.addCleanup(self.scratch.cleanup)
        self.root = Path(self.scratch.name)
        (self.root / 'dev/omp').mkdir(parents=True)
        (self.root / 'dev/omp/readiness').mkdir(parents=True)
        shutil.copy2(GENERATOR, self.root / 'dev/omp/build-screenshot-index.py')
        self.ledger = {'ompVersion': '19.2.1', 'packages': [
            {'path': 'pi-first', 'applicable': True, 'status': 'verified-local'},
        ]}
        self.audit = {'status': 'complete', 'revision': 'saved-revision', 'pngCount': 1,
                      'errors': [], 'missingEvidence': [], 'reviewIncomplete': [],
                      'packages': [{'package': 'pi-first', 'version': '0.1.0',
                                    'reviewStatus': 'verified-local', 'screenshots': ['screen.png']}]}

    def generate(self):
        ledger = self.root / 'dev/omp/readiness/omp-package-readiness.json'
        ledger.write_text(json.dumps(self.ledger))
        audit = self.root / 'audit.json'
        audit.write_text(json.dumps(self.audit))
        output = self.root / 'custom output/index.html'
        result = subprocess.run(
            [sys.executable, str(self.root / 'dev/omp/build-screenshot-index.py'),
             '--audit', str(audit), '--output', str(output)],
            cwd=self.root, env=os.environ, capture_output=True, text=True, timeout=10,
        )
        return result, output

    def test_new_inventory_package_prevents_stale_complete_label(self):
        self.ledger['packages'].append(
            {'path': 'pi-second', 'applicable': True, 'status': 'verified-local'})
        result, output = self.generate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(json.loads(result.stdout)['complete'])
        self.assertIn('Incomplete: 1 of 2', output.read_text())
        self.assertIn('<li>pi-second</li>', output.read_text())

    def test_later_review_does_not_upgrade_saved_package_version(self):
        self.audit['status'] = 'partial'
        self.audit['packages'][0]['reviewStatus'] = 'screenshots-verified-review-pending'
        self.audit['reviewIncomplete'] = ['pi-first']
        result, output = self.generate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)['verified'], 0)
        self.assertIn('0.1.0 · screenshots-verified-review-pending', output.read_text())

    def test_removed_applicable_package_requires_a_new_audit(self):
        self.ledger['packages'][0]['applicable'] = False
        result, _output = self.generate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('outside current applicable inventory: pi-first', result.stderr)
        self.assertNotIn('Traceback', result.stderr)

    def test_duplicate_audit_rows_are_rejected(self):
        self.audit['packages'].append(dict(self.audit['packages'][0]))
        result, _output = self.generate()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('duplicate package rows', result.stderr)

    def test_complete_requires_coverage_reviews_and_clean_audit(self):
        result, output = self.generate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(json.loads(result.stdout)['complete'])
        self.assertIn('Complete: 1 of 1', output.read_text())
        for field, value in [('errors', [{'error': 'Missing evidence'}]),
                             ('missingEvidence', ['pi-first']),
                             ('reviewIncomplete', ['pi-first'])]:
            with self.subTest(field=field):
                self.audit[field] = value
                result, _output = self.generate()
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertFalse(json.loads(result.stdout)['complete'])
                self.audit[field] = []

    def test_working_file_checks_do_not_clear_missing_acceptance(self):
        self.audit['status'] = 'partial'
        self.audit['errors'] = [{'error': 'Uncommitted package source: pi-first'}]
        self.audit['packages'] = []
        self.audit['pngCount'] = 0
        self.audit['workingTreeRevalidation'] = {
            'summary': 'Delivery passed; <acceptance> remains open.',
            'report': 'reports/current files/report.md',
            'screenshots': ['reports/current files/prompt.png'],
        }
        result, output = self.generate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(json.loads(result.stdout)['complete'])
        self.assertEqual(json.loads(result.stdout)['verified'], 0)
        html = output.read_text()
        self.assertIn('Incomplete: 0 of 1', html)
        self.assertIn('Delivery passed; &lt;acceptance&gt; remains open.', html)
        self.assertIn('../reports/current%20files/report.md', html)
        self.assertIn('1 supplementary prompt captures', html)
        self.assertIn('Uncommitted package source: pi-first', html)

    def test_registry_observation_preserves_incomplete_local_acceptance(self):
        self.audit['status'] = 'partial'
        self.audit['packages'][0]['reviewStatus'] = 'review-pending'
        self.audit['reviewIncomplete'] = ['pi-first']
        self.audit['registryPrerequisites'] = {
            'summary': 'Published ranges checked; <local review> is separate.',
            'checkedAt': '2026-11-29T14:20:00Z',
            'report': 'reports/release gates/report.md',
        }
        result, output = self.generate()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(json.loads(result.stdout)['complete'])
        self.assertEqual(json.loads(result.stdout)['verified'], 0)
        html = output.read_text()
        self.assertIn('Published ranges checked; &lt;local review&gt; is separate.', html)
        self.assertIn('../reports/release%20gates/report.md', html)
        self.assertIn('2026-11-29T14:20:00Z', html)
        self.assertIn('0.1.0 · review-pending', html)


if __name__ == '__main__':
    unittest.main()
