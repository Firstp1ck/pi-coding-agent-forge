"""Verify shared utilities in disposable Pi and installed OMP dependency graphs."""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--pi-node-modules', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[2]
args.out.mkdir(parents=True, exist_ok=True)
(args.out / 'omp-result.json').unlink(missing_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='omp-utils-'))
work = scratch / 'work'
home = scratch / 'home'
work.mkdir()
home.mkdir()
agent = home / '.omp/agent'
agent.mkdir(parents=True)
(agent / 'models.yml').write_text(json.dumps({'providers': {'local-fixture': {
    'baseUrl': 'http://127.0.0.1:9/v1', 'api': 'openai-completions', 'apiKey': 'fixture-not-a-secret',
    'models': [{'id': 'local-model', 'name': 'Local fixture', 'contextWindow': 32768,
                'maxTokens': 2048, 'reasoning': False, 'input': ['text']}],
}}}) + '\n')
utils = work / 'pi-utils'
shutil.copytree(root / 'pi-utils', utils, ignore=shutil.ignore_patterns('node_modules'))
modules = work / 'node_modules'
modules.mkdir()
(modules / '@earendil-works').symlink_to(args.pi_node_modules.resolve() / '@earendil-works', target_is_directory=True)
(modules / '@firstpick').mkdir()
(modules / '@firstpick/pi-utils').symlink_to(utils, target_is_directory=True)
env = {'HOME': str(home), 'PATH': os.environ['PATH'], 'TMPDIR': os.environ['TMPDIR'],
       'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'),
       'XDG_DATA_HOME': str(home / '.local/share'), 'TERM': 'xterm-256color', 'LANG': 'C.UTF-8',
       'PI_CODING_AGENT_DIR': str(home / '.omp/agent'), 'OMP_UTILS_TEST_RESULT': str(args.out.resolve() / 'omp-result.json')}
checks = []

def run(name, command, cwd=work, input=None):
    result = subprocess.run(command, cwd=cwd, env=env, input=input, text=True, capture_output=True, timeout=90)
    (args.out / (name + '.stdout')).write_text(result.stdout)
    (args.out / (name + '.stderr')).write_text(result.stderr)
    checks.append({'name': name, 'command': command, 'cwd': str(cwd), 'exitCode': result.returncode})
    return result

try:
    result = run('pi-suite', ['npm', 'test', '--prefix', str(utils)])
    if result.returncode:
        raise RuntimeError('Pi suite failed: ' + result.stderr[-2000:])
    flags = ['omp', '--offline', '--model', 'local-fixture/local-model', '--no-extensions', '--no-skills', '--no-rules', '--no-context-files', '--no-lsp', '--no-session', '--mode', 'rpc']
    # A copied real consumer establishes the original failure without touching its source tree.
    consumer = work / 'pi-extension-tools'
    shutil.copytree(root / 'pi-extension-tools', consumer, ignore=shutil.ignore_patterns('node_modules'))
    result = run('baseline-consumer', flags + ['-e', str(consumer / 'index.ts')], input='')
    errors = []
    for log in (home / '.omp/logs').glob('*.log'):
        for line in log.read_text().splitlines():
            event = json.loads(line)
            if 'imports "@earendil-works/pi-tui"' in str(event.get('error', '')):
                errors.append(event)
    (args.out / 'baseline-errors.json').write_text(json.dumps(errors, indent=2) + '\n')
    if not errors or not any('which omp no longer provides' in event['error'] for event in errors):
        raise RuntimeError('Expected original Pi TUI consumer load failure was not observed')
    source = consumer / 'index.ts'
    source.write_text(source.read_text().replace('@firstpick/pi-utils/scoped-resource-command', '@firstpick/pi-utils/omp/scoped-resource-command'))
    result = run('omp-suite', flags + ['-e', str(consumer / 'index.ts'), '-e', str(utils / 'tests/omp-host.test.ts')], input='')
    if result.returncode or 'Failed to load extension' in result.stderr:
        raise RuntimeError(f'OMP host failed (exit {result.returncode}): ' + result.stderr[-2000:])
    result_file = Path(env['OMP_UTILS_TEST_RESULT'])
    if not result_file.is_file():
        raise RuntimeError('OMP checks failed: native result was not produced. ' + result.stderr[-2000:])
    test_result = json.loads(result_file.read_text())
    if not test_result['ok']:
        raise RuntimeError('OMP checks failed: ' + json.dumps(test_result) + result.stderr[-2000:])
    result = run('pack', ['npm', 'pack', '--dry-run', '--json', str(utils)])
    if result.returncode:
        raise RuntimeError('Package dry run failed')
    archives = json.loads(result.stdout)
    archive = archives[0] if isinstance(archives, list) else archives['@firstpick/pi-utils']
    packed = {item['path'] for item in archive['files']}
    required = {'TECHNICAL.md', 'DEVELOPMENT.md', 'src/omp/picker.mjs', 'src/omp/scoped-resource-command.mjs',
                'src/omp/tui-setup-option-selector.mjs', 'src/omp/tui-resource-selector.mjs', 'src/omp/tui-model-profile-selector.mjs'}
    if not required <= packed:
        raise RuntimeError('Package omits required files: ' + str(required - packed))
    print(json.dumps({'ok': True, 'scratch': str(scratch), 'results': test_result['results']}))
finally:
    (args.out / 'verification.json').write_text(json.dumps({'revision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(), 'scratch': str(scratch), 'isolatedHome': str(home), 'checks': checks}, indent=2) + '\n')
