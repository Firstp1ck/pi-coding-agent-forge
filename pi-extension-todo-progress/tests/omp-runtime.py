"""Bounded, offline PTY verification of actual Pi/OMP goal lifecycles.

Run through a resource limiter, env -i and unshare --user --map-root-user --net.
Only the private namespace loopback interface may be up.
"""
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
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--package', type=Path)
parser.add_argument('--linked', action='store_true')
parser.add_argument('--host', choices=['omp', 'pi'], default='omp')
parser.add_argument('--case', choices=['complete', 'waiting', 'pause', 'stale', 'limit', 'refusal', 'navigation', 'fallback', 'print', 'cancel', 'shutdown', 'dialog', 'ownership'], required=True)
args = parser.parse_args()
package = (args.package or Path(__file__).resolve().parents[1]).resolve()
root = Path(__file__).resolve().parents[2]
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=False)
runner_bytes=Path(__file__).read_bytes()
(out/'executed-fixture.py').write_bytes(runner_bytes)
scratch = Path(tempfile.mkdtemp(prefix='todo-native-'))
home, work = scratch / 'home', scratch / 'work'
agent = home / 'agent'
agent.mkdir(parents=True)
work.mkdir()
copy = work / package.name
shutil.copytree(package, copy, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
modules = work / 'node_modules/@firstpick'
modules.mkdir(parents=True)
shutil.copytree(root / 'pi-utils', work / 'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
(modules / 'pi-utils').symlink_to(work / 'pi-utils', target_is_directory=True)
# Package archives intentionally contain no contributor tests.
(host_file := work / 'sentinel.txt').write_text('PRIVATE_FIXTURE_SENTINEL\n')
requests, frames, actions = [], [], []
errors = []
gate = threading.Event()
process = None
raw = bytearray()
master = None
budget = {'complete': 8, 'waiting': 6, 'pause': 6, 'stale': 5, 'limit': 4, 'refusal': 2, 'navigation': 5, 'fallback': 3, 'print': 5, 'cancel': 3, 'shutdown': 3, 'dialog': 4, 'ownership': 2}[args.case]
goal_tool = 'firstpick_goal' if args.host == 'omp' else 'goal'
command_goal = '/firstpick-goal' if args.host == 'omp' else '/goal'
initial = [{'text': 'Inspect synthetic counter', 'status': 'in_progress'}, {'text': 'Verify expected value 2', 'status': 'pending'}]
completed = [{'text': item['text'], 'status': 'completed'} for item in initial]


def text_of(body):
    return '\n'.join(str(message.get('content', '')) for message in body['messages'])


def identities(body):
    text = text_of(body)
    goals = re.findall(r'Goal identity: ([\w-]+)', text)
    runs = re.findall(r'Run identity: ([\w-]+)', text)
    assert goals and runs, text
    return {'goalId': goals[-1], 'runId': runs[-1]}


def checkpoint(body, status='completed'):
    fields = identities(body) | {'status': status, 'summary': 'Synthetic counter checked'}
    if status == 'completed':
        fields |= {'coverage': ['Inspect and verify counter'], 'verificationEvidence': ['Fixed fixture counter equals 2']}
    elif status == 'continue':
        fields |= {'remainingWork': ['Verify expected value 2'], 'nextAction': 'Check the fixed counter'}
    else:
        fields |= {'waitingFor': 'Synthetic owned job notice', 'jobId': 'fixture-job-17'}
    return ('goal_checkpoint', fields)


def response(number, body):
    if args.case == 'complete':
        return [lambda: (goal_tool, {'goal': 'Verify synthetic counter equals 2'}),
                lambda: ('todo_update', {'tasks': initial}), lambda: checkpoint(body, 'continue'),
                lambda: 'Partial counter inspection finished.', lambda: ('todo_update', {'tasks': completed}),
                lambda: checkpoint(body), lambda: 'Counter equals 2; verification finished.'][number-1]()
    if args.case in ['waiting', 'navigation', 'dialog']:
        if args.case=='navigation' and number==4: return 'Status inquiry; waiting reference unchanged.'
        return [lambda: ('todo_update', {'tasks': initial}), lambda: checkpoint(body, 'waiting'),
                lambda: 'Waiting for fixture-job-17.', lambda: checkpoint(body),
                lambda: 'Job notice reassessed; counter verified.'][number-1]()
    if args.case in ['pause', 'cancel', 'shutdown']:
        return [lambda: ('todo_update', {'tasks': initial}), lambda: 'Partial inspection.',
                lambda: ('goal_resume', identities(body)), lambda: checkpoint(body),
                lambda: 'Resumed counter verification finished.'][number-1]()
    if args.case == 'stale':
        if number == 1:
            return (goal_tool, {'goal': 'Verify synthetic counter equals 2'})
        if number == 2:
            return ('goal_checkpoint', checkpoint(body)[1] | {'runId': 'stale-fixture-run'})
        if number == 3:
            assert 'does not match' in text_of(body), 'Stale identity was accepted'
            return checkpoint(body)
        return 'Stale identity refused; current identity verified.'
    if args.case == 'limit':
        return 'Partial inspection without observable changes.'
    if args.case == 'refusal':
        return 'REFUSAL'
    if args.case == 'fallback':
        if number == 1:
            return ('read', {'path': str(host_file)}, 'Goal: Read the private sentinel\n- [-] Inspect sentinel\n- [ ] Check result\n')
        return 'Private sentinel read; verification finished.'
    if args.case == 'ownership':
        return ('goal', {'op':'complete'}) if number==1 else 'Native fixture goal completed; package goal remains absent.'
    if args.case == 'print':
        if number == 1:
            return (goal_tool, {'goal': 'Verify print fixture'})
        if number == 2:
            return ('todo_update', {'tasks': completed})
        if number == 3:
            return checkpoint(body)
        return 'Print fixture verified.'
    raise AssertionError(args.case)


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        try:
            length = int(self.headers['Content-Length'])
            assert 0 < length < 2_000_000
            body = json.loads(self.rfile.read(length))
            requests.append(body)
            (out / 'requests.json').write_text(json.dumps(requests, indent=2)+'\n')
            number = len(requests)
            if number > budget:
                raise AssertionError('FIXED REQUEST BUDGET EXCEEDED')
            result = response(number, body)
            if (args.case == 'complete' and number == 3) or (args.case in ['pause', 'cancel', 'shutdown', 'fallback'] and number == 2):
                (out / 'gate-ready').write_text(str(number))
                if not gate.wait(timeout=30):
                    raise TimeoutError('Fixture response gate exceeded 30s')
            if isinstance(result, tuple):
                name, parameters = result[:2]
                prefix = result[2] if len(result) > 2 else ''
                delta = {'role': 'assistant', 'content': prefix, 'tool_calls': [{'index': 0, 'id': f'fixture-{number}',
                    'type': 'function', 'function': {'name': name, 'arguments': json.dumps(parameters)}}]}
                finish = 'tool_calls'
            else:
                delta = {'role': 'assistant', 'content': result}
                finish = 'content_filter' if result == 'REFUSAL' else 'stop'
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            for data, reason in [(delta, None), ({}, finish)]:
                chunk = {'id': f'fixture-{number}', 'object': 'chat.completion.chunk', 'created': 1, 'model': body['model'],
                    'choices': [{'index': 0, 'delta': data, 'finish_reason': reason}]}
                self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            # The pause case intentionally cancels this owned HTTP request.
            if args.case not in ['pause', 'cancel', 'shutdown']:
                errors.append('Unexpected connection cancellation')
        except Exception as error:
            errors.append(repr(error))
            (out / 'provider-errors.json').write_text(json.dumps(errors))
            if process and process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
models = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'private-fixture-only',
    'api': 'openai-completions', 'models': [{'id': name, 'name': 'Private scripted '+name, 'reasoning': False,
        'compat': {'supportsMultipleSystemMessages': True}, 'input': ['text'],
        'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 1024}
        for name in ['fixture', 'second']]}}}
(agent / ('models.yml' if args.host == 'omp' else 'models.json')).write_text(json.dumps(models))
settings = {'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple'], 'composer': {'predictions': False},
    'compaction': {'enabled': False}, 'retry': {'enabled': False}, 'startup': {'checkUpdate':False}, 'update':{'auto':False}, 'marketplace':{'autoUpdate':'off'}, 'enableInstallTelemetry': False}
(agent / ('config.yml' if args.host == 'omp' else 'settings.json')).write_text(json.dumps(settings))
observer = work / 'observer.ts'
observer.write_text('''import {appendFileSync, writeFileSync, readFileSync} from "node:fs";
export default function observer(pi) {
  let original;
  const oldFile=process.env.FIXTURE_OLD_SESSION;
  let target;
  const save=(event,ctx,extra={})=>appendFileSync(process.env.FIXTURE_EVENTS, JSON.stringify({event,mode:ctx.mode,hasUI:ctx.hasUI,model:ctx.model?.id,idle:ctx.isIdle(),pending:ctx.hasPendingMessages(),...extra})+"\\n");
  pi.on("before_agent_start",(event,ctx)=>{ original=structuredClone(event.systemPrompt); save("before",ctx,{original}); });
  for(const name of ["session_start","session_switch","session_branch","session_tree","agent_start","agent_end","agent_settled","session_shutdown"]) {
    pi.on(name,(event,ctx)=>{save(name,ctx,{willContinue:event.willContinue}); if(name==="session_start")ctx.ui.notify("TODO_FIXTURE_READY","info");});
  }
  pi.registerShortcut("ctrl+alt+f",{description:"Clear private fixture editor",handler:ctx=>ctx.ui.setEditorText("")});
  pi.registerCommand("fixture-state",{description:"Save disposable state",handler:async(args,ctx)=>{
    const entries=ctx.sessionManager.getBranch();
    writeFileSync(process.env.FIXTURE_STATE,JSON.stringify({entries,active:pi.getActiveTools(),model:ctx.model?.id,idle:ctx.isIdle(),pending:ctx.hasPendingMessages(),native:ctx.sessionModes?.getState?.(),capture:args},null,2));
    ctx.ui.notify("TODO_STATE_SAVED_"+args,"info");
  }});
  pi.registerCommand("fixture-disable",{description:"Disable extension tools",handler:async(_,ctx)=>{pi.setActiveTools(["read"]);const model=ctx.modelRegistry.find("fixture","second");if(model)await pi.setModel(model);ctx.ui.notify("TODO_TOOLS_DISABLED","info");}});
  pi.registerCommand("fixture-wake",{description:"Send synthetic native job notice",handler:async()=>{void pi.sendMessage({customType:"fixture-job",content:"Synthetic fixture-job-17 finished; reassess",display:false},{triggerTurn:true,deliverAs:"followUp"});}});
  pi.registerCommand("fixture-new",{description:"New private session",handler:async(_,ctx)=>{writeFileSync(oldFile,ctx.sessionManager.getSessionFile());const done=async fresh=>{fresh.ui.setEditorText("");fresh.ui.notify("TODO_NEW_SESSION","info");};if(ctx.fork)await ctx.newSession();else{await ctx.newSession();await done(ctx);}}});
  pi.registerCommand("fixture-restore",{description:"Restore private session",handler:async(_,ctx)=>{const done=async fresh=>{fresh.ui.setEditorText("");fresh.ui.notify("TODO_RESTORED_SESSION","info");};const previous=readFileSync(oldFile,"utf8");if(ctx.fork)await ctx.switchSession(previous);else{await ctx.switchSession(previous);await done(ctx);}}});
  pi.registerCommand("fixture-tree",{description:"Navigate private tree",handler:async(_,ctx)=>{const entries=ctx.sessionManager.getBranch();target=entries.find(e=>e.type==="model_change").id;await ctx.navigateTree(target,{summarize:false});ctx.ui.setEditorText("");ctx.ui.notify("TODO_TREE_CHANGED","info");}});
  pi.registerCommand("fixture-branch",{description:"Branch private session",handler:async(_,ctx)=>{const entries=ctx.sessionManager.getBranch();const last=entries.findLast(e=>e.type==="message"&&e.message?.role==="user");const done=async fresh=>{fresh.ui.setEditorText("");fresh.ui.notify("TODO_BRANCH_CHANGED","info");};if(ctx.branch){await ctx.branch(last.id);await done(ctx);}else await ctx.fork(last.id);}});
  pi.registerCommand("fixture-exit",{description:"Shut down private host",handler:async(_,ctx)=>{if(!ctx.isIdle())ctx.abort();ctx.shutdown();}});
}
''')
tail = work / 'tail.ts'
tail.write_text('''import {appendFileSync} from "node:fs";
export default function tail(pi){pi.on("before_agent_start",(event,ctx)=>{appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event:"after",prompt:event.systemPrompt,model:ctx.model?.id,active:pi.getActiveTools()})+"\\n");});}
''')
env = {'HOME': str(home), 'XDG_CONFIG_HOME': str(home/'config'), 'XDG_DATA_HOME': str(home/'data'),
    'XDG_CACHE_HOME': str(home/'cache'), 'PI_CODING_AGENT_DIR': str(agent), 'PATH': os.environ['PATH'],
    'TMPDIR': os.environ['TMPDIR'], 'PYTHONDONTWRITEBYTECODE': '1', 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor',
    'LANG': 'C.UTF-8', 'OMP_SKIP_SETUP': '1', 'PI_SKIP_VERSION_CHECK': '1',
    'FIXTURE_OLD_SESSION':str(work/'old-session-path'), 'FIXTURE_EVENTS': str(out/'events.jsonl'), 'FIXTURE_STATE': str(out/'state.json')}
link_record=None
if args.linked:
    assert args.host=='omp'
    link_command=[shutil.which('omp'),'plugin','link',str(copy)]
    linked=subprocess.run(link_command,cwd=work,env=env,capture_output=True,text=True,timeout=30)
    link_record={'command':link_command,'env':env,'cwd':str(work),'exitCode':linked.returncode,'stdout':linked.stdout,'stderr':linked.stderr}
    (out/'plugin-link.json').write_text(json.dumps(link_record,indent=2)+'\n')
    assert linked.returncode==0,linked.stderr
entry = copy / ('omp.ts' if args.host == 'omp' else 'index.ts')
command = [shutil.which(args.host), '--no-extensions', '--no-skills', '--no-context-files', '--model', 'fixture/fixture', '--thinking', 'off', '--tools', ('read,goal' if args.case=='ownership' else 'read') if args.host=='omp' else 'read,goal,goal_resume,goal_checkpoint,todo_update',
    '-e', str(observer), '-e', str(entry), '-e', str(tail)]
if args.linked:
    command.remove('--no-extensions')
    index=command.index(str(entry))
    del command[index-1:index+1]
if args.host == 'omp':
    command += ['--offline', '--no-lsp', '--no-title', '--no-rules', '--motion', 'none']
if args.case == 'print':
    command += ['-p', 'Verify the print fixture with a durable goal.']
started = time.monotonic()


def drain(seconds=0.1):
    deadline = time.monotonic()+seconds
    while time.monotonic()<deadline:
        if time.monotonic()-started>140:
            raise TimeoutError('Fixture exceeded 140s')
        ready, _, _ = select.select([master], [], [], min(0.1, max(0,deadline-time.monotonic())))
        if ready:
            try:
                data=os.read(master,65536)
            except OSError:
                return
            raw.extend(data)
            if b'\x1b[6n' in data:
                os.write(master,b'\x1b[1;1R')


def until(predicate, label, timeout=20):
    deadline=time.monotonic()+timeout
    while not predicate():
        if process.poll() is not None or time.monotonic()>deadline:
            if predicate(): break
            raise TimeoutError('Waiting for '+label)
        drain()
    drain(0.3)


def send(text):
    actions.append({'seconds':round(time.monotonic()-started,3),'send':text})
    os.write(master,b'\x15'+text.encode()+b'\r')
    drain(0.2)


def frame(name):
    (out/(name+'.ansi')).write_bytes(raw)
    frames.append({'raw':name+'.ansi','png':name+'.png'})


snapshot_count=0
def snapshot():
    global snapshot_count
    snapshot_count+=1
    token='capture-'+str(snapshot_count)
    if args.host=='pi':
        os.write(master,b'\x1b\x06')
        drain(0.2)
    start=len(raw)
    send('/fixture-state '+token)
    until(lambda:('TODO_STATE_SAVED_'+token).encode() in raw[start:],'actual saved state '+token)
    result=json.loads((out/'state.json').read_text())
    assert result['capture']==token
    return result


def goal(snapshot):
    states=[e['data'] for e in snapshot['entries'] if e.get('customType')=='todo-progress-goal-state']
    return states[-1] if states else None


def wait_requests(count):
    until(lambda:len(requests)>=count,f'{count} actual provider requests')


def wait_settled(count):
    def settled():
        path=out/'events.jsonl'
        if not path.exists(): return False
        events=[json.loads(line) for line in path.read_text().splitlines()]
        name='agent_settled' if args.host=='pi' else 'agent_end'
        return sum(e['event']==name and not e.get('willContinue') for e in events)>=count
    until(settled,f'{count} native settled runs')


def cleanup_daemons():
    # OMP detaches its worker daemon from the host process group. Match both
    # private HOME and private cwd so cleanup cannot touch another session.
    def owned():
        matches = []
        for proc in Path('/proc').iterdir():
            if not proc.name.isdigit():
                continue
            try:
                if not (proc/'cwd').resolve().is_relative_to(scratch):
                    continue
                command = (proc/'cmdline').read_bytes().split(b'\0')
                environment = (proc/'environ').read_bytes().split(b'\0')
                if command[:2] == [os.fsencode(shutil.which('omp')), b'__omp_worker_daemon'] and ('HOME='+str(home)).encode() in environment:
                    matches.append(int(proc.name))
            except (OSError, PermissionError):
                continue
        return matches

    stopped = []
    for sig in [signal.SIGTERM, signal.SIGKILL]:
        for pid in owned():
            try:
                os.kill(pid, sig)
                stopped.append({'pid': pid, 'signal': sig.name})
            except ProcessLookupError:
                pass
        deadline = time.monotonic()+2
        while owned() and time.monotonic() < deadline:
            time.sleep(0.05)
    remaining = owned()
    (out/'daemon-cleanup.json').write_text(json.dumps({'stopped': stopped, 'remaining': remaining}, indent=2)+'\n')
    if remaining:
        errors.append('Private detached OMP daemon cleanup failed: '+str(remaining))



error=None
exit_code=None
try:
    master,slave=pty.openpty()
    fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',52,140,0,0))
    process=subprocess.Popen(command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True)
    os.close(slave)
    if args.case=='print':
        until(lambda:process.poll() is not None,'print exit',30)
        assert process.returncode==0
        assert len(requests)==4,len(requests)
        sessions=list(agent.rglob('*.jsonl'))
        assert sessions
        entries=[json.loads(line) for file in sessions for line in file.read_text().splitlines()]
        assert goal({'entries':entries})['status']=='completed'
        result=next(e['message'] for e in entries if e.get('type')=='message' and e.get('message',{}).get('role')=='toolResult' and e['message'].get('toolName')=='todo_update')
        assert result['details']=={'type':'todo-progress','version':1,'tasks':completed,'goal':'Verify print fixture'},result
    else:
        until(lambda:b'TODO_FIXTURE_READY' in raw,'host ready',60)
        if args.case=='ownership':
            send('/goal Native fixture controller ownership')
        elif args.case=='dialog':
            send(command_goal)
            until(lambda:b'Set explicit goal' in raw,'native input dialog')
            frame('00-goal-input')
            os.write(master,b'\x1b')
            drain(0.7)
            assert not requests
            assert goal(snapshot()) is None
            send(command_goal)
            drain(0.3)
            send('Verify synthetic counter equals 2')
        elif args.case=='fallback':
            send('/fixture-disable')
            until(lambda:b'TODO_TOOLS_DISABLED' in raw,'disabled tools')
            send('Read and check the private sentinel without automatic continuation.')
        elif args.case in ['complete','stale']:
            send('Verify synthetic counter equals 2 with a durable goal.')
        else:
            send(command_goal+' Verify synthetic counter equals 2')
        if args.case in ['complete','pause','cancel','shutdown','fallback']:
            until(lambda:(out/'gate-ready').exists(),'provider gate')
            drain(0.5)
            frame('01-live-checklist')
            current=snapshot()
            todo=[e['data'] for e in current['entries'] if e.get('customType')=='todo-progress-state'][-1]
            assert todo['visible'] and len(todo['items'])==2,todo
            if args.case=='fallback':
                assert current['model']=='second'
                assert 'todo_update' not in current['active']
                assert todo['items']==[{'text':'Inspect sentinel','status':'partial'},{'text':'Check result','status':'todo'}],todo
            if args.case in ['pause','cancel']:
                if args.case=='pause': send('/goal-pause')
                else:
                    os.write(master,b'\x1b')
                    drain(0.7)
                until(lambda:b'Goal paused' in raw,'native or explicit pause')
                current=snapshot()
                stopped=goal(current)
                assert stopped['status']=='paused',stopped
                frame('02-paused')
            if args.case!='shutdown': gate.set()
        expected={'complete':7,'waiting':3,'pause':2,'stale':4,'limit':3,'refusal':1,'navigation':3,'fallback':2,'cancel':2,'shutdown':2,'dialog':3,'ownership':2}[args.case]
        wait_requests(expected)
        drain(1)
        if args.case=='pause':
            send('Resume the goal and finish counter verification.')
            wait_requests(5)
            drain(0.8)
        wait_settled(2 if args.case in ['complete','pause'] else 3 if args.case=='limit' else 0 if args.case=='shutdown' else 1)
        current=snapshot()
        state=goal(current)
        if args.case=='ownership':
            assert state is None
            assert current['native']['goal']['status']=='inactive',current.get('native')
            tools={tool['function']['name']:tool['function'] for tool in requests[0]['tools']}
            assert 'op' in tools['goal']['parameters']['properties'],tools['goal']
            assert 'goal' in tools['firstpick_goal']['parameters']['properties']
        elif args.case in ['complete','stale','pause']:
            assert state['status']=='completed',state
            assert state['continuations']==(1 if args.case=='complete' else 0),state
            if args.case=='pause':
                assert state['goalId']==stopped['goalId'] and state['runId']!=stopped['runId']
        elif args.case in ['cancel','shutdown']:
            assert state['status']=='paused' if args.case=='cancel' else state['status']=='running',state
        elif args.case=='limit':
            assert state['status']=='paused' and state['noProgressRuns']==3 and state['continuations']==2,state
        elif args.case=='refusal':
            assert state['status']=='paused',state
        elif args.case in ['waiting','navigation','dialog']:
            assert state['status']=='waiting' and state['checkpoint']['jobId']=='fixture-job-17',state
            frame('02-waiting')
            (out/'waiting-state.json').write_text(json.dumps(current,indent=2)+'\n')
            if args.case=='waiting':
                send('/fixture-wake')
                wait_requests(5)
                wait_settled(2)
                drain(0.3)
                current=snapshot()
                final=goal(current)
                assert final['status']=='completed' and final['goalId']==state['goalId'] and final['runId']!=state['runId'],final
            elif args.case=='navigation':
                send('Inspect goal status without resuming.')
                wait_requests(4)
                wait_settled(2)
                drain(0.3)
                assert goal(snapshot())['status']=='waiting'
                send('/fixture-branch')
                until(lambda:b'TODO_BRANCH_CHANGED' in raw or (args.host=='pi' and b'Forked to new session' in raw),'native branch')
                branched=snapshot()
                assert goal(branched)['status']=='paused',goal(branched)
                previous_starts=(out/'events.jsonl').read_text().count('session_start')
                send('/fixture-new')
                until(lambda:b'TODO_NEW_SESSION' in raw or (args.host=='pi' and (out/'events.jsonl').read_text().count('session_start')>previous_starts),'native new session')
                assert goal(snapshot()) is None
                previous_starts=(out/'events.jsonl').read_text().count('session_start')
                send('/fixture-restore')
                until(lambda:b'TODO_RESTORED_SESSION' in raw or (args.host=='pi' and (out/'events.jsonl').read_text().count('session_start')>previous_starts),'native restore session')
                restored=snapshot()
                assert goal(restored)['status']=='paused',goal(restored)
                send('/goal-status')
                drain(0.3)
                frame('03-restored-goal')
                send('/fixture-tree')
                until(lambda:b'TODO_TREE_CHANGED' in raw,'native tree change')
                tree=snapshot()
                # The initial explicit-model entry predates every fixture goal.
                assert goal(tree) is None
                assert len(tree['entries'])<len(current['entries'])
                assert not [e for e in tree['entries'] if e.get('customType')=='todo-progress-state']
                (out/'tree-state.json').write_text(json.dumps(tree,indent=2)+'\n')
                assert len(requests)==4
        frame('04-final-state')
        count=len(requests)
        drain(0.5)
        assert len(requests)==count,'Unexpected continuation after terminal state'
        send('/fixture-exit')
        gate.set()
        until(lambda:process.poll() is not None,'shutdown',20)
        assert process.returncode==0,process.returncode
        assert len(requests)==count
    assert not errors,errors
    events=[json.loads(line) for line in (out/'events.jsonl').read_text().splitlines()]
    if args.case=='print':assert all(not e.get('hasUI',False) for e in events)
    before=[e for e in events if e['event']=='before']
    after=[e for e in events if e['event']=='after']
    assert len(before)==len(after)
    for left,right in zip(before,after):
        if args.host=='omp':
            assert isinstance(left['original'],list)
            assert right['prompt'][:-1]==left['original'] or (args.linked and right['prompt']==left['original']),'Original prompt blocks changed'
        else:
            assert right['prompt'].startswith(left['original'])
        assert '[TODO PROGRESS POLICY]' in str(right['prompt'])
    if args.case=='fallback':
        assert all('If todo_update is unavailable or disabled' in str(e['prompt']) for e in after)
        assert all(body['model']=='second' for body in requests)
    if args.host=='omp':
        names=[tool['function']['name'] for body in requests for tool in body.get('tools',[])]
        if args.case!='fallback':
            assert 'firstpick_goal' in names and 'goal_checkpoint' in names
        if args.case!='ownership': assert 'goal' not in names,'Package shadowed native goal'
    exit_code=process.returncode
except Exception as exc:
    error=repr(exc)
    raise
finally:
    gate.set()
    (out/'terminal.ansi').write_bytes(raw)
    (out/'failure-context.json').write_text(json.dumps({'error':error,'actions':actions,'command':command,'env':env,'cwd':str(work),'requests':len(requests)},indent=2)+'\n')
    if process and process.poll() is None:
        os.killpg(process.pid,signal.SIGTERM)
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid,signal.SIGKILL)
            try: process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                errors.append('Owned host still in kernel I/O wait after SIGKILL; exit remains unconfirmed')
    if master is not None:
        os.close(master)
    cleanup_daemons()
    server.shutdown()
    server.server_close()
    (out/'terminal.ansi').write_bytes(raw)
    (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
    (out/'provenance.json').write_text(json.dumps({'package':'pi-extension-todo-progress','version':json.loads((package/'package.json').read_text())['version'],
        'host':args.host,'case':args.case,'linked':args.linked,'linkCommand':link_record,'command':command,'env':env,'cwd':str(work),'scratch':str(scratch),
        'exitCode':exit_code,'processExitCode':process.returncode if process else None,'error':error,'providerErrors':errors,
        'requestBudget':budget,'requestCount':len(requests),'actions':actions,'frames':frames,'columns':140,'rows':52,
        'sourceSha256':{str(p.relative_to(copy)):hashlib.sha256(p.read_bytes()).hexdigest() for p in copy.rglob('*') if p.is_file() and 'node_modules' not in p.parts},
        'hostSha256':os.environ.get('FIXTURE_HOST_HASH') or hashlib.file_digest(Path(command[0]).open('rb'),'sha256').hexdigest(),
        'runnerSha256':hashlib.sha256(runner_bytes).hexdigest(),
        'utilitySha256':{str(p.relative_to(work/'pi-utils')):hashlib.sha256(p.read_bytes()).hexdigest() for p in (work/'pi-utils').rglob('*') if p.is_file()},
        'capture':'Unmodified actual PTY bytes; fixed scripted provider in private loopback network namespace.'},indent=2)+'\n')
assert not errors, errors
print(json.dumps({'ok':True,'host':args.host,'case':args.case,'linked':args.linked,'linkCommand':link_record,'requests':len(requests),'out':str(out)}))
