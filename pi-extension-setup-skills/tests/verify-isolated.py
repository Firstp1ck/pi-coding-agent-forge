"""Run Pi regressions and package checks in a disposable dependency graph."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pi-node-modules', required=True, type=Path)
parser.add_argument('--out', required=True, type=Path)
args = parser.parse_args()
package = Path(__file__).resolve().parents[1]
root = package.parent
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='setup-skills-check-'))
home, work = scratch / 'home', scratch / 'work'
home.mkdir()
work.mkdir()
for name in ['pi-utils', 'pi-extension-tools', package.name]:
    shutil.copytree(root / name, work / name, ignore=shutil.ignore_patterns('node_modules'))
modules = work / 'node_modules'
shutil.copytree(args.pi_node_modules.resolve(), modules, symlinks=True)
# The installed SDK nests the matching AI/core versions; the repository's root AI is older.
ai = modules / '@earendil-works/pi-ai'
shutil.rmtree(ai) if not ai.is_symlink() else ai.unlink()
ai.symlink_to(modules / '@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai', target_is_directory=True)
utils = modules / '@firstpick/pi-utils'
if utils.is_symlink():
    utils.unlink()
elif utils.exists():
    shutil.rmtree(utils)
utils.parent.mkdir(exist_ok=True)
utils.symlink_to(work / 'pi-utils', target_is_directory=True)
env = {'HOME': str(home), 'PATH': os.environ['PATH'], 'TMPDIR': os.environ['TMPDIR'],
       'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'),
       'XDG_DATA_HOME': str(home / '.local/share'), 'PI_CODING_AGENT_DIR': str(home / 'agent'),
       'PI_WEBUI_SETTINGS_FILE': str(home / 'profiles.json'), 'LANG': 'C.UTF-8'}
checks = []
try:
    baseline_command = ['omp', '--no-extensions', '--no-skills', '--no-rules', '--no-context-files', '--no-lsp',
                        '--no-session', '--mode', 'rpc', '-e', str(work / package.name / 'index.ts')]
    baseline = subprocess.run(baseline_command, input='', cwd=work, env=env, text=True, capture_output=True, timeout=45)
    errors = []
    for log in (home / '.omp/logs').glob('*.log'):
        for line in log.read_text().splitlines():
            event = json.loads(line)
            if 'which omp no longer provides' in str(event.get('error', '')):
                errors.append(event)
    (out / 'baseline-loader.json').write_text(json.dumps({'command': baseline_command, 'exitCode': baseline.returncode,
        'observedErrors': errors, 'stdout': baseline.stdout, 'stderr': baseline.stderr}, indent=2) + '\n')
    assert errors, 'Expected pre-adapter Pi UI entry load failure was not observed'
    checks.append({'name': 'baseline-loader-negative', 'command': baseline_command,
                   'exitCode': baseline.returncode, 'expectedLoadErrorObserved': True})
    for name, cmd in [('pi-suite', ['npm', 'test']), ('pack', ['npm', 'pack', '--json', '--pack-destination', str(out)])]:
        result = subprocess.run(cmd, cwd=work / package.name, env=env, text=True, capture_output=True, timeout=180)
        (out / f'{name}.stdout').write_text(result.stdout)
        (out / f'{name}.stderr').write_text(result.stderr)
        checks.append({'name': name, 'command': cmd, 'cwd': str(work / package.name), 'exitCode': result.returncode})
        print(name, result.returncode, flush=True)
        if result.returncode:
            raise RuntimeError(result.stderr[-6000:])
        if name == 'pack':
            data = json.loads(result.stdout)
            archive = data[0] if isinstance(data, list) else next(iter(data.values()))
            files = {entry['path'] for entry in archive['files']}
            assert {'index.ts', 'omp.ts', 'omp-skills.ts', 'README.md', 'TECHNICAL.md', 'DEVELOPMENT.md'} <= files
finally:
    (out / 'verification.json').write_text(json.dumps({'scratch': str(scratch), 'checks': checks}, indent=2) + '\n')
