"""Capture actual OMP selector interactions and loopback provider skill access."""
import argparse
import fcntl
import hashlib
import http.server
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
import tempfile
import termios
import threading
import time

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', required=True, type=Path)
args = parser.parse_args()
package = Path(__file__).resolve().parents[1]
root = package.parent
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='setup-skills-omp-'))
home, work = scratch / 'home', scratch / 'work'
agent = home / '.omp/agent'
agent.mkdir(parents=True)
work.mkdir()
for name in ['pi-utils', package.name]:
    shutil.copytree(root / name, work / name, ignore=shutil.ignore_patterns('node_modules'))
modules = work / 'node_modules/@firstpick'
modules.mkdir(parents=True)
(modules / 'pi-utils').symlink_to(work / 'pi-utils', target_is_directory=True)
for name in ['alpha', 'beta', 'native-off']:
    directory = agent / 'skills' / name
    directory.mkdir(parents=True)
    (directory / 'SKILL.md').write_text(f'---\nname: {name}\ndescription: Local {name} fixture instructions.\n---\n{name.upper()}_FULL_INSTRUCTION_SENTINEL\n')
linked = work / 'linked-skills'
(linked / 'skills/linked/references').mkdir(parents=True)
(linked / 'package.json').write_text(json.dumps({'name': 'fixture-linked-skills', 'version': '1.0.0', 'omp': {'skills': ['./skills']}}))
(linked / 'skills/linked/SKILL.md').write_text('---\nname: linked\ndescription: Linked package skill for actual OMP verification.\n---\nLINKED_FULL_INSTRUCTION_SENTINEL\nRead references/detail.md when needed.\n')
(linked / 'skills/linked/references/detail.md').write_text('SELECTED_REFERENCE_SENTINEL\n')
settings = home / 'shared-profiles.json'
settings.write_text(json.dumps({'unrelated': 'preserve-me', 'resourceDefaults': {'skills': {'enabledSkills': ['alpha', 'temporarily-unavailable']}}}))
(agent / 'config.yml').write_text('disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\nskills:\n  enableSkillCommands: true\n  ignoredSkills:\n    - native-off\n')
requests = []


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        requests.append(body)
        messages = body['messages']
        user_index = max(i for i, message in enumerate(messages) if message['role'] == 'user')
        user = str(messages[user_index]['content'])
        results = [message for message in messages[user_index + 1:] if message['role'] == 'tool']
        paths = []
        if 'READ_ALLOWED' in user:
            paths = ['skill://linked', 'skill://linked/references/detail.md']
        elif 'READ_NO_SKILLS' in user:
            paths = ['skill://linked']
        elif 'READ_DISABLED' in user:
            paths = ['skill://alpha', str(agent / 'skills/alpha/SKILL.md'), '~/'+str((agent / 'skills/alpha/SKILL.md').relative_to(home)), '@skill://alpha', (agent / 'skills/alpha/SKILL.md').as_uri(), str(agent / 'skills/alpha/SKILL.md')+':1-2', 'skill://linked;skill://alpha']
        if paths and not results:
            calls = [{'index': i, 'id': f'fixture-{len(requests)}-{i}', 'type': 'function',
                      'function': {'name': 'read', 'arguments': json.dumps({'path': path})}} for i, path in enumerate(paths)]
            delta, finish = {'role': 'assistant', 'tool_calls': calls}, 'tool_calls'
        else:
            systems = '\n'.join(str(message['content']) for message in messages if message['role'] in ['system', 'developer'])
            if results:
                text = 'ACTUAL_READ_RESULTS\n' + '\n'.join(str(message['content']) for message in results)
            elif 'LINKED_FULL_INSTRUCTION_SENTINEL' in user:
                text = 'ACTUAL_SKILL_BODY_RECEIVED\n' + user
            else:
                sections = re.findall(r'<skills>[\s\S]*?</skills>', systems)
                text = 'ACTUAL_PROVIDER_SKILL_LIST\n' + ('\n'.join(sections) or 'No skills listed')
            delta, finish = {'role': 'assistant', 'content': text}, 'stop'
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for chunk_delta, chunk_finish in [(delta, None), ({}, finish)]:
            chunk = {'id': 'fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'fixture',
                     'choices': [{'index': 0, 'delta': chunk_delta, 'finish_reason': chunk_finish}]}
            self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n')
        self.wfile.flush()


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
model = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
    'apiKey': 'local-fixture-only', 'api': 'openai-completions', 'models': [{'id': 'fixture', 'name': 'Local scripted fixture',
    'reasoning': False, 'input': ['text'], 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0},
    'contextWindow': 128000, 'maxTokens': 4096}]}}}
(agent / 'models.yml').write_text(json.dumps(model))
observer = work / 'observer.ts'
observer.write_text('''import { readFileSync } from "node:fs";
import { getActiveSkills } from "@oh-my-pi/pi-coding-agent";
export default function(pi) {
  pi.on("session_start", (_event,ctx) => ctx.ui.notify("SKILLS_FIXTURE_READY", "info"));
  pi.on("agent_end", (_event,ctx) => ctx.ui.notify("FIXTURE_TURN_DONE", "info"));
  pi.registerCommand("fixture-state", { description: "Inspect actual fixture state", handler: async (_args,ctx) => {
    const entries = ctx.sessionManager.getBranch().filter(e=>e.type==="custom" && e.customType==="webui-skills-config");
    ctx.ui.notify("ACTUAL_FIXTURE_STATE " + JSON.stringify({loaded:getActiveSkills().map(s=>s.name), entries:entries.map(e=>e.data), defaults:JSON.parse(readFileSync(process.env.PI_WEBUI_SETTINGS_FILE,"utf8"))}),"info");
  }});
  pi.registerCommand("fixture-exit", { description: "Exit disposable OMP", handler: async (_args,ctx)=>ctx.shutdown() });
}
''')
env = {'HOME': str(home), 'PATH': os.environ['PATH'], 'TMPDIR': os.environ['TMPDIR'],
       'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'),
       'XDG_DATA_HOME': str(home / '.local/share'), 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor',
       'LANG': 'C.UTF-8', 'PI_WEBUI_SETTINGS_FILE': str(settings), 'OMP_SKIP_SETUP': '1'}
link_commands = []
for source in [work / package.name, linked]:
    command = ['omp', 'plugin', 'link', str(source)]
    result = subprocess.run(command, env=env, cwd=work, text=True, capture_output=True, timeout=30)
    link_commands.append({'command': command, 'exitCode': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr})
    assert result.returncode == 0
command = ['omp', '--offline', '--no-lsp', '--no-title', '--no-context-files', '--no-rules',
           '--motion', 'none', '--model', 'fixture/fixture', '--thinking', 'off', '--tools', 'read', '-e', str(observer)]
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
raw = bytearray()
actions, frames, runs = [], [], []
started = time.monotonic()


def drain(seconds):
    until = time.monotonic() + seconds
    while time.monotonic() < until:
        ready, _, _ = select.select([master], [], [], min(0.1, max(0, until - time.monotonic())))
        if ready:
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
            raise RuntimeError('Terminal did not display: ' + text)
        drain(0.1)
    drain(0.4)


def send(data, label):
    actions.append({'seconds': round(time.monotonic() - started, 3), 'action': label, 'bytes': data.decode('utf8')})
    os.write(master, data)
    drain(0.3)


def frame(name):
    (out / (name + '.ansi')).write_bytes(raw)
    frames.append({'raw': name + '.ansi', 'png': name + '.png'})


def await_exit():
    deadline = time.monotonic() + 45
    while process.poll() is None:
        if time.monotonic() > deadline:
            raise TimeoutError('OMP did not exit within 45 seconds')
        drain(0.1)
    runs.append({'command': process.args, 'exitCode': process.returncode, 'termination': 'Fixture-requested SIGTERM', 'expectedExit': process.returncode in (0, -signal.SIGTERM, 128 + signal.SIGTERM)})
    assert process.returncode in (0, -signal.SIGTERM, 128 + signal.SIGTERM)


def finish_session():
    actions.append({'seconds': round(time.monotonic() - started, 3), 'action': 'Gracefully terminate only this disposable OMP process group', 'signal': 'SIGTERM'})
    os.killpg(process.pid, signal.SIGTERM)
    await_exit()


def restart(extra, label):
    global master, process
    finish_session()
    os.close(master)
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
    actions.append({'action': label, 'command': command + extra})
    process = subprocess.Popen(command + extra, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    os.close(slave)
    start = len(raw)
    until('SKILLS_FIXTURE_READY', start)


def assert_list(body, expected):
    system = '\n'.join(str(m['content']) for m in body['messages'] if m['role'] in ['system', 'developer'])
    sections = re.findall(r'<skills>[\s\S]*?</skills>', system)
    actual = re.findall(r'<skill name="([^"]+)">', '\n'.join(sections))
    assert actual == expected, actual


def open_selection(scope=b'\r'):

    start = len(raw)
    send(b'/firstpick-skills\r', 'Open OMP-specific profile command')
    until('Skills setup', start)
    send(scope, 'Choose scope')
    send(b'\r', 'Edit selection')
    until('Skills Configuration', start)


error = None
try:
    until('SKILLS_FIXTURE_READY')
    send(b'/skills\r', 'Verify built-in /skills dispatch')
    until('Skill registry (skills.omp.sh) commands:')
    frame('01-native-skills-command')
    open_selection()
    send(b'\x18', 'Disable all in the unsaved draft')
    send(b'linked', 'Search the linked package skill')
    send(b'\r', 'Enable linked in the draft')
    frame('02-search-unsaved-draft')
    send(b'\x03', 'Cancel entire flow without saving')
    start = len(raw)
    send(b'/fixture-state\r', 'Read actual branch and shared defaults after cancellation')
    until('ACTUAL_FIXTURE_STATE', start)
    assert b'"entries":[]' in raw[start:]
    open_selection()
    send(b'\x18', 'Disable all skills in session draft')
    send(b'linked', 'Search linked skill')
    send(b'\r', 'Enable linked')
    send(b'\x13', 'Save session selection explicitly')
    until('saved.')
    start = len(raw)
    send(b'/fixture-state\r', 'Read saved actual session profile')
    until('ACTUAL_FIXTURE_STATE', start)
    assert b'"enabledSkills":["linked","temporarily-unavailable"]' in raw[start:] or b'"enabledSkills":["temporarily-unavailable","linked"]' in raw[start:]
    frame('03-saved-session')
    before = len(requests)
    start = len(raw)
    send(b'/skill:alpha\r', 'Attempt disabled explicit skill command')
    until('disabled or unavailable', start)
    assert len(requests) == before
    send(b'PROBE_SELECTION\r', 'Send a real prompt to the loopback provider')
    until('ACTUAL_PROVIDER_SKILL_LIST')
    until('FIXTURE_TURN_DONE')
    frame('04-provider-selected-list')
    start = len(raw)
    send(b'/skill:linked preserve multiword arguments\r', 'Invoke selected linked skill with arguments')
    until('ACTUAL_SKILL_BODY_RECEIVED', start)
    until('FIXTURE_TURN_DONE', start)
    frame('05-selected-instructions')
    start = len(raw)
    send(b'READ_ALLOWED\r', 'Provider requests selected skill and its relative reference')
    until('SELECTED_REFERENCE_SENTINEL', start)
    until('ACTUAL_READ_RESULTS', start)
    until('FIXTURE_TURN_DONE', start)
    frame('06-selected-reference-read')
    start = len(raw)
    send(b'READ_DISABLED\r', 'Provider requests disabled URI and filesystem skill path')
    until('Skill access is disabled or unavailable', start)
    until('ACTUAL_READ_RESULTS', start)
    until('FIXTURE_TURN_DONE', start)
    frame('07-disabled-read-blocked')
    open_selection(b'\x1b[B\r')
    send(b'\x18', 'Disable all skills in global draft')
    send(b'linked', 'Search global linked skill')
    send(b'\r', 'Enable linked global default')
    save_start = len(raw)
    send(b'\x13', 'Save global default explicitly')
    until('Skills global default saved.', save_start)
    defaults = json.loads(settings.read_text())
    assert defaults['unrelated'] == 'preserve-me'
    assert set(defaults['resourceDefaults']['skills']['enabledSkills']) == {'linked', 'temporarily-unavailable'}
    (out / 'saved-defaults.json').write_text(settings.read_text())
    frame('08-global-persistence')
    send(b'/firstpick-skills\r', 'Open session scope to restore inheritance')
    send(b'\r', 'Session scope')
    inherit_start = len(raw)
    send(b'\x1b[B\r', 'Use inherited session defaults')
    until('Skills now use inherited defaults.', inherit_start)
    send(b'/firstpick-skills\r', 'Open exact model scope')
    send(b'\x1b[B\x1b[B\r', 'Choose Model default')
    drain(0.5)
    frame('09-model-scope')
    send(b'\r', 'Choose local scripted fixture model')
    send(b'\r', 'Edit model selection')
    send(b'\x18', 'Disable all in model draft')
    send(b'beta', 'Search beta')
    send(b'\r', 'Enable beta for exact model')
    save_start = len(raw)
    send(b'\x13', 'Save model default')
    until('model profile saved.', save_start)
    start = len(raw)
    send(b'PROBE_MODEL\r', 'Verify exact model beats global default after session inheritance')
    until('ACTUAL_PROVIDER_SKILL_LIST', start)
    until('FIXTURE_TURN_DONE', start)
    assert_list(requests[-1], ['beta'])
    frame('10-model-provider-selection')
    send(b'/firstpick-skills\r', 'Reset exact model override')
    send(b'\x1b[B\x1b[B\r', 'Choose Model default')
    send(b'\r', 'Choose fixture model')
    inherit_start = len(raw)
    send(b'\x1b[B\r', 'Use inherited model defaults')
    until('now use inherited defaults.', inherit_start)
    restart(['--continue'], 'Resume actual persisted session with the same isolated HOME and workspace')
    start = len(raw)
    send(b'/fixture-state\r', 'Inspect actual restored branch selection')
    until('ACTUAL_FIXTURE_STATE', start)
    assert b'"mode":"explicit"' in raw[start:] and b'"temporarily-unavailable"' in raw[start:]
    start = len(raw)
    send(b'PROBE_RESTORED\r', 'Verify restored selection at the provider')
    until('ACTUAL_PROVIDER_SKILL_LIST', start)
    until('FIXTURE_TURN_DONE', start)
    assert_list(requests[-1], ['linked'])
    frame('11-restored-session')
    restart(['--no-session', '--no-skills'], 'Start with native --no-skills while explicit profiles still name linked')
    start = len(raw)
    send(b'/fixture-state\r', 'Inspect native no-skills catalog')
    until('ACTUAL_FIXTURE_STATE', start)
    assert b'"loaded":[]' in raw[start:]
    open_selection()
    frame('12-no-skills-empty-catalog')
    send(b'\x03', 'Cancel empty catalog')
    start = len(raw)
    send(b'PROBE_NO_SKILLS\r', 'Verify no-skills restrictions at actual provider boundary')
    until('No skills listed', start)
    until('FIXTURE_TURN_DONE', start)
    assert_list(requests[-1], [])
    before = len(requests)
    start = len(raw)
    send(b'/skill:linked\r', 'Explicit saved names cannot bypass native no-skills discovery')
    until('disabled or unavailable', start)
    assert len(requests) == before
    start = len(raw)
    send(b'READ_NO_SKILLS\r', 'Provider tries a saved but native-unloaded skill URI')
    until('ACTUAL_READ_RESULTS', start)
    until('FIXTURE_TURN_DONE', start)
    assert 'Skill access is disabled or unavailable' in str(requests[-1]['messages'][-1]['content'])
    frame('13-no-skills-provider')
    (agent / 'config.yml').write_text('disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\nskills:\n  enableSkillCommands: false\n  ignoredSkills:\n    - native-off\n')
    restart(['--no-session'], 'Start with native skill slash commands disabled')
    open_selection()
    frame('14-native-command-disabled-catalog')
    send(b'\x03', 'Cancel without changing profile')
    start = len(raw)
    send(b'PROBE_COMMANDS_DISABLED\r', 'Verify loaded metadata catalog when native commands are disabled')
    until('ACTUAL_PROVIDER_SKILL_LIST', start)
    until('FIXTURE_TURN_DONE', start)
    assert_list(requests[-1], ['linked'])
    finish_session()
    assert_list(requests[0], ['linked'])
    assert any('LINKED_FULL_INSTRUCTION_SENTINEL' in str(m.get('content')) and 'preserve multiword arguments' in str(m.get('content'))
               for request in requests for m in request['messages'] if m['role'] == 'user')
    tool_results = [str(m.get('content')) for request in requests for m in request['messages'] if m['role'] == 'tool']
    assert any('SELECTED_REFERENCE_SENTINEL' in value for value in tool_results)
    denied_results = []
    for request in requests:
        last_user = max(i for i, message in enumerate(request['messages']) if message['role'] == 'user')
        if 'READ_DISABLED' in str(request['messages'][last_user]['content']):
            results = [str(message.get('content')) for message in request['messages'][last_user + 1:] if message['role'] == 'tool']
            if results:
                denied_results = results
    assert len(denied_results) == 7, denied_results
    assert all('Skill access is disabled or unavailable' in value for value in denied_results), denied_results
    assert not any('ALPHA_FULL_INSTRUCTION_SENTINEL' in value for value in tool_results)
    assert 'native-off' not in str([m for request in requests for m in request['messages'] if m['role'] in ['system', 'developer']])
except Exception as exc:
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
    os.close(master)
    server.shutdown()
    server.server_close()
    (out / 'terminal.ansi').write_bytes(raw)
    (out / 'provider-requests.json').write_text(json.dumps(requests, indent=2) + '\n')
    (out / 'provenance.json').write_text(json.dumps({
        'package': package.name, 'version': json.loads((package / 'package.json').read_text())['version'],
        'revision': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
        'ompVersion': '19.2.1', 'scratch': str(scratch), 'isolatedHome': str(home), 'command': command,
        'cwd': str(work), 'exitCode': process.returncode, 'error': error, 'runs': runs, 'linkCommands': link_commands,
        'actions': actions, 'frames': frames, 'columns': 140, 'rows': 52,
        'capture': 'Actual cumulative PTY bytes; scripted loopback SSE provider; no live model/auth/config.',
        'sourceSha256': {str(path.relative_to(package)): hashlib.sha256(path.read_bytes()).hexdigest()
                         for path in package.rglob('*') if path.is_file() and 'node_modules' not in path.parts},
        'runnerSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    }, indent=2) + '\n')
print(json.dumps({'ok': True, 'scratch': str(scratch), 'frames': len(frames), 'requests': len(requests)}))
