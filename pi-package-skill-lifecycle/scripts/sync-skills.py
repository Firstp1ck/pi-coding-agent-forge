#!/usr/bin/env python3
"""Generate the OMP inventory from canonical vendors and the enclosing policy."""
import argparse
from pathlib import Path
import shutil
import stat


SKILLS = ('skill-bank-manager', 'skill-creator', 'skill-evaluator', 'skill-refinement-loop')
POLICY = 'references/SKILL-LIFECYCLE-POLICY.md'


def expected_inventory(root):
    expected = {}
    policy = root / POLICY
    for name in SKILLS:
        source = root / 'vendor' / ('pi-skill-' + name) / 'skills' / name
        if not (source / 'SKILL.md').is_file():
            raise ValueError(f'Missing canonical skill: {source}')
        for file in sorted(source.rglob('*')):
            if '__pycache__' in file.parts or file.suffix in ('.pyc', '.pyo'):
                continue
            if file.is_symlink():
                raise ValueError(f'Canonical resource must be a regular file or directory: {file}')
            if not file.is_file():
                continue
            relative = Path(name) / file.relative_to(source)
            data = file.read_bytes()
            if file == source / 'SKILL.md':
                replacements = [(b'../../../../references/SKILL-LIFECYCLE-POLICY.md', POLICY.encode())]
                if name == 'skill-bank-manager':
                    replacements += [
                        (b'(cd ../.. && npm test)', b'(cd ../../vendor/pi-skill-skill-bank-manager && npm test)'),
                        (b'../../scripts/skillbank-audit.ts', b'../../vendor/pi-skill-skill-bank-manager/scripts/skillbank-audit.ts'),
                    ]
                # These are the six user-approved generated-only substitutions.
                for old, new in replacements:
                    if data.count(old) != 1:
                        raise ValueError(f'Expected exactly one {old.decode()!r} in {file}')
                    data = data.replace(old, new)
            expected[relative] = (data, stat.S_IMODE(file.stat().st_mode))
        destination = Path(name) / POLICY
        if destination in expected:
            raise ValueError(f'Generated policy collides with a canonical resource: {destination}')
        expected[destination] = (policy.read_bytes(), stat.S_IMODE(policy.stat().st_mode))
    return expected


def differences(target, expected):
    required_dirs = {parent for file in expected for parent in file.parents if parent != Path('.')}
    issues = []
    if target.is_symlink():
        return ['skills must be a regular directory']
    for file in sorted(target.rglob('*')):
        relative = file.relative_to(target)
        if file.is_symlink():
            issues.append(f'symlink: {relative}')
        elif file.is_dir():
            if relative not in required_dirs:
                issues.append(f'extra directory: {relative}')
        elif relative not in expected:
            issues.append(f'extra file: {relative}')
    for relative, (data, mode) in expected.items():
        file = target / relative
        if not file.is_file() or file.is_symlink():
            issues.append(f'missing regular file: {relative}')
        elif file.read_bytes() != data or stat.S_IMODE(file.stat().st_mode) != mode:
            issues.append(f'changed bytes or mode: {relative}')
    return issues


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--check', action='store_true', help='Fail on missing, extra or changed generated files')
    mode.add_argument('--write', action='store_true', help='Replace the generated inventory with canonical resources')
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    expected = expected_inventory(root)
    target = root / 'skills'
    issues = differences(target, expected)
    if args.check:
        if issues:
            parser.exit(1, '\n'.join(issues) + '\nRun npm run sync:skills to regenerate.\n')
    elif issues:
        # Only this generated tree is disposable; validate every source before replacing it.
        if target.is_symlink():
            target.unlink()
        elif target.exists():
            shutil.rmtree(target)
        for relative, (data, mode) in sorted(expected.items()):
            file = target / relative
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
            file.chmod(mode)
    print(f'{len(SKILLS)} skills, {len(expected)} generated files: ' + ('checked' if args.check else 'synchronized'))


if __name__ == '__main__':
    main()
