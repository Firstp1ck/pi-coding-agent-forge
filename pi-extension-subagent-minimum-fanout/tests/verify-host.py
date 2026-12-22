"""Actual private OMP/Pi prompt delivery. Run via env -i unshare -Urn.

Arguments: PACKAGE REPOSITORY OUTPUT HOST SCENARIO. See DEVELOPMENT.md.
"""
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
import sys
import tempfile
import termios
import threading
import time

PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
PI_ROOT = os.environ.get('PI_ROOT') or next((p for p in Path(PI_BIN).resolve().parents if p.name == 'pi-coding-agent'), None)
if PI_ROOT is None:
    raise SystemExit(f'Set PI_ROOT to the installed pi-coding-agent folder; {PI_BIN} does not lead to one')
PI_ROOT = Path(PI_ROOT).resolve()
package, root, out = map(lambda arg: Path(arg).resolve(), sys.argv[1:4])
host, scenario = sys.argv[4:6]
assert host in ('omp', 'pi')
assert scenario in ('task', 'subagent', 'subagent_gate', 'none', 'coexist-before', 'coexist-after', 'linked')
assert not out.exists(), 'Retain failed attempts; choose a new output directory.'
out.mkdir(parents=True)
scratch = Path(tempfile.mkdtemp(prefix='reviewer-guidance-host-'))
home, work, agent = scratch/'home', scratch/'work', scratch/'agent'
for path in (home, work, agent):
    path.mkdir(parents=True)
# Reuse public installed code only, with no host state or credentials.
pi_root = PI_ROOT
modules = scratch/'node_modules'
modules.mkdir()
for path in (pi_root/'node_modules').iterdir():
    if path.name != '@firstpick':
        (modules/path.name).symlink_to(path, target_is_directory=path.is_dir())
(modules/'@firstpick').mkdir()
shutil.copytree(root/'pi-utils', scratch/'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
(modules/'@firstpick/pi-utils').symlink_to(scratch/'pi-utils', target_is_directory=True)
shutil.copytree(root/'pi-extension-conditional-system-prompts', scratch/'conditional', ignore=shutil.ignore_patterns('node_modules'))
requests = []


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        requests.append({'path': self.path, 'body': body})
        systems = [m['content'] for m in body['messages'] if m['role'] in ('system', 'developer')]
        guidance = next((block for block in systems if 'Reviewer provider selection:' in block), None)
        text = 'Scripted loopback provider received reviewer guidance:\n' + (guidance or 'ABSENT (no active delegation tool).')
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for delta, finish in [({'role': 'assistant', 'content': text}, None), ({}, 'stop')]:
            chunk = {'id': 'private-fixture', 'object': 'chat.completion.chunk', 'created': 1,
                     'model': 'fixture', 'choices': [{'index': 0, 'delta': delta, 'finish_reason': finish}]}
            self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n')
        self.wfile.flush()


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
models = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
    'apiKey': 'private-scripted-fixture-only', 'api': 'openai-completions', 'models': [{
    'id': 'fixture', 'name': 'Scripted loopback fixture', 'reasoning': False,
    'compat': {'supportsMultipleSystemMessages': True}, 'input': ['text'],
    'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 2048}]}}}
(agent/('models.yml' if host == 'omp' else 'models.json')).write_text(json.dumps(models))
settings = {'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple'],
    'enabledProviders': ['fixture'], 'composer': {'predictions': False}, 'compaction': {'enabled': False},
    'retry': {'enabled': False}, 'startup': {'checkUpdate': False}, 'update': {'auto': False},
    'marketplace': {'autoUpdate': 'off'}, 'telemetry': {'otlpExportEnabled': False}, 'enableInstallTelemetry': False,
    'skills': {'enableSkillCommands': True}}
(agent/('config.yml' if host == 'omp' else 'settings.json')).write_text(json.dumps(settings))
skill = agent/'skills/subagent-governance'
skill.mkdir(parents=True)
(skill/'SKILL.md').write_text('---\nname: subagent-governance\ndescription: Synthetic fixture governance, never operational.\n---\n# Fixture\nRequire an approved task contract and one writer per tree.\n')
context = scratch/'context.ts'
context.write_text('''import {appendFileSync} from "node:fs";
export default function(pi) {
 for (const name of ["subagent", "subagent_gate"]) pi.registerTool({name,label:name,description:"Synthetic fixture; never executed",parameters:{type:"object",properties:{}},execute:async()=>{throw new Error("Fixture never launches children");}});
 pi.on("session_start",()=>pi.setActiveTools(process.env.FIXTURE_TOOLS.split(",")));
 pi.on("before_agent_start",(event)=>{
  const suffix=["Project context: café, comma, literal [brackets].\\n\\n", "Second project block with trailing space "];
  const prompt=Array.isArray(event.systemPrompt)?[...event.systemPrompt,...suffix]:event.systemPrompt+"\\n\\n"+suffix.join("\\n\\n");
  appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event:"context",original:event.systemPrompt,result:prompt})+"\\n");
  return {systemPrompt:prompt};
 });
}''')
tail = scratch/'tail.ts'
tail.write_text('''import {appendFileSync} from "node:fs";
export default function(pi) {pi.on("before_agent_start",(event)=>{appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event:"final",prompt:event.systemPrompt,tools:pi.getActiveTools()})+"\\n");});}''')
active = 'read' if scenario == 'none' else ('read,'+scenario if scenario in ('subagent', 'subagent_gate') else 'read,task')
env = {key: value for key, value in os.environ.items() if key in (
    'PATH', 'TMPDIR', 'LANG', 'TERM', 'COLORTERM', 'PYTHONDONTWRITEBYTECODE', 'DO_NOT_TRACK',
    'npm_config_update_notifier', 'npm_config_audit', 'npm_config_fund')}
env.update({'HOME': str(home), 'XDG_CONFIG_HOME': str(home/'config'), 'XDG_DATA_HOME': str(home/'data'),
    'XDG_CACHE_HOME': str(home/'cache'), 'XDG_STATE_HOME': str(home/'state'), 'PI_CODING_AGENT_DIR': str(agent),
    'OMP_CODING_AGENT_DIR': str(agent), 'OMP_SKIP_SETUP': '1', 'PI_SKIP_VERSION_CHECK': '1',
    'FIXTURE_EVENTS': str(out/'events.jsonl'), 'FIXTURE_TOOLS': active})
entry = package/'subagent-minimum-fanout.ts'
conditional = scratch/'conditional/conditional-system-prompts.ts'
entries = [context, entry, tail]
if scenario == 'coexist-before': entries = [context, conditional, entry, tail]
if scenario == 'coexist-after': entries = [context, entry, conditional, tail]
binary = OMP_BIN if host == 'omp' else PI_BIN
command = [binary, '--no-extensions', '--no-context-files', '--no-session', '--model', 'fixture/fixture', '--thinking', 'off', '--tools', active]
if host == 'omp': command += ['--offline', '--no-lsp', '--no-title', '--no-rules']
if scenario == 'linked':
    link_command = [binary, 'plugin', 'link', str(package)]
    result = subprocess.run(link_command, cwd=work, env=env, capture_output=True, timeout=30)
    (out/'link.stdout').write_bytes(result.stdout)
    (out/'link.stderr').write_bytes(result.stderr)
    (out/'link.json').write_text(json.dumps({'command': link_command, 'env': env, 'cwd': str(work), 'exit': result.returncode}, indent=2)+'\n')
    assert result.returncode == 0, result.stderr
    command.remove('--no-extensions')
    entries.remove(entry)
for extension in entries:
    command += ['-e', str(extension)]
command += ['-p', 'Echo only the delivered reviewer guidance; do not call tools or launch children.']
master, slave = pty.openpty()
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
chunks = []
started = time.monotonic()
error = None
try:
    while True:
        if time.monotonic()-started > 60:
            raise TimeoutError('Actual host exceeded 60 seconds')
        ready, _, _ = select.select([master], [], [], 0.1)
        if ready:
            try:
                chunk = os.read(master, 65536)
            except OSError:
                break
            if not chunk:
                break
            chunks.append(chunk)
        elif process.poll() is not None:
            break
    process.wait(timeout=5)
except BaseException as exc:
    error = str(exc)
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=5)
    os.close(master)
    server.shutdown()
    server.server_close()
    (out/'terminal.ansi').write_bytes(b''.join(chunks))
    (out/'requests.json').write_text(json.dumps(requests, indent=2)+'\n')
    (out/'provenance.json').write_text(json.dumps({'package': package.name, 'version': json.loads((package/'package.json').read_text())['version'],
        'host': host, 'scenario': scenario, 'scratch': str(scratch), 'command': command, 'env': env, 'cwd': str(work),
        'exit': process.returncode, 'error': error, 'seconds': time.monotonic()-started,
        'sourceSha256': {str(path.relative_to(package)): hashlib.sha256(path.read_bytes()).hexdigest() for path in package.rglob('*') if path.is_file() and 'node_modules' not in path.parts},
        'hostSha256': hashlib.sha256(Path(binary).resolve().read_bytes()).hexdigest(),
        'columns': 140, 'rows': 52, 'frames': [{'raw': 'terminal.ansi', 'png': 'terminal.png'}]}, indent=2)+'\n')
assert error is None, error
assert process.returncode == 0, b''.join(chunks).decode(errors='replace')
assert len(requests) == 1, requests
events = [json.loads(line) for line in (out/'events.jsonl').read_text().splitlines()]
context_event = next(event for event in events if event['event'] == 'context')
final = next(event for event in events if event['event'] == 'final')
# Extract the constant via the host-independent Node strip-types loader.
guidance = subprocess.check_output(['/usr/bin/node', '--experimental-strip-types', '--input-type=module', '-e',
    'const m = await import(process.argv[1]); process.stdout.write(m.REVIEWER_DIVERSITY_GUIDANCE);', entry.as_uri()], env=env, cwd=work, text=True)
wire = [message['content'] for message in requests[0]['body']['messages'] if message['role'] in ('system', 'developer')]
if host == 'omp':
    assert isinstance(final['prompt'], list)
    assert wire == final['prompt'], 'Provider must receive exact final block array'
    if scenario != 'linked':
        assert final['prompt'][:len(context_event['result'])] == context_event['result'], 'Original context blocks changed'
    assert sum(block == guidance for block in wire) == (0 if scenario == 'none' else 1), 'Exact guidance must be a separate block'
else:
    assert isinstance(final['prompt'], str)
    expected = context_event['result'] + ('' if scenario == 'none' else '\n\n'+guidance)
    assert final['prompt'] == expected, 'Pi prefix/type must stay intact'
    assert wire == [expected], 'Pi provider must receive exact string prompt'
assert ('Reviewer provider selection:' in '\n'.join(wire)) == (scenario != 'none')
if scenario.startswith('coexist-'):
    assert sum(block.startswith('Before deciding between') for block in wire) == 1, 'Conditional guidance missing'
    expected_last = guidance if scenario == 'coexist-before' else next(block for block in wire if block.startswith('Before deciding between'))
    assert wire[-1] == expected_last, 'Extension order was not exercised'
names = [tool['function']['name'] for tool in requests[0]['body'].get('tools', [])]
assert set(active.split(',')) <= set(names), (active, names)
(out/'result.json').write_text(json.dumps({'pass': True, 'host': host, 'scenario': scenario, 'requests': len(requests), 'blocks': len(wire), 'active': names}, indent=2)+'\n')
print((out/'result.json').read_text())
