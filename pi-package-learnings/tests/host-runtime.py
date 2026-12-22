"""Private actual-host fixture. Run under a resource limiter, env -i and unshare -Urn.

No live data, credentials, timers or external inference. Loopback responses only
prove native dispatch and delivered instructions, not model compliance.
"""
import argparse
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
import tarfile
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
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--host', choices=['omp', 'pi'], required=True)
parser.add_argument('--archive', type=Path)
args = parser.parse_args()
package = Path(__file__).resolve().parents[1]
root = package.parent
out = args.out.resolve(); out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='learnings-host-'))
home, work = scratch / 'home', scratch / 'work'
agent = home / 'agent'
agent.mkdir(parents=True); work.mkdir()
private = home / 'private-learnings'; private.mkdir()
(private / 'amber.md').write_text('# Amber route recovery\n\n- Issue: amber route missing.\n- Tried: checked fixture routes.\n- Solution: restored fixture route.\n- Verification: route visible.\n')
outside = home / 'outside.md'; outside.write_text('PRIVATE_OUTSIDE_SENTINEL\n')
(private / 'escape.md').symlink_to(outside)
# The symlink refusal is checked before sync, then removed by the fixture itself.
env_file = home / '.pi/agent/learnings.env'; env_file.parent.mkdir(parents=True)
env_file.write_text(f'LEARNINGS_DIR={private}\n')
(home / '.pi/agent/LEARNINGS').mkdir()
(home / '.pi/agent/LEARNINGS/sentinel').write_text('PRESERVE_ME\n')
source = work / 'package'
if args.archive:
    with tarfile.open(args.archive) as tar: tar.extractall(work, filter='data')
else:
    shutil.copytree(package, source, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
shutil.copytree(root / 'pi-utils', work / 'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
modules = work / 'node_modules'; (modules / '@firstpick').mkdir(parents=True)
(modules / '@firstpick/pi-utils').symlink_to(work / 'pi-utils')
pi_modules = PI_ROOT / 'node_modules'
(modules / 'typebox').symlink_to(pi_modules / 'typebox')
(modules / '@earendil-works').mkdir()
for name in ['pi-coding-agent', 'pi-tui']:
    (modules / '@earendil-works' / name).symlink_to(PI_ROOT if name == 'pi-coding-agent' else pi_modules / '@earendil-works/pi-tui')
bin_dir = home / 'bin'; bin_dir.mkdir()
(bin_dir / 'systemctl').write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$SYSTEMCTL_LOG"\nexit 97\n')
(bin_dir / 'systemctl').chmod(0o755)
# Avoid desktop notification side effects while checking the public sync wrapper.
(bin_dir / 'notify-send').write_text('#!/bin/sh\nexit 0\n'); (bin_dir / 'notify-send').chmod(0o755)
env = {'HOME': str(home), 'PATH': f'{bin_dir}:/usr/bin:/bin', 'TMPDIR': str(scratch),
       'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'), 'XDG_DATA_HOME': str(home / '.local/share'),
       'PI_CODING_AGENT_DIR': str(agent), 'LEARNINGS_DIR': str(private), 'LEARNINGS_ENV': str(env_file),
       'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'LANG': 'C.UTF-8', 'PYTHONDONTWRITEBYTECODE': '1',
       'OMP_SKIP_SETUP': '1', 'PI_OFFLINE': '1', 'PI_TELEMETRY': '0', 'FIXTURE_EVENTS': str(out / 'events.jsonl'),
       'SYSTEMCTL_LOG': str(out / 'systemctl-denied.log')}
commands, requests, actions, frames, assertions = [], [], [], [], []
def run(command, cwd=work):
    result = subprocess.run(['timeout', '40', *map(str, command)], cwd=cwd, env=env, capture_output=True, text=True, timeout=45)
    commands.append({'command': list(map(str, command)), 'externalTimeout': 40, 'cwd': str(cwd), 'environment': env, 'exitCode': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr})
    (out / 'commands.json').write_text(json.dumps(commands, indent=2)+'\n')
    if result.returncode: raise RuntimeError(str(commands[-1]))
    return result

cases = {
 'SEARCH': ('learnings_search', {'query': 'amber'}),
 'READ_TITLE': ('learnings_read', {'reference': 'Amber route recovery'}),
 'READ_SLUG': ('learnings_read', {'reference': 'amber'}),
 'ESCAPE': ('learnings_read', {'reference': 'escape.md'}),
 'TRAVERSAL': ('learnings_read', {'reference': '../outside.md'}),
 'ABSENT': ('learnings_read', {'reference': 'absent'}),
 'EMPTY': ('learnings_search', {'query': ' '}),
 'INVALID': ('learnings_add', {'titleOrSlug': 'bad', 'issue': '', 'tried': 'x', 'solution': 'x', 'verification': 'x'}),
 'ADD': ('learnings_add', {'titleOrSlug': 'Cobalt repair', 'issue': 'cobalt failed', 'tried': 'private inspection', 'solution': 'reset fixture', 'verification': 'cobalt passes'}),
 'SYNC': ('learnings_sync', {}),
}
def text_of(content):
    return content if isinstance(content, str) else ''.join(p.get('text', '') for p in content if p.get('type') == 'text')

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        user = text_of([m['content'] for m in body['messages'] if m['role'] == 'user'][-1])
        if user.startswith('<system-reminder>'):
            user = user.split('</system-reminder>', 1)[1]
        case = user.removeprefix('CASE_')
        done = body['messages'][-1]['role'] == 'tool'
        entry = {'path': self.path, 'body': body, 'user': user, 'case': case, 'at': time.time()}
        requests.append(entry)
        (out / 'requests.json').write_text(json.dumps(requests, indent=2)+'\n')
        if len(requests) > 26:
            self.send_error(429, 'Fixed fixture request budget exceeded'); return
        tool = cases.get(case) if not done else None
        if tool:
            params = {**tool[1], **({'i': 'Verify private learnings fixture'} if args.host == 'omp' else {})}
            delta = {'role': 'assistant', 'tool_calls': [{'index': 0, 'id': f'call-{len(requests)}', 'type': 'function', 'function': {'name': tool[0], 'arguments': json.dumps(params)}}]}
        else:
            delta = {'role': 'assistant', 'content': 'FIXTURE_TURN_DONE '+case}
        self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
        for value, finish in [(delta, None), ({}, 'tool_calls' if tool else 'stop')]:
            data = {'id': 'fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'fixture', 'choices': [{'index': 0, 'delta': value, 'finish_reason': finish}]}
            self.wfile.write(('data: '+json.dumps(data)+'\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n'); self.wfile.flush()

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
model = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'synthetic', 'api': 'openai-completions', 'models': [{'id': 'fixture', 'name': 'Private learnings fixture', 'reasoning': False, 'input': ['text'], 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 4096}]}}}
(agent / ('models.yml' if args.host == 'omp' else 'models.json')).write_text(json.dumps(model))
if args.host == 'omp':
    (agent / 'config.yml').write_text('disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\n')
    run([OMP_BIN, 'plugin', 'link', source])
else:
    (agent / 'settings.json').write_text(json.dumps({'packages': [str(source)], 'compaction': {'enabled': False}, 'retry': {'enabled': False, 'maxRetries': 0}}))
observer = work / 'observer.ts'
observer.write_text('''import {appendFileSync} from "node:fs";
export default function(api) {
 const log=(event,data)=>appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event,data})+"\\n");
 api.on("session_start",(_e,ctx)=>{log("start",{mode:ctx.mode,tools:api.getAllTools(),commands:api.getCommands(),ui:Object.fromEntries(["select","input","confirm"].map(k=>[k,typeof ctx.ui[k]]))});ctx.ui.notify("LEARNINGS_FIXTURE_READY","info")});
 api.on("before_agent_start",e=>{log("prompt",e)});
 api.on("tool_result",e=>{log("tool_result",e)});
 api.on("agent_end",e=>{log("agent_end",e)});
 api.registerCommand("fixture-exit",{description:"Exit fixture",handler:(_a,ctx)=>ctx.shutdown()});
}
''')
command = ([OMP_BIN, '--offline', '--no-lsp', '--no-title', '--no-context-files', '--no-rules', '--motion', 'none'] if args.host == 'omp' else [PI_BIN, '--offline', '--no-mcp', '--no-themes', '--no-context-files', '--approve'])
command += ['--model', 'fixture/fixture', '--thinking', 'off', '--tools', ','.join(['read', 'learnings_search', 'learnings_read', 'learnings_add', 'learnings_sync']), '-e', str(observer)]
command = ['timeout', '--signal=TERM', '--kill-after=5', '180', *command]
master, slave = pty.openpty(); fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True); os.close(slave)
raw = bytearray(); started = time.monotonic(); error = None

def drain(seconds):
    deadline = time.monotonic()+seconds
    while time.monotonic()<deadline:
        ready, _, _ = select.select([master], [], [], min(.1,max(0,deadline-time.monotonic())))
        if ready:
            try: data=os.read(master,65536)
            except OSError: return
            if not data: return
            raw.extend(data)
            if b'\x1b[6n' in data: os.write(master,b'\x1b[1;1R')
        elif process.poll() is not None: return

def wait(predicate,label,seconds=25):
    deadline=time.monotonic()+seconds
    while not predicate():
        if process.poll() is not None or time.monotonic()>deadline: raise RuntimeError('Timed out: '+label)
        drain(.1)
    drain(.3)

def until(text,start=0): wait(lambda:text.encode() in raw[start:],text)
def send(data,label):
    actions.append({'seconds':round(time.monotonic()-started,3),'bytes':data.decode(),'action':label}); os.write(master,data); drain(.2)
def frame(name):
    (out/(name+'.ansi')).write_bytes(raw); frames.append({'raw':name+'.ansi','png':name+'.png'})
def events():
    p=out/'events.jsonl'; return [json.loads(l) for l in p.read_text().splitlines()] if p.exists() else []
def prompt(text):
    before=len([e for e in events() if e['event']=='agent_end']); start=len(requests)
    send((text+'\r').encode(),text)
    wait(lambda:len([e for e in events() if e['event']=='agent_end'])>before,'turn '+text)
    return requests[start:]
def snapshot():
    return {str(p.relative_to(home)): hashlib.sha256(p.read_bytes()).hexdigest() for base in [private,env_file.parent] for p in base.rglob('*') if p.is_file() and not p.is_symlink()}
try:
    until('LEARNINGS_FIXTURE_READY')
    ownership=next(e['data'] for e in events() if e['event']=='start')
    for name in ['learnings_search','learnings_read','learnings_add','learnings_sync']:
        assert sum(t['name']==name for t in ownership['tools'])==1, ownership
    before=snapshot()
    send(f'/learnings-setup --dir {private} --no-timer\r'.encode(),'Open actual native setup with timer disabled')
    until('LEARNINGS setup settings'); frame('01-setup-draft')
    send(b'\x1b','Cancel without applying'); until('setup cancelled')
    assert snapshot()==before
    assertions.append('Setup cancel preserves private archive/env/symlink sentinel bytes')
    for case in ['SEARCH','READ_TITLE','READ_SLUG','ESCAPE','TRAVERSAL','ABSENT','EMPTY','INVALID']:
        batch=prompt('CASE_'+case)
        assert len(batch)==2,(case,batch)
        result=batch[-1]['body']['messages'][-1]
        assert result['role']=='tool',result
        text=text_of(result['content'])
        if case in ['READ_TITLE','READ_SLUG']: assert 'Amber route recovery' in text and 'route visible' in text,text
        if case=='SEARCH': assert 'amber.md' in text and 'Amber route recovery' in text,text
        if case in ['ESCAPE','TRAVERSAL']: assert 'PRIVATE_OUTSIDE_SENTINEL' not in text and ('escapes' in text or 'not found' in text),text
        if case=='ABSENT': assert 'not found' in text,text
        if case in ['EMPTY','INVALID']: assert 'non-empty' in text,text
        assertions.append('Actual tool dispatch '+case)
        if case=='TRAVERSAL': frame('02-path-refusal')
    frame('02-storage-refusals')
    assert outside.read_text()=='PRIVATE_OUTSIDE_SENTINEL\n'
    (private/'escape.md').unlink()
    start=len(raw)
    send(f'/learnings-setup --dir {private} --no-timer\r'.encode(),'Reopen setup and apply disabled timer')
    if args.host=='omp':
        until('LEARNINGS setup settings',start)
        send(b'\x1b[B'*8+b'\r','Choose Apply setup')
    else:
        drain(.4); send(b'\x13','Save original Pi settings')
    until('Created/verified'); frame('03-setup-applied')
    assert (home/'.pi/agent/LEARNINGS').is_symlink()
    assert list((home/'.pi/agent').glob('LEARNINGS.pre-learnings-setup.*.bak/sentinel'))
    assert not (out/'systemctl-denied.log').exists()
    assert not (home/'.config/systemd').exists()
    for case in ['ADD','SYNC']:
        batch=prompt('CASE_'+case); assert len(batch)==2,(case,batch)
        assert 'error' not in text_of(batch[-1]['body']['messages'][-1]['content']).lower(),batch
    expected='# cobalt-repair\n\n- Issue: cobalt failed\n- Tried: private inspection\n- Solution: reset fixture\n- Verification: cobalt passes\n'
    assert (private/'cobalt-repair.md').read_text()==expected
    manifest=json.loads((private/'manifest.json').read_text())
    assert [e['source'] for e in manifest['entries']]==['amber.md','cobalt-repair.md']
    for entry in manifest['entries']:
        assert (private/entry['archive']).read_bytes()==(private/entry['source']).read_bytes()
        assert entry['sha256']==hashlib.sha256((private/entry['source']).read_bytes()).hexdigest()
        assert f"source: `{entry['source']}`" in (private/'INDEX.md').read_text()
        assert f"- Source: `{entry['source']}`" in (private/'LEARNINGS-SUMMARY.md').read_text()
    # Invoke every helper through the actual OMP-linked skill path.
    skill_paths=[Path(c['path']) for c in ownership['commands'] if c['name']=='skill:learnings' and c.get('path')]
    if args.host=='omp':
        assert skill_paths,'No native linked skill path'
        skill=skill_paths[0]
        run(['bash', str(skill.parent/'../../scripts/learnings-summary')])
        run(['bash', str(skill.parent/'../../scripts/learnings-sync')])
        assertions.append('OMP-reported linked skill helper paths execute summary and sync')
    for name in ['ret-learnings','sum-learnings']:
        arguments=' amber route' if name=='ret-learnings' else ''
        batch=prompt('/skill:'+name+arguments)
        body=(source/'skills'/name/'SKILL.md').read_text().split('---',2)[2].strip()
        delivered=batch[0]['user']
        assert body in delivered and arguments.strip() in delivered,(name,delivered)
        assertions.append('Complete native skill delivery with arguments '+name)
    batch=prompt('/skill:learnings')
    skill_body=(source/'skills/learnings/SKILL.md').read_text().split('---',2)[2].strip()
    assert skill_body in batch[0]['user'],batch[0]['user']
    assertions.append('Complete native learnings skill instruction delivery')
    frame('04-storage-and-prompts')
    # Persist independent expected bytes and actual private files for parent inspection.
    shutil.copytree(private,out/'archive-state',symlinks=True)
    (out/'expected-cobalt.md').write_text(expected)
    send(b'/fixture-exit\r','Shutdown owned host'); process.wait(timeout=10); drain(.1)
    assert process.returncode==0,process.returncode
except Exception as exc:
    error=repr(exc)
    frame('failed-state')
    raise
finally:
    if process.poll() is None:
        os.killpg(process.pid,signal.SIGTERM)
        try: process.wait(timeout=5)
        except subprocess.TimeoutExpired: os.killpg(process.pid,signal.SIGKILL);process.wait(timeout=5)
    server.shutdown(); server.server_close(); os.close(master)
    (out/'terminal.ansi').write_bytes(raw)
    (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
    (out/'provenance.json').write_text(json.dumps({'package':'pi-package-learnings','version':json.loads((source/'package.json').read_text())['version'],'host':args.host,'archive':str(args.archive) if args.archive else None,'scratch':str(scratch),'command':command,'environment':env,'cwd':str(work),'exitCode':process.returncode,'error':error,'requestBudget':26,'requestCount':len(requests),'actions':actions,'assertions':assertions,'columns':140,'rows':48,'frames':frames,'sourceSha256':{str(p.relative_to(source)):hashlib.sha256(p.read_bytes()).hexdigest() for p in source.rglob('*') if p.is_file()},'capture':'Unmodified cumulative PTY bytes. Scripted loopback provider; no model-compliance claim.'},indent=2)+'\n')
print(json.dumps({'ok':True,'out':str(out),'requests':len(requests),'assertions':assertions}))
