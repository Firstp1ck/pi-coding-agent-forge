"""Exercise native host commands and provider hooks in retained disposable state.

Run through a resource limiter. No real credentials, inference, or live host state is used.
"""
import argparse
import base64
from compression import zstd
import fcntl
import hashlib
import http.server
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import struct
import subprocess
import tempfile
import termios
import time
import threading

PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--package', type=Path, default=Path(__file__).resolve().parents[1])
parser.add_argument('--linked', action='store_true', help='Check native OMP manifest linking separately from the instrumented hook run')
parser.add_argument('--host', choices=['pi', 'omp'], default='omp')
args = parser.parse_args()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='fast-mode-host-'))
home, work = scratch / 'home', scratch / 'work'
home.mkdir()
work.mkdir()
target = work / 'target'
shutil.copytree(args.package.resolve(), target, ignore=shutil.ignore_patterns('node_modules'))
shutil.copyfile(Path(__file__).with_name('host-observer.ts'), work / 'observer.ts')
env = {'HOME': str(home), 'PATH': os.pathsep.join([str(Path(OMP_BIN).parent), str(Path(PI_BIN).parent), '/usr/bin', '/bin']),
       'TMPDIR': os.environ['TMPDIR'], 'XDG_CONFIG_HOME': str(home / 'config'),
       'XDG_CACHE_HOME': str(home / 'cache'), 'XDG_DATA_HOME': str(home / 'data'),
       'LANG': 'C.UTF-8', 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'OMP_SKIP_SETUP': '1',
       'FAST_RESULT': str(out / 'result.json'), 'PI_CODEX_USE_WEBSOCKETS': '0', 'OMP_CODEX_USE_WEBSOCKETS': '0'}
requests = []

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.send_error(400, "Synthetic server supports SSE only")

    def do_POST(self):
        data = self.rfile.read(int(self.headers['Content-Length']))
        if self.headers.get('Content-Encoding') == 'zstd':
            data = zstd.decompress(data)
        body = json.loads(data)
        requests.append({'path': self.path, 'body': body})
        (out / 'provider-requests.json').write_text(json.dumps(requests, indent=2))
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        if 'BUSY_REFUSAL' in json.dumps(body.get('input', [])):
            time.sleep(2)
        else:
            time.sleep(.4)
        item = {'id': 'msg_fixture', 'type': 'message', 'role': 'assistant', 'status': 'completed',
                'content': [{'type': 'output_text', 'text': 'SYNTHETIC_LOCAL_RESPONSE', 'annotations': []}]}
        response = {'id': 'resp_fixture', 'status': 'completed', 'output': [item],
                    'usage': {'input_tokens': 5, 'output_tokens': 5, 'total_tokens': 10}}
        events = [
            ('response.created', {'response': {'id': 'resp_fixture', 'status': 'in_progress', 'output': []}}),
            ('response.output_item.added', {'output_index': 0, 'item': {**item, 'status': 'in_progress', 'content': []}}),
            ('response.content_part.added', {'item_id': 'msg_fixture', 'output_index': 0, 'content_index': 0, 'part': {'type': 'output_text', 'text': '', 'annotations': []}}),
            ('response.output_text.delta', {'item_id': 'msg_fixture', 'output_index': 0, 'content_index': 0, 'delta': 'SYNTHETIC_LOCAL_RESPONSE'}),
            ('response.output_item.done', {'output_index': 0, 'item': item}),
            ('response.completed', {'response': response}),
        ]
        try:
            for event, data in events:
                self.wfile.write(('event: ' + event + '\ndata: ' + json.dumps({'type': event, **data}) + '\n\n').encode())
                self.wfile.flush()
                time.sleep(.04)
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            requests[-1]['clientDisconnected'] = True

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
agent = home / ('.omp/agent' if args.host == 'omp' else '.pi/agent')
agent.mkdir(parents=True)
prefs = home / 'config/codex-fast-mode/settings.json'
prefs.parent.mkdir(parents=True)
settings = dict(defaultMode='normal', remember='No', models={}, activation='Interactive only',
                confirmation='Never', warnings='First time', footer='Always', startup='Off', warned=[])
prefs.write_text(json.dumps(settings))
jwt = 'fixture.' + base64.urlsafe_b64encode(json.dumps({'https://api.openai.com/auth': {'chatgpt_account_id': 'synthetic-account'}}).encode()).decode().rstrip('=') + '.fixture'
models = [{'id': id, 'name': id, 'contextWindow': 32768, 'maxTokens': 1024, 'reasoning': False, 'input': ['text']} for id in ['gpt-6-astra', 'fixture-other']]
providers = {provider: {'baseUrl': f'http://127.0.0.1:{server.server_port}', 'api': api, 'apiKey': jwt, 'models': models}
             for provider, api in [('openai-codex', 'openai-codex-responses'), ('openai', 'openai-responses')]}
(agent / ('models.yml' if args.host == 'omp' else 'models.json')).write_text(json.dumps({'providers': providers}))
(agent / ('config.yml' if args.host == 'omp' else 'settings.json')).write_text(
    'disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\n' if args.host == 'omp' else '{}')
if args.linked:
    assert args.host == 'omp', '--linked is an OMP-only check'
    env['FAST_LINKED'] = '1'
    link_command = [OMP_BIN, 'plugin', 'link', str(target)]
    linked = subprocess.run(link_command, cwd=work, env=env, text=True, capture_output=True, timeout=30)
    (out / 'link.json').write_text(json.dumps({'command': link_command, 'cwd': str(work), 'env': env,
        'exitCode': linked.returncode, 'stdout': linked.stdout, 'stderr': linked.stderr}, indent=2))
    linked.check_returncode()
command = [OMP_BIN if args.host == 'omp' else PI_BIN, '--no-skills']
if not args.linked:
    command.append('--no-extensions')
if args.host == 'omp':
    command += ['--no-rules', '--no-context-files', '--no-lsp', '--no-title', '--motion', 'none']
else:
    command += ['--no-prompt-templates']
command += ['--provider', 'openai-codex', '--model', 'gpt-6-astra', '-e', str(work / 'observer.ts')]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
raw, actions, frames = bytearray(), [], []
started = time.monotonic()

def drain(seconds=.2):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if select.select([master], [], [], min(.1, max(0, deadline - time.monotonic())))[0]:
            try:
                data = os.read(master, 65536)
            except OSError:
                return
            if not data:
                return
            raw.extend(data)
            if b'\x1b[6n' in data:
                os.write(master, b'\x1b[1;1R')
        elif process.poll() is not None:
            return

def until(text, start=0):
    deadline = time.monotonic() + 30
    while text.encode() not in raw[start:]:
        if process.poll() is not None or time.monotonic() > deadline:
            raise RuntimeError('Terminal missing ' + text)
        drain(.1)
        if (out / 'result.json').exists():
            snapshot_result = json.loads((out / 'result.json').read_text())
            if snapshot_result.get('error'):
                raise RuntimeError(snapshot_result['error'])
    drain(.2)

def submit(text, expect=None):
    start = len(raw)
    actions.append({'seconds': round(time.monotonic() - started, 3), 'input': text, 'expect': expect})
    os.write(master, b'\x15')
    drain(.1)
    os.write(master, text.encode())
    drain(.35)
    os.write(master, b'\r')
    drain(.2)
    if args.host == 'pi' and text.startswith('/fast-mode'):
        # Pi's command completion consumes the first Enter for this command.
        os.write(master, b'\r')
        drain(.2)
    if expect:
        until(expect, start)
    return start

def fixture(text):
    if text in ['new', 'switch', 'branch', 'rewind']:
        count = len(result()['lifecycle'])
        submit('/fixture ' + text)
        wait_result(lambda r: len(r['lifecycle']) > count, text + ' lifecycle')
    else:
        submit('/fixture ' + text, 'FIXTURE_OK ' + text)

def frame(name):
    (out / (name + '.ansi')).write_bytes(raw)
    frames.append({'raw': name + '.ansi', 'png': name + '.png'})

def result():
    return json.loads((out / 'result.json').read_text())

def wait_result(predicate, label):
    deadline = time.monotonic() + 30
    while not predicate(result()):
        if result().get('error'):
            raise RuntimeError(result()['error'])
        if process.poll() is not None or time.monotonic() > deadline:
            raise RuntimeError('Host did not record ' + label)
        drain(.1)
    drain(.5)

def request(name):
    count = len(result()['requests'])
    ends = result().get('agentEnds', 0)
    submit(name)
    wait_result(lambda r: len(r['requests']) == count + 1 and r.get('agentEnds', 0) > ends, name)

def stop_fixture_workers():
    # OMP can detach its worker from the PTY process group.
    def owned():
        for proc in Path('/proc').glob('[0-9]*'):
            try:
                if (proc / 'cmdline').read_bytes().split(b'\0')[:2] != [os.fsencode(OMP_BIN), b'__omp_worker_daemon']:
                    continue
                if os.fsencode('HOME=' + str(home)) in (proc / 'environ').read_bytes().split(b'\0'):
                    yield int(proc.name)
            except OSError:
                continue

    for sig in [signal.SIGTERM, signal.SIGKILL]:
        for pid in owned():
            try:
                os.kill(pid, sig)
            except ProcessLookupError:
                pass
        deadline = time.monotonic() + 2
        while list(owned()) and time.monotonic() < deadline:
            time.sleep(.05)
    assert not list(owned()), 'OMP fixture worker failed to stop'

error = None
try:
    until('FAST_FIXTURE_READY')
    if args.linked:
        submit('/fast-mode status', 'Fast mode: off')
        submit('/fast-mode on', 'Fast mode enabled')
        submit('/fast-mode status', 'Fast mode: on')
        fixture('persist')
        snapshot_result = json.loads((out / 'result.json').read_text())
        states = [e['data'] for e in snapshot_result['entries'] if e.get('customType') == 'codex-fast-mode']
        assert states == [{'mode': 'fast', 'enabled': True}], states
        frame('01-linked-native-command')
        fixture('new')
        submit('/fast-mode status', 'Fast mode: off')
        frame('02-linked-new-session')
    else:
        fixture('assert off')
        request('NORMAL_NO_OVERRIDE')
        submit('/fast-mode on', 'Fast mode enabled')
        fixture('assert on')
        request('FAST_PRIORITY')
        submit('/fast-mode ultrafast', 'Ultrafast selected')
        fixture('assert ultrafast')
        request('ULTRAFAST_TIER')
        frame('01-native-tiers')
        fixture('model other')
        request('ULTRAFAST_OTHER_NO_OVERRIDE')
        submit('/fast-mode status', 'Inactive for the current model')
        fixture('model api')
        request('ULTRAFAST_API_NO_OVERRIDE')
        submit('/fast-mode on', 'Fast mode enabled')
        request('FAST_API_NO_OVERRIDE')
        fixture('model astra')
        count = len(result()['requests'])
        ends = result().get('agentEnds', 0)
        submit('BUSY_REFUSAL')
        wait_result(lambda r: len(r['requests']) == count + 1, 'busy provider hook')
        submit('/fast-mode off', 'cannot be changed while the session is busy')
        wait_result(lambda r: r.get('agentEnds', 0) > ends, 'busy request completion')
        drain(.5)
        fixture('assert on')
        submit('/fast-mode invalid', 'Usage: /fast-mode')
        fixture('assert on')
        frame('02-busy-refusal')
        fixture('mark')
        submit('/fast-mode off', 'Fast mode disabled')
        fixture('rewind')
        fixture('assert on')
        # Persist a new leaf after navigation; reopening follows the host's saved leaf.
        submit('/fast-mode ultrafast', 'Ultrafast selected')
        submit('/fast-mode on', 'Fast mode enabled')
        fixture('new')
        fixture('assert off')
        fixture('switch')
        fixture('assert on')
        fixture('branch')
        fixture('assert off')
        fixture('switch')
        fixture('assert on')
        fixture('legacy false')
        fixture('new')
        fixture('switch')
        fixture('assert off')
        fixture('legacy true')
        fixture('new')
        fixture('switch')
        fixture('assert on')
        fixture('persist')
        submit('/fast-mode status', 'Fast mode: on')
        frame('03-branch-session-restoration')
        submit('/fast-mode-default normal', 'Settings saved')
        submit('/fast-mode-model gpt-6-astra fast', 'Settings saved')
        assert json.loads(prefs.read_text())['models'] == {'gpt-6-astra': 'fast'}
        submit('/fast-mode-settings', 'Per-model preferences')
        submit('/fast-mode-models', 'Supported speeds')
        fixture('new')
        fixture('assert on')
        request('PER_MODEL_DEFAULT')
        snapshot_result = json.loads((out / 'result.json').read_text())
        assert len(snapshot_result['requests']) == 8, len(snapshot_result['requests'])
        assert all(r.get('hostReplacementObserved') for r in snapshot_result['requests'])
        assert len(requests) == 8, len(requests)
        for hook, request_record in zip(snapshot_result['requests'], requests):
            assert hook['after'] == request_record['body'], 'wire body differs from observed hook output'
        refused = [c for c in snapshot_result['commands'] if not c['idle'] or c['args'] == 'invalid']
        assert len(refused) == 2, refused
        assert all(c['before'] == c['after'] for c in refused), refused
        required_events = {'session_start', 'session_tree'}
        if args.host == 'omp':
            required_events |= {'session_switch', 'session_branch'}
        assert required_events <= {e['event']['type'] for e in snapshot_result['lifecycle']}
    submit('/fixture exit')
    process.wait(timeout=10)
    assert process.returncode == 0
except BaseException as exc:
    error = str(exc)
    raise
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
    if args.host == 'omp':
        stop_fixture_workers()
    server.shutdown()
    drain(.1)
    os.close(master)
    (out / 'terminal.ansi').write_bytes(raw)
    sessions = out / 'sessions'
    if (agent / 'sessions').exists():
        shutil.copytree(agent / 'sessions', sessions, dirs_exist_ok=True)
    (out / 'provenance.json').write_text(json.dumps({
        'host': args.host, 'version': subprocess.check_output([args.host, '--version'], env=env, cwd=work, text=True).strip(),
        'command': command, 'cwd': str(work), 'env': env, 'exitCode': process.returncode, 'error': error,
        'columns': 140, 'rows': 52, 'actions': actions, 'frames': frames,
        'sourceFilesSha256': {str(p.relative_to(target)): hashlib.sha256(p.read_bytes()).hexdigest() for p in target.rglob('*') if p.is_file()},
        'boundary': 'Real serialized provider payload; frozen fixture fields added before extension; host effective replacement observed; wire body verified at loopback server',
        'limits': ['No inference', 'No upstream tier acceptance', 'No account eligibility check'],
    }, indent=2) + '\n')
print(json.dumps({'ok': True, 'out': str(out), 'scratch': str(scratch)}))
