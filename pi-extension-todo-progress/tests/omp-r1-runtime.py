"""Bounded actual OMP probes for the five parent-accepted R1 fixes.

Runs against source or an extracted package inside private NVMe scratch
and a loopback-only unshare user/network namespace.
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

parser = argparse.ArgumentParser()
parser.add_argument('--package', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--case', choices=['clear', 'slow-msg-end', 'canceled-reload', 'retry-runid', 'custom-identity', 'assistant-fallback', 'multi-tool'], required=True)
args = parser.parse_args()

pkg = args.package.resolve()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=False)
scratch = Path(tempfile.mkdtemp(prefix=f'todo-r1-{args.case}-'))
(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
frames = []
summary = {}
home, work = scratch / 'home', scratch / 'work'
agent = home / 'agent'
agent.mkdir(parents=True)
work.mkdir()

copy = work / 'package'
shutil.copytree(pkg, copy, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
modules = work / 'node_modules/@firstpick'
modules.mkdir(parents=True)
shutil.copytree(Path(__file__).resolve().parents[2] / 'pi-utils', work / 'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
(modules / 'pi-utils').symlink_to(work / 'pi-utils', target_is_directory=True)

requests, actions, errors = [], [], []
gate = threading.Event()
process = None
raw = bytearray()
master = None
budget = {'clear': 5, 'slow-msg-end': 4, 'canceled-reload': 4, 'custom-identity': 4, 'assistant-fallback': 4, 'multi-tool': 3, 'retry-runid': 5}[args.case]
(work/'sentinel.txt').write_text('PRIVATE_SENTINEL\n')

def text_of(body):
    return '\n'.join(str(m.get('content', '')) for m in body['messages'])

def identities(body):
    text = text_of(body)
    goals = re.findall(r'Goal identity: ([\w-]+)', text)
    runs = re.findall(r'Run identity: ([\w-]+)', text)
    return {'goalId': goals[-1], 'runId': runs[-1]} if goals and runs else None

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def do_POST(self):
        try:
            length = int(self.headers['Content-Length'])
            assert 0 < length < 2_000_000
            body = json.loads(self.rfile.read(length))
            requests.append(body)
            (out / 'requests.json').write_text(json.dumps(requests, indent=2) + '\n')
            n = len(requests)
            if n > budget:
                raise AssertionError('BUDGET EXCEEDED')

            if args.case == 'retry-runid' and n == 2:
                self.send_response(503)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'error': {'message': 'Transient 503 for retry test', 'type': 'server_error'}}).encode())
                self.wfile.flush()
                return

            if args.case == 'canceled-reload' and n == 1:
                (out / 'gate-ready').write_text('1')
                if not gate.wait(timeout=25):
                    raise TimeoutError('Gate timeout')

            if args.case == 'assistant-fallback':
                result = ('read', {'path': str(work/'sentinel.txt')}, 'VISIBLE_ANSWER\n- [ ] Synthetic checklist item\nUNRELATED_TAIL') if n == 1 else 'Canonical assistant fixture finished.'
                if n == 2:
                    (out/'gate-ready').write_text('2')
                    if not gate.wait(timeout=20): raise TimeoutError('Checklist gate timeout')
            elif args.case == 'custom-identity':
                result = 'Unrelated ordinary request completed.'
            elif args.case == 'multi-tool':
                result = [('firstpick_goal', {'goal': 'Must be refused'}), ('read', {'path': str(work/'sentinel.txt')})] if n == 1 else 'Multi-tool control refused.'
            elif args.case == 'clear':
                if n == 1:
                    result = ('todo_update', {'tasks': [{'text': 'Step 1', 'status': 'in_progress'}]})
                elif n == 2:
                    ids = identities(body)
                    result = ('goal_checkpoint', ids | {'status': 'waiting', 'summary': 'Await job', 'waitingFor': 'Job 17', 'jobId': 'fixture-job-17'})
                elif n == 3:
                    result = 'Waiting for fixture-job-17.'
                else:
                    result = 'Post-clear reply.'
            elif args.case == 'slow-msg-end':
                if n == 1:
                    result = ('firstpick_goal', {'goal': 'Verify sole tool call with sibling async message_end'})
                elif n == 2 and identities(body):
                    result = ('goal_checkpoint', identities(body) | {'status': 'completed', 'summary': 'Sole control verified', 'coverage': ['Sole goal'], 'verificationEvidence': ['Fixed scripted expectation']})
                else:
                    result = 'Done after firstpick_goal.'
            elif args.case == 'canceled-reload':
                if n == 1:
                    result = 'Finished first ordinary prompt.'
                else:
                    result = 'Post-restore reply.'
            elif args.case == 'retry-runid':
                if n == 1:
                    result = ('firstpick_goal', {'goal': 'Verify one runId across native retry'})
                elif n == 3:
                    ids = identities(body)
                    result = ('goal_checkpoint', ids | {'status': 'completed', 'summary': 'Done after retry', 'coverage': ['Retry'], 'verificationEvidence': ['Checked']})
                else:
                    result = 'Retry complete.'

            if isinstance(result, (tuple, list)):
                calls = result if isinstance(result, list) else [result]
                prefix = result[2] if isinstance(result, tuple) and len(result) > 2 else ''
                delta = {'role': 'assistant', 'content': prefix, 'tool_calls': [{'index': i, 'id': f'repro-{n}-{i}', 'type': 'function', 'function': {'name': call[0], 'arguments': json.dumps(call[1])}} for i, call in enumerate(calls)]}
                finish = 'tool_calls'
            else:
                delta = {'role': 'assistant', 'content': result}
                finish = 'stop'

            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            for data, reason in [(delta, None), ({}, finish)]:
                chunk = {'id': f'repro-{n}', 'object': 'chat.completion.chunk', 'created': 1, 'model': body['model'], 'choices': [{'index': 0, 'delta': data, 'finish_reason': reason}]}
                self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as exc:
            errors.append(repr(exc))
            (out / 'provider-errors.json').write_text(json.dumps(errors))
            if process and process.poll() is None:
                os.killpg(process.pid, signal.SIGTERM)

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()

models = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'private-fixture-only',
    'api': 'openai-completions', 'models': [{'id': 'fixture', 'name': 'Private scripted fixture', 'reasoning': False,
    'compat': {'supportsMultipleSystemMessages': True}, 'input': ['text'],
    'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 1024}]}}}
(agent / 'models.yml').write_text(json.dumps(models))

retry_cfg = {'enabled': True, 'maxRetries': 2, 'baseDelayMs': 50} if args.case == 'retry-runid' else {'enabled': False}
settings = {'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple'], 'composer': {'predictions': False},
    'compaction': {'enabled': False}, 'retry': retry_cfg, 'startup': {'checkUpdate': False}, 'update': {'auto': False},
    'marketplace': {'autoUpdate': 'off'}, 'enableInstallTelemetry': False}
(agent / 'config.yml').write_text(json.dumps(settings))

observer = work / 'observer.ts'
observer.write_text('''import {appendFileSync, writeFileSync, readFileSync} from "node:fs";
export default function observer(pi) {
  const oldFile = process.env.FIXTURE_OLD_SESSION;
  let holdStartup = false;
  pi.registerCommand('fixture-arm', { description: 'Hold one private startup', handler: async (_, ctx) => { holdStartup = true; ctx.ui.notify('STARTUP_ARMED', 'info'); }});
  pi.on('before_agent_start', async (_, ctx) => {
    if (!holdStartup) return;
    holdStartup = false;
    ctx.ui.notify('STARTUP_HELD', 'info');
    await new Promise(resolve => ctx.setTimeout(resolve, 2200));
  });
  pi.registerCommand('fixture-history', { description: 'Historical notice', handler: async (_, ctx) => {
    await pi.sendMessage({ customType: 'fixture-historical-notice', content: 'Historical custom notice', display: false });
    ctx.ui.notify('HISTORY_ADDED', 'info');
  }});
  pi.on('context', (event, ctx) => {
    appendFileSync(process.env.FIXTURE_EVENTS, JSON.stringify({event:'custom_identity_oracle', branch:ctx.sessionManager.getBranch().filter(e=>e.type==='custom_message'), context:event.messages.filter(m=>m.role==='custom')})+'\\n');
  });
  pi.on('assistant_message', (event) => {
    appendFileSync(process.env.FIXTURE_EVENTS, JSON.stringify({event:'canonical_before',message:event.message})+'\\n');
  });
  const save = (event, ctx, extra={}) => appendFileSync(process.env.FIXTURE_EVENTS, JSON.stringify({event, idle: ctx.isIdle(), pending: ctx.hasPendingMessages(), ...extra}) + "\\n");
  for (const name of ["session_start","session_switch","session_clear","session_branch","session_tree","agent_start","agent_end","session_shutdown"]) {
    pi.on(name, (event, ctx) => {
      save(name, ctx, { willContinue: event?.willContinue, stopReason: event?.messages?.at(-1)?.stopReason });
      if (name === 'agent_end' && event?.messages?.at(-1)?.stopReason === 'aborted') ctx.ui.setEditorText('');
      if (name === "session_start") ctx.ui.notify("REPRO_READY", "info");
      if (name === "session_clear") ctx.ui.notify("REPRO_CLEARED", "info");
    });
  }
  pi.registerCommand("fixture-state", { description: "Save state", handler: async (a, ctx) => {
    writeFileSync(process.env.FIXTURE_STATE, JSON.stringify({ entries: ctx.sessionManager.getBranch(), capture: a }, null, 2));
    ctx.ui.notify("REPRO_STATE_" + a, "info");
  }});
  pi.registerCommand("fixture-wake", { description: "Wake", handler: async () => {
    void pi.sendMessage({ customType: "fixture-job", content: "Synthetic fixture-job-17 finished; reassess", display: false }, { triggerTurn: true, deliverAs: "followUp" });
  }});
  pi.registerCommand("fixture-new", { description: "New", handler: async (_, ctx) => {
    writeFileSync(oldFile, ctx.sessionManager.getSessionFile());
    await ctx.newSession();
    ctx.ui.setEditorText('');
    ctx.ui.notify("REPRO_NEW", "info");
  }});
  pi.registerCommand("fixture-restore", { description: "Restore", handler: async (_, ctx) => {
    await ctx.switchSession(readFileSync(oldFile, "utf8"));
    ctx.ui.setEditorText('');
    ctx.ui.notify("REPRO_RESTORED", "info");
  }});
  pi.registerCommand("fixture-exit", { description: "Exit", handler: async (_, ctx) => { if (!ctx.isIdle()) ctx.abort(); ctx.shutdown(); }});
}
''')

slow_ext = work / 'slow-msg-end.ts'
slow_ext.write_text('''export default function slowMsgEnd(pi) {
  pi.on("message_end", async () => {
    await new Promise(resolve => setTimeout(resolve, 120));
  });
}
''')

env = {
    'HOME': str(home), 'XDG_CONFIG_HOME': str(home/'config'), 'XDG_DATA_HOME': str(home/'data'),
    'XDG_CACHE_HOME': str(home/'cache'), 'PI_CODING_AGENT_DIR': str(agent), 'PATH': os.environ['PATH'],
    'TMPDIR': os.environ['TMPDIR'], 'PYTHONDONTWRITEBYTECODE': '1', 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor',
    'LANG': 'C.UTF-8', 'OMP_SKIP_SETUP': '1', 'PI_SKIP_VERSION_CHECK': '1',
    'FIXTURE_OLD_SESSION': str(work/'old-session'), 'FIXTURE_EVENTS': str(out/'events.jsonl'), 'FIXTURE_STATE': str(out/'state.json')
}

cmd = [shutil.which('omp'), '--no-extensions', '--no-skills', '--no-context-files', '--model', 'fixture/fixture',
       '--thinking', 'off', '--tools', 'read', '--offline', '--no-lsp', '--no-title', '--no-rules', '--motion', 'none',
       '-e', str(observer)]
if args.case == 'slow-msg-end':
    cmd += ['-e', str(slow_ext)]
cmd += ['-e', str(copy / 'omp.ts')]

started = time.monotonic()

def drain(seconds=0.1):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        if time.monotonic() - started > 80:
            raise TimeoutError('Repro exceeded 80s')
        ready, _, _ = select.select([master], [], [], min(0.1, max(0, deadline - time.monotonic())))
        if ready:
            try:
                data = os.read(master, 65536)
            except OSError:
                return
            raw.extend(data)
            if b'\x1b[6n' in data:
                os.write(master, b'\x1b[1;1R')

def until(pred, label, timeout=25):
    deadline = time.monotonic() + timeout
    while not pred():
        if process.poll() is not None or time.monotonic() > deadline:
            if pred(): break
            raise TimeoutError('Waiting for ' + label)
        drain()
    drain(0.3)

def send(text):
    actions.append({'t': round(time.monotonic() - started, 3), 'send': text})
    os.write(master, b'\x15' + text.encode() + b'\r')
    drain(0.25)

snap_i = 0
def snapshot(label):
    global snap_i
    snap_i += 1
    tok = f'{label}-{snap_i}'
    start = len(raw)
    send('/fixture-state ' + tok)
    until(lambda: ('REPRO_STATE_' + tok).encode() in raw[start:], 'state ' + tok)
    data = json.loads((out / 'state.json').read_text())
    (out / f'state-{tok}.json').write_text(json.dumps(data, indent=2) + '\n')
    return data

def goal_of(snap):
    states = [e['data'] for e in snap['entries'] if e.get('customType') == 'todo-progress-goal-state']
    return states[-1] if states else None

def cleanup_daemons():
    def owned():
        matches = []
        for proc in Path('/proc').iterdir():
            if not proc.name.isdigit(): continue
            try:
                if not (proc/'cwd').resolve().is_relative_to(scratch): continue
                c = (proc/'cmdline').read_bytes().split(b'\0')
                e = (proc/'environ').read_bytes().split(b'\0')
                if c[:2] == [b'/home/firstpick/.local/bin/omp', b'__omp_worker_daemon'] and ('HOME='+str(home)).encode() in e:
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
            except ProcessLookupError: pass
        dl = time.monotonic() + 2
        while owned() and time.monotonic() < dl: time.sleep(0.05)
    remaining = owned()
    (out/'daemon-cleanup.json').write_text(json.dumps({'stopped': stopped, 'remaining': remaining}, indent=2)+'\n')
    assert not remaining, remaining

def frame(name):
    (out/(name+'.ansi')).write_bytes(raw)
    frames.append({'raw':name+'.ansi','png':name+'.png'})

try:
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
    process = subprocess.Popen(cmd, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    os.close(slave)
    until(lambda: b'REPRO_READY' in raw, 'ready', 45)

    if args.case == 'clear':
        send('/firstpick-goal Verify counter across clear')
        until(lambda: len(requests) >= 3, '3 reqs to waiting')
        drain(0.8)
        before_clear = snapshot('before-clear')
        summary['beforeClearGoal'] = goal_of(before_clear)
        send('/clear')
        until(lambda: (out / 'events.jsonl').exists() and any(json.loads(line).get('event') == 'session_clear' for line in (out / 'events.jsonl').read_text().splitlines()), 'recorded session_clear')
        drain(0.5)
        after_clear = snapshot('after-clear')
        summary['afterClearGoal'] = goal_of(after_clear)
        # Now send /fixture-wake AFTER /clear!
        send('/fixture-wake')
        until(lambda: len(requests) >= 4, 'post-clear wake request')
        drain(0.8)
        after_wake = snapshot('after-wake')
        summary['afterWakeGoal'] = goal_of(after_wake)
        summary['req4HasGoalContext'] = '[GOAL EXECUTION CONTEXT]' in text_of(requests[3])
        summary['req4GoalTextPresent'] = 'Verify counter across clear' in text_of(requests[3])
        assert summary['beforeClearGoal']['status'] == 'waiting'
        assert summary['afterClearGoal']['status'] == 'paused', summary['afterClearGoal']
        assert summary['afterWakeGoal']['status'] == 'paused'
        assert summary['afterWakeGoal']['runId'] == summary['beforeClearGoal']['runId']
        send('/goal-status')
        drain(0.4)
        frame('01-paused-after-native-clear')

    elif args.case == 'slow-msg-end':
        send('Verify synthetic counter with a durable goal.')
        until(lambda: len(requests) >= 2, '2 reqs')
        drain(0.8)
        st = snapshot('after-slow')
        tool_results = [e['message'] for e in st['entries'] if e.get('type') == 'message' and e.get('message', {}).get('role') == 'toolResult']
        summary['toolResults'] = tool_results
        summary['goalState'] = goal_of(st)
        control = next(m for m in tool_results if m.get('toolName') == 'firstpick_goal')
        assert not control.get('isError'), control
        until(lambda: len(requests) == 3, 'completed sole control')
        drain(0.5)
        assert goal_of(snapshot('completed-sole'))['status'] == 'completed'
        frame('01-sole-control-completed')

    elif args.case == 'canceled-reload':
        send('/fixture-history')
        until(lambda: b'HISTORY_ADDED' in raw, 'history')
        send('First ordinary request while busy.')
        until(lambda: (out / 'gate-ready').exists(), 'gate')
        drain(0.3)
        send('/firstpick-goal CANCELED_SECRET_GOAL_TEXT')
        drain(0.5)
        send('/goal-pause')
        until(lambda: b'Paused 1 queued goal' in raw, 'queued pause')
        gate.set()
        drain(1.5)
        before_reload = snapshot('before-reload')
        user_entries = [e['message'] for e in before_reload['entries'] if e.get('type') == 'message' and e.get('message', {}).get('role') == 'user']
        summary['persistedUserMessagesBeforeReload'] = user_entries
        send('/fixture-new')
        until(lambda: b'REPRO_NEW' in raw, 'new')
        send('/fixture-restore')
        until(lambda: b'REPRO_RESTORED' in raw, 'restore')
        send('Unrelated follow-up after restore.')
        until(lambda: len(requests) >= 2, 'req after restore')
        drain(0.8)
        last_req_text = text_of(requests[-1])
        summary['reqCount'] = len(requests)
        summary['leakedCanceledGoalInRestoredRequest'] = 'CANCELED_SECRET_GOAL_TEXT' in last_req_text
        summary['lastRequestUserMessages'] = [m for m in requests[-1]['messages'] if m.get('role') == 'user']
        assert not summary['leakedCanceledGoalInRestoredRequest'], summary
        assert len(requests) == 3
        assert goal_of(snapshot('restored-filtered')) is None
        frame('01-canceled-kickoff-restored')

    elif args.case == 'custom-identity':
        send('/fixture-history')
        until(lambda: b'HISTORY_ADDED' in raw, 'history')
        send('Persist historical notice before restoration.')
        until(lambda: len(requests) == 1, 'persisted history request')
        drain(0.8)
        send('/fixture-new')
        until(lambda: b'REPRO_NEW' in raw, 'new')
        send('/fixture-restore')
        until(lambda: b'REPRO_RESTORED' in raw, 'restore')
        send('/fixture-arm')
        until(lambda: b'STARTUP_ARMED' in raw, 'armed')
        send('/firstpick-goal CANCELED_STANDALONE_TEXT')
        until(lambda: b'STARTUP_HELD' in raw, 'held startup')
        send('/goal-pause')
        until(lambda: b'Paused 1 queued goal' in raw, 'paused queued goal')
        until(lambda: sum(json.loads(line)['event'] == 'agent_end' for line in (out/'events.jsonl').read_text().splitlines()) >= 2, 'canceled run ended')
        drain(0.4)
        assert len(requests) == 1, 'Historical custom notice masked standalone cancellation'
        events = [json.loads(line) for line in (out/'events.jsonl').read_text().splitlines()]
        oracles = [e for e in events if e['event'] == 'custom_identity_oracle' and e['branch'] and e['context']]
        oracle = oracles[-1]
        stored = next(e for e in oracle['branch'] if e['customType'] == 'fixture-historical-notice')
        context = next(e for e in oracle['context'] if e['customType'] == 'fixture-historical-notice')
        assert isinstance(stored['timestamp'], str) and isinstance(context['timestamp'], (int,float))
        summary['timestampOracle'] = {'stored': stored, 'context': context}
        assert goal_of(snapshot('no-activation')) is None
        frame('01-restored-notice-cancellation')
        # Stock OMP retains its native input queue after this canceled startup.
        # Drain that queue with an explicit ordinary request before shutdown.
        send('Unrelated request after canceled startup.')
        until(lambda: len(requests) >= 3, 'ordinary request and native queue drain')
        until(lambda: sum(json.loads(line)['event'] == 'agent_end' for line in (out/'events.jsonl').read_text().splitlines()) >= 3, 'ordinary run settled')
        assert all('CANCELED_STANDALONE_TEXT' not in text_of(body) for body in requests)
        assert goal_of(snapshot('queue-drained')) is None
        summary['nativeQueueDrainRequests'] = 2
        send('/clear')
        until(lambda: 'session_clear' in (out/'events.jsonl').read_text(), 'clear native queue before shutdown')
        summary['nativeQueueClearedBeforeShutdown'] = True

    elif args.case == 'assistant-fallback':
        send('Show the synthetic checklist without automatic continuation.')
        until(lambda: (out/'gate-ready').exists(), 'checklist gate')
        first = snapshot('canonical-checklist')
        assistant = next(e['message'] for e in first['entries'] if e.get('type') == 'message' and e.get('message',{}).get('role') == 'assistant')
        assert assistant['content'][0]['text'] == 'VISIBLE_ANSWER\nUNRELATED_TAIL', assistant
        tool = assistant['content'][1]
        assert tool['type'] == 'toolCall' and tool['name'] == 'read' and tool['arguments'] == {'path':str(work/'sentinel.txt')}
        original = next(e['message'] for e in [json.loads(line) for line in (out/'events.jsonl').read_text().splitlines()] if e['event'] == 'canonical_before')
        for key, value in original.items():
            if key != 'content': assert assistant[key] == value, (key, value, assistant.get(key))
        assert assistant['content'][1:] == original['content'][1:]
        todo = [e['data'] for e in first['entries'] if e.get('customType') == 'todo-progress-state'][-1]
        assert todo['visible'] and todo['items'] == [{'status':'todo','text':'Synthetic checklist item'}]
        assert any('VISIBLE_ANSWER\nUNRELATED_TAIL' in str(m.get('content')) for m in requests[1]['messages'] if m['role'] == 'assistant')
        assert all('Synthetic checklist item' not in str(m.get('content')) for m in requests[1]['messages'] if m['role'] == 'assistant')
        summary['canonicalAssistant'] = assistant
        frame('01-canonical-text-and-widget')
        gate.set()
        drain(0.8)

    elif args.case == 'multi-tool':
        send('Verify multi-tool batch refusal.')
        until(lambda: len(requests) == 2, 'multi-tool response')
        drain(0.8)
        current = snapshot('multi-refused')
        control = next(e['message'] for e in current['entries'] if e.get('type') == 'message' and e.get('message',{}).get('toolName') == 'firstpick_goal')
        assert control['isError'] and 'sole tool call' in str(control['content']), control
        assert goal_of(current) is None
        frame('01-multiple-control-refused')

    elif args.case == 'retry-runid':
        send('Verify runId across native retry.')
        until(lambda: len(requests) >= 4, '4 reqs across retry')
        drain(0.8)
        st = snapshot('after-retry')
        summary['req2Ids'] = identities(requests[1])
        summary['req3Ids'] = identities(requests[2])
        summary['events'] = [json.loads(l) for l in (out/'events.jsonl').read_text().splitlines()]
        summary['goalState'] = goal_of(st)
        assert summary['req2Ids'] == summary['req3Ids']
        assert summary['goalState']['status'] == 'completed'
        assert sum(e['event'] == 'agent_start' for e in summary['events']) == 1
        frame('01-one-native-run-across-retry')

    expected = {'clear':4,'slow-msg-end':3,'canceled-reload':3,'custom-identity':3,'assistant-fallback':2,'multi-tool':2,'retry-runid':4}[args.case]
    drain(0.5)
    assert len(requests) == expected, (len(requests), expected)
    send('/fixture-exit')
    gate.set()
    until(lambda: process.poll() is not None, 'exit', 20)
    summary['exitCode'] = process.returncode
    assert process.returncode == 0
    assert not errors, errors
except Exception as error:
    summary['error'] = repr(error)
    frame('failure')
    raise
finally:
    gate.set()
    (out/'terminal.ansi').write_bytes(raw)
    (out/'failure-context.json').write_text(json.dumps({'summary':summary,'command':cmd,'env':env,'cwd':str(work),'actions':actions,'requests':len(requests)},indent=2)+'\n')
    if process and process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
        try: process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=3)
    if master is not None: os.close(master)
    cleanup_daemons()
    server.shutdown()
    server.server_close()
    (out / 'terminal.ansi').write_bytes(raw)
    (out / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n')
    (out/'requests.json').write_text(json.dumps(requests, indent=2)+'\n')
    (out/'provenance.json').write_text(json.dumps({'command':cmd,'cwd':str(work),'env':env,'scratch':str(scratch),'case':args.case,'requestBudget':budget,'requestCount':len(requests),'actions':actions,'columns':140,'rows':52,'frames':frames,'processExitCode':process.returncode,'error':summary.get('error'),'providerErrors':errors,'sourceSha256':{str(p.relative_to(copy)):hashlib.sha256(p.read_bytes()).hexdigest() for p in copy.rglob('*') if p.is_file()},'runnerSha256':hashlib.sha256((out/'executed-fixture.py').read_bytes()).hexdigest()}, indent=2)+'\n')

print(json.dumps({'case': args.case, 'errors': errors, 'summary': summary}, indent=2))
