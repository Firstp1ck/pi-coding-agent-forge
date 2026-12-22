"""Run real private Pi/OMP requests against a loopback-only scripted provider.

Invoke below a resource limiter with an allowlisted environment and NVMe TMPDIR.
This verifies wire behavior and policy delivery, not model judgment or compliance.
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
import tty

PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
PI_ROOT = os.environ.get('PI_ROOT') or next((p for p in Path(PI_BIN).resolve().parents if p.name == 'pi-coding-agent'), None)
if PI_ROOT is None:
    raise SystemExit(f'Set PI_ROOT to the installed pi-coding-agent folder; {PI_BIN} does not lead to one')
PI_ROOT = Path(PI_ROOT).resolve()
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--host', choices=['omp', 'pi'], default='omp')
parser.add_argument('--archive', action='store_true')
parser.add_argument('--link', action='store_true')
parser.add_argument('--selector', choices=['none', 'before', 'after'], default='none')
parser.add_argument('--disabled', action='store_true')
parser.add_argument('--no-skills', action='store_true')
parser.add_argument('--ignored', action='store_true')
parser.add_argument('--no-skill-commands', action='store_true')
parser.add_argument('--missing-reference', action='store_true')
parser.add_argument('--rpc', action='store_true')
parser.add_argument('--full', action='store_true')
parser.add_argument('--model-disabled', action='store_true')
parser.add_argument('--branch-cases', action='store_true')
parser.add_argument('--bad-profile', action='store_true')
parser.add_argument('--thinking-response', action='store_true')
parser.add_argument('--policy-reference', type=Path)
args = parser.parse_args()
expected_policies=json.loads(args.policy_reference.read_text()) if args.policy_reference else None
last_feature_complexity='lightweight'
package = Path(__file__).resolve().parents[1]
root = package.parent
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='feature-prompt-host-'))
home, work = scratch / 'home', scratch / 'work'
agent = home / ('omp-agent' if args.host == 'omp' else 'pi-agent')
agent.mkdir(parents=True)
work.mkdir()
shutil.copytree(root / 'pi-utils', work / 'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
source = work / package.name
shutil.copytree(package, source, ignore=shutil.ignore_patterns('node_modules'))
modules = work / 'node_modules'
(modules / '@firstpick').mkdir(parents=True)
(modules / '@firstpick/pi-utils').symlink_to(work / 'pi-utils')
if args.host == 'pi':
    (modules / '@earendil-works').mkdir()
    (modules / '@earendil-works/pi-coding-agent').symlink_to(PI_ROOT)
if args.selector != 'none':
    shutil.copytree(root / 'pi-extension-setup-skills', work / 'pi-extension-setup-skills', ignore=shutil.ignore_patterns('node_modules'))
skill = agent / 'skills/feature-development-workflow'
(skill / 'references').mkdir(parents=True)
(skill / 'SKILL.md').write_text('---\nname: feature-development-workflow\ndescription: Synthetic feature routing fixture only.\n---\nPRIVATE_SKILL_BODY_NOT_FOR_CLASSIFIER\n')
if not args.missing_reference:
    (skill / 'references/COMPLEX-FEATURE-CONTRACT.md').write_text('PRIVATE_REFERENCE_NOT_FOR_CLASSIFIER\n')
settings = home / 'profiles.json'
settings.write_text(json.dumps({'resourceDefaults': {'skills': {'enabledSkills': [] if args.disabled else ['feature-development-workflow']}, 'modelProfiles': [{'provider': 'fixture', 'modelId': 'fixture', 'skills': {'enabledSkills': []}}] if args.model_disabled else []}}) if not args.bad_profile else '{invalid json')
requests, commands, actions, frames, failures, assertions = [], [], [], [], [], []
lock = threading.Lock()

def user_text(body):
    users = [m['content'] for m in body['messages'] if m['role'] == 'user']
    content = users[-1] if users else ''
    if isinstance(content, list):
        return ''.join(p.get('text', '') for p in content if p.get('type') == 'text')
    return content

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        text = user_text(body)
        classifier = any('Classify the current user request for workflow routing.' in str(m['content']) for m in body['messages'] if m['role'] in ['system', 'developer'])
        systems = '\n\n'.join(str(m['content']) for m in body['messages'] if m['role'] in ['system', 'developer'])
        if classifier:
            kind = 'continuation' if '\n"Continue"\n' in text else 'feature_complex' if 'COMPLEX' in text else 'feature_lightweight'
            response = json.dumps({'kind': kind, 'reason': 'Synthetic selected-model decision. UNTRUSTED_REASON_SENTINEL'})
            if 'INVALID' in text:
                response = '{"kind":"feature_complex","reason":"ok","extra":true}'
            if 'TIMEOUT' in text:
                time.sleep(16.5)
            if 'CANCEL' in text:
                time.sleep(3)
        else:
            label = 'CONFIGURATION_ERROR' if 'Do not implement feature work until the skill configuration is restored.' in systems else 'CLASSIFICATION_FALLBACK' if 'Feature classification was unavailable for this turn.' in systems else 'COMPLEX_ROUTING' if 'Preliminary classifier result: this is a `complex` feature.' in systems else 'LIGHTWEIGHT_ROUTING' if 'Preliminary classifier result: this is a `lightweight` feature.' in systems else 'NO_FEATURE_ROUTING'
            marker='## Feature Request Classification' if label in ['CONFIGURATION_ERROR','COMPLEX_ROUTING','LIGHTWEIGHT_ROUTING'] else 'Feature classification was unavailable for this turn.' if label=='CLASSIFICATION_FALLBACK' else None
            delivered_policy=systems[systems.index(marker):] if marker else ''
            response = 'ACTUAL_PROVIDER_RECEIVED ' + label + ('\n\n'+delivered_policy if delivered_policy else '')
        entry = {'path': self.path, 'body': body, 'classifier': classifier, 'user': text, 'response': response, 'at': time.time()}
        # Keep arrivals visible while an intentional delayed classifier is still running.
        with lock:
            requests.append(entry)
            with (out / 'request-arrivals.jsonl').open('a') as log:
                log.write(json.dumps(entry)+'\n')
        try:
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            deltas = ([({'role': 'assistant', 'reasoning_content': 'PRIVATE_CLASSIFIER_THINKING_SENTINEL'}, None)] if classifier and args.thinking_response else [])
            for delta, finish in deltas + [({'role': 'assistant', 'content': response}, None), ({}, 'stop')]:
                chunk = {'id': 'private-fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'fixture', 'choices': [{'index': 0, 'delta': delta, 'finish_reason': finish}]}
                self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()
            entry['delivered'] = True
        except (BrokenPipeError, ConnectionResetError) as error:
            entry['deliveryError'] = str(error)

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
model = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'private-synthetic-only', 'api': 'openai-completions', 'models': [{'id': 'fixture', 'name': 'Private feature routing fixture', 'reasoning': False, 'input': ['text'], 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 4096}]}}}
(agent / ('models.yml' if args.host == 'omp' else 'models.json')).write_text(json.dumps(model))
if args.host == 'omp':
    config = 'disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\n'
    if args.ignored:
        config += 'skills:\n  ignoredSkills: [feature-development-workflow]\n'
    elif args.no_skill_commands:
        config += 'skills:\n  enableSkillCommands: false\n'
    (agent / 'config.yml').write_text(config)
else:
    (agent / 'settings.json').write_text(json.dumps({'compaction': {'enabled': False}, 'retry': {'enabled': False, 'maxRetries': 0}, 'packages': [], 'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple']}))
env = {'HOME': str(home), 'PATH': os.environ['PATH'], 'TMPDIR': os.environ['TMPDIR'], 'XDG_CONFIG_HOME': str(home / '.config'), 'XDG_CACHE_HOME': str(home / '.cache'), 'XDG_DATA_HOME': str(home / '.local/share'), 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'LANG': 'C.UTF-8', 'PI_CODING_AGENT_DIR': str(agent), 'PI_WEBUI_SETTINGS_FILE': str(settings), 'OMP_SKIP_SETUP': '1', 'PYTHONDONTWRITEBYTECODE': '1', 'PI_OFFLINE': '1', 'PI_TELEMETRY': '0', 'FEATURE_FIXTURE_EVENTS': str(out / 'events.jsonl')}

def run(command, cwd):
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True, timeout=90)
    commands.append({'command': command, 'cwd': str(cwd), 'environment': env, 'exitCode': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr})
    (out/'setup-commands.json').write_text(json.dumps(commands,indent=2)+'\n')
    if result.returncode:
        raise RuntimeError(str(commands[-1]))
    return result

archive = None
if args.archive:
    result = run(['npm', 'pack', '--json', '--ignore-scripts'], source)
    packed = json.loads(result.stdout)
    metadata = packed[0] if isinstance(packed,list) else next(iter(packed.values()))
    archive = source / metadata['filename']
    unpacked = work / 'unpacked'
    unpacked.mkdir()
    with tarfile.open(archive) as tar:
        tar.extractall(unpacked, filter='data')
    source = unpacked / 'package'
    expected = ['feature-system-prompt.ts', 'omp.ts', 'routing.ts', 'README.md', 'TECHNICAL.md', 'DEVELOPMENT.md', 'LICENSE', 'package.json']
    for name in expected:
        assert (source / name).read_bytes() == (package / name).read_bytes(), name

if args.link:
    assert args.host == 'omp'
    run([OMP_BIN, 'plugin', 'link', str(source)], work)

entry = source / ('omp.ts' if args.host == 'omp' else 'feature-system-prompt.ts')
observer = work / 'observer.ts'
observer.write_text('''import { appendFileSync } from "node:fs";
export default function(pi) {
  const record = (event,data) => appendFileSync(process.env.FEATURE_FIXTURE_EVENTS,JSON.stringify({event,data,at:Date.now()})+"\\n");
  for (const event of ["session_start","session_switch","session_branch","session_tree","session_clear","agent_start","agent_end"]) pi.on(event, (e,ctx) => {
    record(event,{...e,mode:ctx.mode});
    if(event==="session_start") ctx.ui.notify("FEATURE_FIXTURE_READY","info");
    if(event==="agent_end") ctx.ui.notify("FEATURE_FIXTURE_TURN_DONE","info");
  });
  pi.on("before_agent_start",(e)=>{record("final_prompt",e);});
  pi.registerCommand("fixture-exit",{description:"Exit isolated fixture",handler:(_args,ctx)=>ctx.shutdown()});
  pi.registerCommand("fixture-branch",{description:"Branch private fixture",handler:async(_args,ctx)=>{
    const target=ctx.sessionManager.getEntries().find(e=>e.type==="message"&&e.message.role==="user");
    if(!target) throw new Error("No private user target");
    record("branch-result",await ctx.branch(target.id));ctx.ui.notify("FIXTURE_BRANCH_DONE","info");
  }});
  pi.registerCommand("fixture-tree",{description:"Rewind private fixture",handler:async(_args,ctx)=>{
    const target=ctx.sessionManager.getEntries().find(e=>e.type==="message"&&e.message.role==="user");
    if(!target) throw new Error("No private user target");
    record("tree-result",await ctx.navigateTree(target.id));ctx.ui.notify("FIXTURE_TREE_DONE","info");
  }});
  pi.registerCommand("fixture-scope",{description:"Set a private fixture branch selection",handler:(args,ctx)=>{
    const data=args==="allow"?{enabledSkills:["feature-development-workflow"]}:args==="legacy"?{disabledSkills:["feature-development-workflow"]}:{version:2,mode:"inherit"};
    pi.appendEntry("webui-skills-config",data);record("scope",data);ctx.ui.notify("FIXTURE_SCOPE_SAVED","info");
  }});
  pi.registerCommand("fixture-custom",{description:"Send private custom start",handler:()=>pi.sendMessage({customType:"fixture-custom",content:"SYNTHETIC_CUSTOM",display:true},{triggerTurn:true})});
}
''')
before = work / 'before.ts'
before.write_text('import { appendFileSync } from "node:fs";\nexport default function(pi) { pi.on("before_agent_start",(event)=>{appendFileSync(process.env.FEATURE_FIXTURE_EVENTS,JSON.stringify({event:"initial_prompt",data:event,at:Date.now()})+"\\n");});}\n')
command = ([OMP_BIN, '--offline', '--no-lsp', '--no-title', '--no-context-files', '--no-rules', '--motion', 'none'] if args.host == 'omp' else [PI_BIN, '--offline', '--no-mcp', '--no-prompt-templates', '--no-themes', '--no-context-files', '--approve'])
command += ['--model', 'fixture/fixture', '--thinking', 'off', '--tools', 'read']
if args.no_skills:
    command += ['--no-skills']
if args.rpc:
    command += ['--mode', 'rpc']
selector = ['-e', str(work / 'pi-extension-setup-skills/omp.ts')] if args.selector != 'none' else []
command += (selector if args.selector == 'before' else []) + ['-e', str(before)] + ([] if args.link else ['-e', str(entry)]) + ['-e', str(observer)] + (selector if args.selector == 'after' else [])
master, slave = pty.openpty()
if args.rpc:
    tty.setraw(slave)
fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 140, 0, 0))
process = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
os.close(slave)
raw = bytearray()
started = time.monotonic()

def events():
    path = out / 'events.jsonl'
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

def drain(seconds):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        ready, _, _ = select.select([master], [], [], min(.1, max(0, end-time.monotonic())))
        if ready:
            try: data = os.read(master, 65536)
            except OSError: return
            if not data: return
            raw.extend(data)
            if b'\x1b[6n' in data: os.write(master,b'\x1b[1;1R')
        elif process.poll() is not None: return

def wait(predicate, label, seconds=30):
    end = time.monotonic()+seconds
    while not predicate():
        if process.poll() is not None or time.monotonic() > end: raise RuntimeError('Timed out: '+label)
        drain(.1)
    drain(.4)

def send(data, label):
    actions.append({'seconds':round(time.monotonic()-started,3),'action':label,'bytes':data.decode()})
    os.write(master,data)
    drain(.2)

def frame(name):
    (out/(name+'.ansi')).write_bytes(raw)
    frames.append({'raw':name+'.ansi','png':name+'.png'})

def turns(): return len([e for e in events() if e['event']=='agent_end'])
def prompt(text, expected):
    global last_feature_complexity
    before=turns()
    wire_before=len(requests)
    if args.rpc: send((json.dumps({'id':str(before),'type':'prompt','message':text})+'\n').encode(),text)
    else: send(('\x15'+text+'\r').encode(),text)
    wait(lambda:turns()>before,'turn '+text[:60],40)
    received=[r for r in requests[wire_before:] if not r['classifier']]
    assert len(received)==1, ('main request count',text,len(received))
    assert received[0]['response'].split('\n\n',1)[0]=='ACTUAL_PROVIDER_RECEIVED '+expected,(text,received[0]['response'],expected)
    if expected_policies:
        systems='\n\n'.join(str(m['content']) for m in received[0]['body']['messages'] if m['role'] in ['system','developer'])
        if expected in ['CONFIGURATION_ERROR','COMPLEX_ROUTING','LIGHTWEIGHT_ROUTING']:
            if 'COMPLEX' in text: last_feature_complexity='complex'
            elif text.startswith('Add '): last_feature_complexity='lightweight'
            policy=expected_policies['classification'][last_feature_complexity]+'\n\n'+expected_policies['error' if expected=='CONFIGURATION_ERROR' else 'bridge']
            assert policy in systems,'Complete independent baseline policy missing from provider request'
        elif expected=='CLASSIFICATION_FALLBACK':
            assert expected_policies['fallback'] in systems
        else:
            assert not any(value in systems for value in [*expected_policies['classification'].values(),expected_policies['fallback'],expected_policies['error']])
    assertions.append({'input':text,'expected':expected,'mainRequest':requests.index(received[0]),'pass':True})

status=None
try:
    wait(lambda:any(e['event']=='session_start' for e in events()),'ready')
    unavailable=(args.disabled or args.model_disabled or args.bad_profile) and args.selector!='none' and not args.rpc or args.no_skills or args.ignored
    expected='CONFIGURATION_ERROR' if unavailable else 'LIGHTWEIGHT_ROUTING'
    prompt('Add LIGHT one focused local command.',expected)
    frame('01-lightweight-routing')
    classifiers_before=len([r for r in requests if r['classifier']])
    prompt('Continue',expected)
    assert len([r for r in requests if r['classifier']])==classifiers_before,'Known continuation made a classifier request'
    prompt('Add COMPLEX a command and a separate rendering interface.','CONFIGURATION_ERROR' if unavailable or args.missing_reference else 'COMPLEX_ROUTING')
    frame('02-complex-routing')
    if args.full:
        if not args.rpc:
            before=turns()
            classifications=len([r for r in requests if r['classifier']])
            send(b'/fixture-custom\r','custom-message start without user text')
            wait(lambda:turns()>before,'custom-message turn')
            assert len([r for r in requests if r['classifier']])==classifications,'Custom message was classified'
            prompt('Continue','CONFIGURATION_ERROR' if unavailable or args.missing_reference else 'COMPLEX_ROUTING')
        prompt('Explain the existing command.','NO_FEATURE_ROUTING')
        prompt('Add INVALID classifier output.','CLASSIFICATION_FALLBACK')
        frame('03-invalid-fallback')
        prompt('Continue','NO_FEATURE_ROUTING')
        long_prompt='Add LONG '+('q'*4200)+'PRIVATE_CURRENT_TAIL'
        prompt(long_prompt,'CONFIGURATION_ERROR' if unavailable else 'LIGHTWEIGHT_ROUTING')
        expected_current='Current request:\n\n'+json.dumps(long_prompt[:4095]+'…',ensure_ascii=False)+'\n\nClassify the current request now.'
        assert [r for r in requests if r['classifier']][-1]['user']==expected_current,'Classifier input exceeded or changed the independent bound'
        prompt('Add TIMEOUT a command.','CLASSIFICATION_FALLBACK')
        frame('04-timeout-fallback')
        if not args.rpc and args.host=='omp':
            before=len([e for e in events() if e['event']=='final_prompt'])
            send(b'Add CANCEL a command.\r','start classifier cancellation case')
            # A native before hook is in flight before any normal agent_start.
            drain(.7)
            send(b'\x1b','Escape cancels classification')
            wait(lambda:len([e for e in events() if e['event']=='final_prompt'])>before,'canceled router settles')
            assert not any('CANCEL' in r['user'] for r in requests if not r['classifier']),'Canceled main request escaped'
            prompt('Continue','NO_FEATURE_ROUTING')
            frame('05-after-cancellation')
            prompt('Add LIGHT branch fixture.','LIGHTWEIGHT_ROUTING')
            count=len([e for e in events() if e['event']=='session_branch'])
            send(b'/fixture-branch\r','native branch')
            wait(lambda:len([e for e in events() if e['event']=='session_branch'])>count,'native branch event')
            prompt('Continue','NO_FEATURE_ROUTING')
            prompt('Add LIGHT tree fixture.','LIGHTWEIGHT_ROUTING')
            count=len([e for e in events() if e['event']=='session_tree'])
            send(b'/fixture-tree\r','native tree rewind')
            wait(lambda:len([e for e in events() if e['event']=='session_tree'])>count,'native tree event')
            prompt('Continue','NO_FEATURE_ROUTING')
            frame('06-after-lifecycle')
            count=len([e for e in events() if e['event']=='session_switch'])
            send(b'/new\r','native new session')
            wait(lambda:len([e for e in events() if e['event']=='session_switch'])>count,'native session switch event')
            prompt('Continue','NO_FEATURE_ROUTING')
    if args.branch_cases:
        for choice,expected in [('allow','LIGHTWEIGHT_ROUTING'),('legacy','CONFIGURATION_ERROR'),('inherit','CONFIGURATION_ERROR')]:
            before=len([e for e in events() if e['event']=='scope'])
            send(('\x15/fixture-scope '+choice+'\r').encode(),'set private branch scope '+choice)
            wait(lambda:len([e for e in events() if e['event']=='scope'])>before,'branch scope saved')
            prompt('Add LIGHT scoped command.',expected)
        frame('07-scoped-routing')
    if args.rpc:
        process.terminate()
    else:
        send(b'\x15/fixture-exit\r','close private fixture')
    drain(1)
    status=process.wait(timeout=25)
    if not args.rpc: assert status==0,status
    initial=[e['data'] for e in events() if e['event']=='initial_prompt']
    final=[e['data'] for e in events() if e['event']=='final_prompt']
    assert len(initial)==len(final),(len(initial),len(final))
    if args.host=='omp':
        for original,result in zip(initial,final):
            blocks=original['systemPrompt']
            actual=result['systemPrompt']
            assert actual[:len(blocks)]==blocks,'Original native blocks changed'
            assert len(actual) in [len(blocks),len(blocks)+1]
    if args.rpc:
        statuses=[]
        for line in raw.decode(errors='replace').splitlines():
            try: message=json.loads(line)
            except json.JSONDecodeError: continue
            if message.get('method')=='setStatus' and message.get('statusKey') in ['feature-decision-output','feature-category']: statuses.append(message)
        assert len(statuses)>=8,statuses
        assert [s['statusKey'] for s in statuses[:2]]==['feature-decision-output','feature-category']
        assert all('statusText' not in s for s in statuses[:2])
        assert json.loads(statuses[2]['statusText'])=={'kind':'feature_lightweight','reason':'Synthetic selected-model decision. UNTRUSTED_REASON_SENTINEL'}
        assert statuses[3]['statusText']=='lightweight-feature'
        assert statuses[4]['statusText']==statuses[2]['statusText']
        assert statuses[5]['statusText']=='lightweight-feature'
        assert json.loads(statuses[6]['statusText'])['kind']=='feature_complex'
        assert statuses[7]['statusText']=='complex-feature'
        if args.full: assert all('statusText' not in s for s in statuses[-2:])
        (out/'rpc-statuses.json').write_text(json.dumps(statuses,indent=2)+'\n')
    classifiers=[r for r in requests if r['classifier']]
    for request in classifiers:
        body=request['body']
        assert body['model']=='fixture'
        assert len(body['messages'])==2,body['messages']
        assert [m['role'] for m in body['messages']]==['system','user']
        assert not body.get('tools'),body.get('tools')
        assert 'PRIVATE_SKILL_BODY_NOT_FOR_CLASSIFIER' not in str(body)
        assert 'PRIVATE_REFERENCE_NOT_FOR_CLASSIFIER' not in str(body)
        assert 'Previous request' not in request['user'],'Unrelated task context leaked'
    for request in requests:
        if not request['classifier']:
            systems=str([m['content'] for m in request['body']['messages'] if m['role'] in ['system','developer']])
            assert 'UNTRUSTED_REASON_SENTINEL' not in systems
            assert 'PRIVATE_CLASSIFIER_THINKING_SENTINEL' not in str(request['body'])
except BaseException as error:
    failures.append(repr(error))
finally:
    (out/'terminal.ansi').write_bytes(raw)
    (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
    if process.poll() is None:
        os.killpg(process.pid,signal.SIGTERM)
        try: process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid,signal.SIGKILL)
            try: process.wait(timeout=10)
            except subprocess.TimeoutExpired: failures.append('SIGKILL pending; fixture process '+str(process.pid)+' blocked in host I/O')
    drain(.1)
    os.close(master)
    server.shutdown()
    (out/'terminal.ansi').write_bytes(raw)
    (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
    provenance={'package':package.name,'version':json.loads((package/'package.json').read_text())['version'],'host':args.host,'arguments':vars(args)|{'out':str(out),'policy_reference':str(args.policy_reference) if args.policy_reference else None},'scratch':str(scratch),'source':str(source),'command':command,'cwd':str(work),'environment':env,'commands':commands,'actions':actions,'exitCode':status,'processReturnCode':process.returncode,'frames':frames,'columns':140,'rows':48,'assertions':assertions,'failures':failures,'sourceSha256':{str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file() and 'node_modules' not in p.parts},'archiveSha256':hashlib.sha256(archive.read_bytes()).hexdigest() if archive else None}
    (out/'provenance.json').write_text(json.dumps(provenance,indent=2)+'\n')
print(json.dumps({'out':str(out),'failures':failures,'assertions':len(assertions)}))
if failures: raise SystemExit(1)
