"""Actual slash dispatch, private plugin state, fixture transport and unmodified PTY captures.

Run through env -i in a private user/network namespace with loopback only.
Usage: verify-host.py PACKAGE UTILS PI_NODE_MODULES OUT [omp|pi] [SCENARIO]
"""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pty
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import termios
import textwrap
import time

PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
package, utils, pi_modules, out = map(lambda value: Path(value).resolve(), sys.argv[1:5])
host = sys.argv[5] if len(sys.argv) > 5 else 'omp'
scenario = sys.argv[6] if len(sys.argv) > 6 else 'selective'
assert host in ['omp', 'pi']
assert not out.exists(), 'Use a new output directory to preserve every attempt'
out.mkdir(parents=True)
scratch = Path(tempfile.mkdtemp(prefix='upgrade-host-'))
home, work, agent, store, bins = [scratch / name for name in ['home', 'work', 'home/.omp/agent', 'home/.omp/plugins', 'bin']]
for directory in [home, work, agent, store, bins]: directory.mkdir(parents=True, exist_ok=True)
shutil.copytree(package, scratch / 'package', ignore=shutil.ignore_patterns('node_modules'))
shutil.copytree(utils, scratch / 'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
(scratch / 'node_modules/@firstpick').mkdir(parents=True)
(scratch / 'node_modules/@firstpick/pi-utils').symlink_to(scratch / 'pi-utils', target_is_directory=True)
# Reuse only public installed code, never host settings, notes, credentials or sessions.
for path in pi_modules.iterdir():
    destination = scratch / 'node_modules' / path.name
    if path.name != '@firstpick': destination.symlink_to(path, target_is_directory=path.is_dir())

plugins = {'@fixture/alpha': '1.0.0', 'fixture-beta': '1.5.0', 'fixture-current': '3.0.0',
           'fixture-newer': '4.0.0', 'fixture-local': '0.0.1', 'fixture-git': '0.1.0', 'fixture-linked': '0.0.2'}
deps = {'@fixture/alpha': '^1.0.0', 'fixture-beta': '1.5.0', 'fixture-current': '~3.0.0',
        'fixture-newer': 'next', 'fixture-local': 'file:../local', 'fixture-git': 'github:fixture/plugin'}
latest = {'@fixture/alpha': '2.0.0', 'fixture-beta': '2.5.0', 'fixture-current': '3.0.0', 'fixture-newer': '3.0.0'}
if scenario == 'empty': plugins, deps = {}, {}
if scenario == 'current':
    plugins = {'fixture-current': '3.0.0', 'fixture-newer': '4.0.0'}
    deps = {'fixture-current': '~3.0.0', 'fixture-newer': 'next'}
for name, version in plugins.items():
    target = store / 'node_modules' / name
    target.mkdir(parents=True)
    (target / 'package.json').write_text(json.dumps({'name': name, 'version': version, 'omp': {'extensions': []}}) + '\n')
# A real host-owned config-only local link must be excluded even though list calls it npm.
if 'fixture-linked' in plugins:
    target = store / 'node_modules/fixture-linked'
    local = scratch / 'local-plugin'
    shutil.move(target, local)
    target.symlink_to(local, target_is_directory=True)
(store / 'package.json').write_text(json.dumps({'name': 'omp-plugins', 'private': True, 'dependencies': deps}) + '\n')
(store / 'omp-plugins.lock.json').write_text(json.dumps({'plugins': {
    name: {'version': version, 'enabled': name != 'fixture-beta', 'enabledFeatures': []} for name, version in plugins.items()
}, 'settings': {}}) + '\n')

models = {'providers': {'fixture': {'api': 'openai-completions', 'baseUrl': 'http://127.0.0.1:9/v1',
    'apiKey': 'private-fixture-only', 'models': [{'id': 'probe', 'name': 'Offline update fixture', 'reasoning': False,
    'input': ['text'], 'contextWindow': 128000, 'maxTokens': 128,
    'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}}]}}}
(agent / 'models.yml').write_text(json.dumps(models))
# Explicitly disable every built-in provider; this fixture never sends a model request.
# This list is fixture policy, not a copy of any user configuration.
disabled = ['factory-droid','lm-studio','commandcode','huggingface','mistral','moonshot','qwen-portal','nanogpt',
    'nvidia','deepseek','ollama-cloud','openai','together','xai','xiaomi','xiaomi-token-plan-ams','xiaomi-token-plan-cn',
    'xiaomi-token-plan-sgp','zai','amazon-bedrock','minimax-code','minimax-code-cn','azure','minimax','minimax-cn',
    'modular','cloudflare-ai-gateway','google-vertex','anthropic','cerebras','google','groq','charm-hyper','kilo',
    'venice','zenmux','alibaba-coding-plan','ollama','llama.cpp','apple','litellm']
(agent / 'config.yml').write_text(json.dumps({'disabledProviders': disabled, 'composer': {'predictions': False},
    'marketplace': {'autoUpdate': 'off'}, 'telemetry': {'otlpExportEnabled': False},
    'startup': {'checkUpdate': False}, 'update': {'auto': False}}))
pi_settings = {'enabledProviders': ['fixture'], 'packages': ['npm:@fixture/alpha@^1.0.0', 'npm:fixture-beta@1.5.0',
    'npm:fixture-current', str(scratch / 'local-plugin')]}
if scenario == 'empty': pi_settings['packages'] = []
if scenario == 'current': pi_settings['packages'] = ['npm:fixture-current']
(agent / 'settings.json').write_text(json.dumps(pi_settings) + '\n')
(agent / 'models.json').write_text(json.dumps(models))
if host == 'pi':
    pi_store = agent / 'npm'
    shutil.copytree(store, pi_store, symlinks=True)
    for name, version in plugins.items():
        manifest = pi_store / 'node_modules' / name / 'package.json'
        # Match Pi's real managed-install location so startup performs no installation.
        if manifest.is_file() and not manifest.parent.is_symlink():
            manifest.write_text(json.dumps({'name': name, 'version': version, 'pi': {'extensions': []}}) + '\n')
    store = pi_store
fixture_config = {'omp': OMP_BIN, 'latest': latest, 'scenario': scenario, 'store': str(store), 'requests': str(out / 'requests.jsonl')}
fixture = scratch / 'fixture.json'; fixture.write_text(json.dumps(fixture_config))
fixture_program = '''#!/usr/bin/python3
import json, os, subprocess, sys
from pathlib import Path
config = json.loads(Path(os.environ['UPGRADE_FIXTURE']).read_text())
name = Path(sys.argv[0]).name; args = sys.argv[1:]
request = {'executable':name,'argv':args,'cwd':os.getcwd()}
code, stdout, stderr = 0, '', ''
scenario = config['scenario']; store = Path(config['store'])
if name == 'bash':
    result = subprocess.run(['/usr/bin/bash','--noprofile','--norc','-c',args[-1]],capture_output=True,timeout=20)
    code,stdout,stderr=result.returncode,result.stdout.decode(),result.stderr.decode()
elif name == 'npm':
    assert len(args)==4 and args[0]=='view' and args[2:]==['version','--json'], args
    package=args[1]
    if scenario=='lookup-failure' and package=='fixture-beta': code,stderr=6,'fixture registry unavailable for beta'
    elif scenario=='malformed-latest' and package=='fixture-beta': stdout='not JSON'
    else: stdout=json.dumps(config['latest'][package])+'\\n'
elif name == 'omp':
    if args==['plugin','list','--json']:
        if scenario=='malformed-list': stdout='[]'
        else:
            result=subprocess.run([config['omp'],*args],capture_output=True,timeout=20)
            code,stdout,stderr=result.returncode,result.stdout.decode(),result.stderr.decode()
    else:
        assert len(args)==4 and args[:2]==['plugin','upgrade'] and args[3]=='--json', args
        package=args[2]
        if scenario=='update-failure' and package=='fixture-beta': code,stderr=9,'fixture installer refused beta'
        else:
            target=store/'node_modules'/package/'package.json'
            data=json.loads(target.read_text()); previous=data['version']; data['version']=config['latest'][package]
            target.write_text(json.dumps(data)+'\\n')
            stdout=json.dumps({'upgraded':package,'from':previous,'to':data['version'],'changed':True})+'\\n'
elif name == 'pi':
    assert args[0]=='install',args
    if args[-1]=='--dry-run':
        package=args[1]
        stdout='Already installed' if package=='npm:fixture-current' else 'Fixture preview would update'
    else:
        assert args[1] in ['npm:@fixture/alpha@latest','npm:fixture-beta@latest'], args
        package=args[1][4:].rsplit('@',1)[0]
        if scenario=='update-failure' and package=='fixture-beta': code,stderr=9,'fixture installer refused beta'
        else:
            target=store/'node_modules'/package/'package.json'; data=json.loads(target.read_text())
            data['version']=config['latest'][package];target.write_text(json.dumps(data)+'\\n');stdout='Fixture install completed'
else: raise AssertionError(name)
request.update({'exit':code,'stdout':stdout,'stderr':stderr})
with open(config['requests'],'a') as log: log.write(json.dumps(request)+'\\n')
sys.stdout.write(stdout);sys.stderr.write(stderr);sys.exit(code)
'''
dispatch_start = fixture_program.index("if name == 'bash':")
dispatch_end = fixture_program.index("request.update(")
fixture_program = (fixture_program[:dispatch_start] +
    "with open(config['requests']+'.starts','a') as log: log.write(json.dumps(request)+'\\n')\ntry:\n" +
    textwrap.indent(fixture_program[dispatch_start:dispatch_end], '    ') +
    "except BaseException as error:\n    code,stderr=18,type(error).__name__+': '+str(error)\n" + fixture_program[dispatch_end:])
for name in ['omp', 'npm', 'pi', 'bash']:
    executable = bins / name
    executable.write_text(fixture_program); executable.chmod(0o755)
if scenario == 'missing-host': (bins / 'omp').unlink()
if scenario == 'missing-npm': (bins / 'npm').unlink()
# With no executable in this private directory, omit system npm/omp from PATH too.
path = str(bins) if scenario in ['missing-host', 'missing-npm'] else str(bins) + ':/usr/bin:/bin'
env = {'HOME': str(home), 'PATH': path, 'TMPDIR': os.environ['TMPDIR'], 'PYTHONDONTWRITEBYTECODE': '1',
    'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'),
    'XDG_DATA_HOME': str(home / '.local/share'), 'XDG_STATE_HOME': str(home / '.local/state'),
    'PI_CODING_AGENT_DIR': str(agent), 'OMP_CODING_AGENT_DIR': str(agent), 'OMP_SKIP_SETUP': '1',
    'PI_SKIP_VERSION_CHECK': '1', 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'LANG': 'C.UTF-8',
    'UPGRADE_FIXTURE': str(fixture), 'UPGRADE_EVENTS': str(out / 'events.jsonl'), 'npm_config_update_notifier': 'false',
    'npm_config_audit': 'false', 'npm_config_fund': 'false'}
observer = scratch / 'observer.ts'
observer.write_text('''import {appendFileSync} from "node:fs";
const log = (event) => appendFileSync(process.env.UPGRADE_EVENTS, JSON.stringify(event)+"\\n");
export default function(pi) {
 pi.on("session_start", (_event, ctx) => {
  log({type:"start",mode:ctx.mode});
  ctx.ui.notify("PRIVATE_FIXTURE_READY", "info");
 });
 pi.on("session_shutdown", ()=>log({type:"shutdown"}));
}''')
command = [OMP_BIN, '--offline', '--no-skills', '--no-rules', '--no-context-files', '--no-lsp',
    '--no-title', '--motion', 'none', '--model', 'fixture/probe', '--thinking', 'off', '-e', str(observer)]
commands = []
if host == 'omp':
    cmd = [command[0], 'plugin', 'link', str(scratch / 'package')]
    result = subprocess.run(cmd, cwd=work, env=env, capture_output=True, timeout=20)
    (out / 'link.stdout').write_bytes(result.stdout); (out / 'link.stderr').write_bytes(result.stderr)
    commands.append({'argv': cmd, 'exit': result.returncode, 'cwd': str(work), 'environment': env})
    assert result.returncode == 0, result.stderr
else:
    command = [PI_BIN, '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-themes',
        '--provider', 'fixture', '--model', 'probe', '--thinking', 'off', '-e', str(scratch / 'package/index.ts'), '-e', str(observer)]

def snapshot():
    paths = list(store.rglob('package.json')) + [store / 'omp-plugins.lock.json', agent / 'settings.json', agent / 'config.yml']
    return {str(p.relative_to(scratch)): p.read_text() for p in paths if p.is_file()}

before = snapshot()
(out / 'before.json').write_text(json.dumps(before, indent=2))
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 46, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
raw = bytearray(); actions = []; frames = []; stage = 0; deadline = time.monotonic() + 60; pause = 0

def events():
    file = out / 'events.jsonl'
    return [json.loads(line) for line in file.read_text().splitlines()] if file.exists() else []

def send(keys):
    actions.append({'afterBytes': len(raw), 'stdinHex': keys.hex(), 'elapsed': time.monotonic() - began})
    os.write(master, keys)

def frame(name):
    file = name + '.ansi'; (out / file).write_bytes(raw)
    frames.append({'raw': file, 'png': name + '.png'})

finished = False; failure = None; began = time.monotonic()
try:
    while time.monotonic() < deadline:
        ready, _, _ = select.select([master], [], [], 0.1)
        if ready:
            try: data = os.read(master, 65536)
            except OSError: break
            if not data: break
            raw.extend(data)
        plain = re.sub(rb'\x1b\[[0-?]*[ -/]*[@-~]', b'', raw).decode('utf8', errors='replace')
        if stage == 0 and 'PRIVATE_FIXTURE_READY' in plain:
            pause = time.monotonic() + 0.4; stage = 1
        if stage == 1 and time.monotonic() >= pause:
            # Capture host startup writes separately from extension-command mutations.
            (out / 'startup.json').write_text(json.dumps(snapshot(), indent=2))
            before = snapshot(); (out / 'command-before.json').write_text(json.dumps(before, indent=2))
            send(b'/extensions-update all\r' if scenario in ['all','lookup-failure','malformed-latest','update-failure','current','empty','missing-host','missing-npm','malformed-list','reload-yes'] else b'/extensions-update\r')
            stage = 2
        picker = b'Select OMP plugin updates' if host == 'omp' else b'Extension updates (Space=toggle'
        if stage == 2 and picker in raw:
            # Wait for the host to finish the first native render before saving a frame or sending input.
            pause = time.monotonic() + 0.35; stage = 3
        if stage == 3 and time.monotonic() >= pause:
            frame('selection')
            if scenario == 'escape': send(b'\x1b')
            elif scenario == 'zero': send(b'\x13' if host == 'omp' else b'\r')
            else:
                send(b'\r' if host == 'omp' else b' ')
                pause = time.monotonic() + 0.2; stage = 4
                continue
            stage = 5
        if stage == 4 and time.monotonic() >= pause:
            frame('selected')
            send(b'\x13' if host == 'omp' else b'\r'); stage = 5
        terminal = any(text in plain for text in ['extensions-update finished.', 'No extensions selected.', 'Update cancelled.',
            'No registry-installed', 'All checked npm', 'All npm-installed', 'No npm:', 'List OMP plugins:', 'No updates found'])
        if stage >= 2 and terminal and not finished:
            finished = True; pause = time.monotonic() + 0.5; stage = 6
        if stage == 6 and time.monotonic() >= pause:
            frame('summary')
            if re.search(r'extensions-update finished\. Updated: [1-9]', plain):
                # Native reload dialog defaults to Yes. Navigate to No unless the scenario explicitly tests Yes.
                if scenario != 'reload-yes': send(b'\x1b[B')
                pause = time.monotonic() + 0.2; stage = 7
            else: send(b'/quit\r'); stage = 9
        if stage == 7 and time.monotonic() >= pause:
            send(b'\r'); pause = time.monotonic() + 0.8; stage = 8
        if stage == 8 and time.monotonic() >= pause:
            frame('after-reload-choice'); send(b'/quit\r'); stage = 9
        if process.poll() is not None: break
    if not finished: raise AssertionError('No expected command outcome before deadline')
    if process.poll() is None: process.wait(timeout=15)
except BaseException as error:
    failure = repr(error)
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGKILL); process.wait(timeout=5)
    os.close(master)
    (out / 'terminal.ansi').write_bytes(raw)
    after = snapshot(); (out / 'after.json').write_text(json.dumps(after, indent=2))
    commands.append({'argv': command, 'environment': env, 'cwd': str(work), 'exit': process.returncode})
    (out / 'provenance.json').write_text(json.dumps({'host': host, 'scenario': scenario, 'scratch': str(scratch),
        'columns': 140, 'rows': 46, 'frames': frames, 'commands': commands, 'actions': actions, 'failure': failure,
        'scope': 'Real host dispatch and list; synthetic offline npm lookup and upgrade transport, no registry installation',
        'sourceSha256': {str(p.relative_to(package)): hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file() and 'node_modules' not in p.parts}}, indent=2) + '\n')
if failure: raise AssertionError(failure)
requests = [json.loads(line) for line in (out / 'requests.jsonl').read_text().splitlines()] if (out / 'requests.jsonl').exists() else []
starts = [json.loads(line) for line in (out / 'requests.jsonl.starts').read_text().splitlines()] if (out / 'requests.jsonl.starts').exists() else []
assert len(starts) == len(requests), 'Every fixture request needs a completed result'
updates = [r['argv'][2] if host == 'omp' else r['argv'][1] for r in requests if r['executable'] == host and
    ((host == 'omp' and r['argv'][:2] == ['plugin','upgrade']) or (host == 'pi' and r['argv'][0] == 'install' and '--dry-run' not in r['argv']))]
expected = [] if scenario in ['empty','current','escape','zero','malformed-list','missing-host','missing-npm'] else (
    ['@fixture/alpha'] if scenario in ['selective','lookup-failure','malformed-latest'] else ['@fixture/alpha','fixture-beta'])
if host == 'pi': expected = ['npm:' + name + '@latest' for name in expected]
assert updates == expected, (updates, expected)
for request in requests: assert request['cwd'] == str(work), request
for key, value in before.items():
    changed = next((name for name in ['@fixture/alpha', 'fixture-beta'] if key.endswith('/'+name+'/package.json') and
        (name if host == 'omp' else 'npm:'+name+'@latest') in expected and not (scenario == 'update-failure' and name == 'fixture-beta')), None)
    if changed:
        expected_bytes = json.loads(value); expected_bytes['version'] = latest[changed]
        assert after[key] == json.dumps(expected_bytes) + '\n', (key, after[key])
    else: assert after[key] == value, key
if host == 'omp' and scenario not in ['missing-host','malformed-list']:
    for request in requests:
        if request['executable'] == 'npm': assert request['argv'][1] not in ['fixture-local','fixture-linked','fixture-git','@firstpick/pi-extension-upgrade-extensions']
choices = [{'result': 'Yes' if scenario == 'reload-yes' else 'No', 'evidence': 'recorded native dialog input and PTY frames'}] if updates else []
if updates:
    if scenario == 'reload-yes': assert ('Reloaded session' if host == 'omp' else 'Reloaded') in plain
    if scenario == 'update-failure':
        assert 'fixture-beta' in plain and ('fixture installer refused beta' in plain if host == 'omp' else 'Failed to update fixture-beta' in plain)
        assert 'extensions-update finished. Updated: 1/2' in plain
    else: assert 'extensions-update finished. Updated: '+str(len(expected))+'/'+str(len(expected)) in plain
    assert 'Reload '+('OMP' if host == 'omp' else 'Pi')+' now?' in plain
    assert any(frame['raw']=='after-reload-choice.ansi' for frame in frames)
if host == 'omp' and scenario in ['lookup-failure','malformed-latest']: assert 'Skip fixture-beta:' in plain
if host == 'omp' and scenario == 'missing-npm': assert 'lookup(s) failed' in plain and 'Executable not found' in plain
if host == 'omp' and scenario == 'missing-host': assert 'List OMP plugins:' in plain and 'Executable not found' in plain
if host == 'omp' and scenario == 'malformed-list': assert 'expected npm and marketplace arrays' in plain
assert process.returncode == 0, process.returncode
(out / 'result.json').write_text(json.dumps({'pass': True, 'host': host, 'scenario': scenario, 'updates': updates,
    'exactArgvAndCwd': True, 'independentFinalBytes': True, 'reloadChoices': choices, 'noExternalInference': True}, indent=2) + '\n')
print(json.dumps({'pass': True, 'host': host, 'scenario': scenario, 'updates': updates}))
