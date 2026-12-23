"""Audit current OMP artifacts; --require-complete also enforces the full inventory."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess


ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--require-complete', action='store_true')
parser.add_argument('--output', type=Path, default=ROOT / 'reports/omp-readiness/evidence-audit.json')
args = parser.parse_args()


def git(*arguments):
    return subprocess.check_output(['git', *arguments], cwd=ROOT, text=True).strip()


def contained_file(directory, name):
    path = (directory / name).resolve()
    if not path.is_relative_to(directory.resolve()):
        raise ValueError(f'Path escapes evidence/source directory: {name}')
    if not path.is_file():
        raise ValueError(f'Missing file: {path}')
    return path


def check_hash(directory, name, expected):
    actual = hashlib.sha256(contained_file(directory, name).read_bytes()).hexdigest()
    if actual != expected:
        raise ValueError(f'SHA256 mismatch: {directory / name}')


ledger = json.loads((ROOT / 'dev/omp/readiness/omp-package-readiness.json').read_text())
entries = {entry['path']: entry for entry in ledger['packages']}
if len(entries) != len(ledger['packages']):
    raise ValueError('Duplicate package paths in readiness inventory')
tracked_packages = set()
for filename in git('ls-files', '--', '*package.json').splitlines():
    path = Path(filename)
    if path.name != 'package.json':
        continue
    top_level = len(path.parts) == 2 and path.parts[0].startswith(('pi-extension-', 'pi-package-', 'pi-skill-', 'pi-utils'))
    vendored = len(path.parts) == 4 and path.parts[:2] == ('pi-package-skill-lifecycle', 'vendor')
    if top_level or vendored:
        tracked_packages.add(path.parent.as_posix())
if tracked_packages != set(entries):
    raise ValueError(f'Inventory differs from tracked package directories: missing={sorted(tracked_packages - set(entries))}, stale={sorted(set(entries) - tracked_packages)}')
applicable = {name: entry for name, entry in entries.items() if entry['applicable']}
rows, errors = [], []
for metadata in sorted((ROOT / 'reports/omp-readiness/screenshots').glob('*/provenance.json')):
    try:
        record = json.loads(metadata.read_text())
        candidates = [name for name in applicable if Path(name).name == metadata.parent.name]
        if len(candidates) != 1:
            raise ValueError(f'Cannot uniquely associate evidence with inventory: {metadata}')
        package = candidates[0]
        source = ROOT / package
        if git('status', '--porcelain', '--untracked-files=all', '--', package):
            raise ValueError(f'Uncommitted package source: {package}')
        tree = git('rev-parse', 'HEAD:' + package)
        if record.get('packageTree') != tree:
            raise ValueError(f'Current package tree mismatch: {package}')
        manifest = json.loads((source / 'package.json').read_text())
        if record.get('version') != manifest['version']:
            raise ValueError(f'Current package version mismatch: {package}')
        artifacts = record.get('artifactSha256', {})
        if not artifacts:
            raise ValueError(f'No artifact hashes: {package}')
        for name, expected in artifacts.items():
            check_hash(metadata.parent, name, expected)
        screenshots = record.get('screenshots', [])
        if not screenshots:
            raise ValueError(f'No screenshots: {package}')
        for name in screenshots:
            if name not in artifacts or not contained_file(metadata.parent, name).read_bytes().startswith(b'\x89PNG\r\n\x1a\n'):
                raise ValueError(f'Unhashed or invalid PNG: {package}/{name}')
        source_count = 0
        mappings = ['sourceSha256', 'sourceFilesSha256', 'packageFilesSha256', 'instructionSha256', 'policySha256']
        if package == 'pi-utils':
            mappings.append('utilityFilesSha256')
        if package == 'pi-extension-tools':
            mappings.append('consumerFilesSha256')
        for field in mappings:
            hashes = record.get(field, {})
            if not isinstance(hashes, dict):
                raise ValueError(f'{field} must map source file paths to SHA256 digests: {package}')
            for name, expected in hashes.items():
                relative = name.removeprefix(package + '/')
                check_hash(source, relative, expected)
                source_count += 1
        if record.get('skillSha256'):
            skills = list((source / 'skills').glob('*/SKILL.md'))
            if len(skills) != 1:
                raise ValueError(f'Single-skill hash has ambiguous source: {package}')
            check_hash(source, str(skills[0].relative_to(source)), record['skillSha256'])
            source_count += 1
        rows.append({'package': package, 'version': record['version'], 'packageTree': tree,
                     'screenshots': screenshots, 'artifactHashesChecked': len(artifacts),
                     'sourceHashesChecked': source_count, 'reviewStatus': applicable[package]['status']})
    except (ValueError, OSError, KeyError, subprocess.CalledProcessError) as error:
        errors.append({'metadata': str(metadata.relative_to(ROOT)), 'error': str(error)})
covered = {row['package'] for row in rows}
missing = sorted(set(applicable) - covered)
unreviewed = sorted(name for name, entry in applicable.items() if entry['status'] != 'verified-local')
complete = not errors and not missing and not unreviewed
result = {'revision': git('rev-parse', 'HEAD'), 'status': 'complete' if complete else 'partial',
          'inventoryCount': len(entries), 'applicableCount': len(applicable), 'packageCount': len(rows),
          'pngCount': sum(len(row['screenshots']) for row in rows),
          'missingEvidence': missing, 'reviewIncomplete': unreviewed, 'errors': errors, 'packages': rows,
          'scope': 'Current clean package trees, versions, recorded source/artifact hashes and PNG signatures. Runtime assertions and review findings require their recorded independent evidence.'}
args.output.parent.mkdir(parents=True, exist_ok=True)
args.output.write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({key: value for key, value in result.items() if key not in ['packages', 'missingEvidence', 'reviewIncomplete']}))
if errors:
    raise SystemExit(1)
if args.require_complete and not complete:
    raise SystemExit(2)
