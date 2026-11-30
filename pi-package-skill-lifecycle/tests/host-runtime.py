"""Private parent-only Pi/OMP fixture; invoke through t3-build env -i ... unshare -Urn."""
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
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser(description=__doc__)
for option in ('package', 'bin-dir', 'out'):
    parser.add_argument('--' + option, type=Path, required=True)
parser.add_argument('--host', choices=['omp', 'pi'], required=True)
args = parser.parse_args()
package = args.package.resolve()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=False)
(out / 'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
subprocess.run(['ip', 'link', 'set', 'lo', 'up'], check=True, timeout=5)
scratch = Path(tempfile.mkdtemp(prefix='lifecycle-parent-'))
home = scratch / 'home'
agent = home / 'agent'
work = scratch / 'project'
for folder in (home, agent, work):
    folder.mkdir(parents=True, exist_ok=True)
(work / '.git').mkdir()
reports = work / 'reports'
reports.mkdir()
tools = ['remember_note', 'memory_search', 'skill_memory_add', 'skill_memory_read', 'skill_memory_search', 'skill_memory_list',
         'skillbank_audit', 'skillbank_find_overlap', 'skillbank_prune_plan', 'skillbank_run_tests',
         'skill_eval_run', 'skill_eval_all', 'skill_create_draft', 'skill_create_from_notes', 'skill_create_from_patch', 'skill_refinement_plan']
commands = ['remember', 'memory-search', 'skill-memory-add', 'skill-memory-read', 'skill-memory-search', 'skill-memory-list',
            'memory-helper-status', 'skillbank-audit', 'skillbank-overlap', 'skillbank-prune-plan']
skills = ['skill-bank-manager', 'skill-creator', 'skill-evaluator', 'skill-refinement-loop']
good_body = '---\nname: fixture-good\ndescription: Use when reviewing amber fixture transformations with exact evidence, safe verification, and repeatable code maintenance.\n---\n\n# Amber fixture\n\n## When to Use\n\nUse for repeatable amber fixture verification, not unrelated work.\n\n## Workflow\n\n1. Inspect the supplied amber fixture.\n2. Compare exact output with the expected amber bytes.\n3. Report any mismatch before changing anything.\n\n## Verification\n\nCompare literal fixture bytes; use only inspected synthetic tests.\n\n## Safety and Failure Modes\n\nRead only by default. Ask for user confirmation before destructive changes. Never store secrets.\n'
good = work / 'targets/fixture-good'
good.mkdir(parents=True)
(good / 'SKILL.md').write_text(good_body)
(good / 'tests').mkdir()
(good / 'tests/test_fixture.py').write_text('import unittest\nfrom pathlib import Path\nclass Fixture(unittest.TestCase):\n def test_selected(self):\n  Path(__file__).with_name("ran.txt").write_text("selected harmless test\\n")\n  self.assertEqual("amber", "amber")\n')
bad = work / 'targets/invalid'
bad.mkdir()
(bad / 'SKILL.md').write_text('# Missing frontmatter fixture\n')
eval_root = work / 'evaluation-root'
eval_root.mkdir()
shutil.copytree(good, eval_root / 'fixture-good')


def bank_fixture(name, names, script):
    root = work / 'banks' / name
    root.mkdir(parents=True)
    (root / 'package.json').write_text(json.dumps({'name': name, 'scripts': {'test': 'node fixture.mjs'}, 'pi': {'skills': ['./skills']}}))
    (root / 'fixture.mjs').write_text(script)
    for skill in names:
        folder = root / 'skills' / skill
        folder.mkdir(parents=True)
        (folder / 'SKILL.md').write_text(good_body.replace('name: fixture-good', 'name: ' + skill))
    return root


shared = bank_fixture('shared', ['alpha', 'beta'], 'import fs from "node:fs";fs.appendFileSync("intervals.jsonl",JSON.stringify({event:"start",at:Date.now()})+"\\n");fs.appendFileSync("ran.txt","ran\\n");console.log("HARMLESS_SHARED_OK");await new Promise(r=>setTimeout(r,500));fs.appendFileSync("intervals.jsonl",JSON.stringify({event:"end",at:Date.now()})+"\\n");\n')
failing = bank_fixture('failing', ['failure'], 'console.error("HARMLESS_EXIT_SEVEN");process.exit(7);\n')
waiting_script = 'import fs from "node:fs";fs.writeFileSync("started.txt","started\\n");console.log("HARMLESS_WAIT_STARTED");await new Promise(r=>setTimeout(r,60000));fs.writeFileSync("late.txt","unexpected\\n");\n'
slow = bank_fixture('slow', ['slow'], waiting_script)
cancel = bank_fixture('cancel', ['cancel'], waiting_script)
settings_bank = {'skills': [], 'packages': [str(shared), str(failing), str(slow), str(cancel)]}
(agent / 'settings.json').write_text(json.dumps(settings_bank))
notes = '# Successful procedure\n\n1. Inspect /home/synthetic-fixture/project/input.md before editing.\n2. Apply the reviewed amber transformation.\n3. Verify the amber output matches the expected fixture.\n'
patch = notes.replace('amber', 'violet').replace('input.md', 'PATCH.md')
(work / 'notes.md').write_text(notes)
(work / 'PATCH.md').write_text(patch)
reuse = {'reusability': 'confirmed', 'reusabilityEvidence': 'Explicit fixture confirmation of three successful reusable maintenance runs.'}
routing = {'description': 'Use when amber fixture work needs a repeatable reviewed transformation.', 'leadingWords': ['amber'],
           'branches': ['amber fixture maintenance'], 'shouldTrigger': ['Repeat the reviewed amber fixture maintenance'], 'shouldNotTrigger': ['Unrelated one-off prose editing']}
evidence = {'skill': 'fixture-good', 'failure': 'Observed 0 exact citations; expected 2.',
            'evidence': ['Fixture assertion: citations.length was 0, expected 2.', 'User correction: include exact code excerpts.'],
            'rootCauseHypothesis': 'The routing instructions omit an evidence-mode requirement.',
            'patchSummary': 'Require evidence mode for exact citation requests.',
            'regressionTest': 'Assert two exact citations for the supplied fixture.',
            'verificationSteps': ['Review the two cited fixture excerpts.'], 'skillPackagePath': str(good)}
cases = {
    'DAILY': [('remember_note', {'note': 'daily amber fixture'})],
    'DAILY_SEARCH': [('memory_search', {'query': 'amber'})],
    'MEMORY_ADD': [('skill_memory_add', {'skill': '/skill:Repo_Explorer', 'note': 'first amber', 'kind': 'Observation'})],
    'MEMORY_SECOND': [('skill_memory_add', {'skill': 'repo-explorer', 'note': 'second amber'})],
    'MEMORY_READ': [('skill_memory_read', {'skill': '@Repo_Explorer'})],
    'MEMORY_SEARCH': [('skill_memory_search', {'query': 'amber', 'limit': 1})],
    'MEMORY_LIST': [('skill_memory_list', {'limit': 1})],
    'SENSITIVE': [('skill_memory_add', {'skill': 'repo-explorer', 'note': 'password=fixture123456'})],
    'OVERRIDE': [('skill_memory_add', {'skill': 'explicit-override', 'note': 'password=fixture123456', 'allowSensitive': True})],
    'PATH': [('skill_memory_read', {'skill': '../escape'})],
    'AUDIT': [('skillbank_audit', {'outputPath': str(reports / 'audit.md'), 'includeProject': False})],
    'OVERLAP': [('skillbank_find_overlap', {'includeProject': False})],
    'PRUNE': [('skillbank_prune_plan', {'includeProject': False})],
    'PLAN': [('skillbank_run_tests', {'includeProject': False, 'skill': 'alpha'})],
    'RUN': [('skillbank_run_tests', {'includeProject': False, 'skill': 'alpha', 'run': True})],
    'FAILURE': [('skillbank_run_tests', {'includeProject': False, 'skill': 'failure', 'run': True})],
    'TIMEOUT': [('skillbank_run_tests', {'includeProject': False, 'skill': 'slow', 'run': True, 'timeoutMs': 1000})],
    'CANCEL': [('skillbank_run_tests', {'includeProject': False, 'skill': 'cancel', 'run': True})],
    'INVALID': [('skillbank_run_tests', {'run': True, 'timeoutMs': 1})],
    'EVAL': [('skill_eval_run', {'skillPath': str(good), 'skipTests': True, 'format': 'json', 'jsonOutput': str(reports / 'evaluation.json')})],
    'EVAL_BAD': [('skill_eval_run', {'skillPath': str(bad), 'skipTests': True, 'format': 'json'})],
    'EVAL_TEST': [('skill_eval_run', {'skillPath': str(good), 'skipTests': False, 'format': 'json'})],
    'EVAL_ALL': [('skill_eval_all', {'noSettings': True, 'agentDir': str(home / 'empty-agent'), 'skillRoot': [str(eval_root)], 'skipTests': True, 'format': 'json'})],
    'DRAFT': [('skill_create_draft', {**reuse, **routing, 'name': 'fixture-amber', 'sourceNotes': notes, 'withTests': True, 'discloseReference': True})],
    'NOTES': [('skill_create_from_notes', {**reuse, **routing, 'name': 'fixture-notes', 'sourceNotesPath': '@notes.md', 'invocation': 'user', 'withTests': True, 'discloseReference': True})],
    'PATCH': [('skill_create_from_patch', {**reuse, 'name': 'fixture-patch', 'sourcePatchPath': '@PATCH.md', 'withTests': True, 'discloseReference': True, 'packageSkeleton': True, 'outputDir': 'draft-package'})],
    'DRAFT_REJECT': [('skill_create_draft', {**reuse, 'name': 'one-off', 'reusability': 'unknown', 'sourceNotes': notes})],
    'DRAFT_OVERWRITE': [('skill_create_draft', {**reuse, 'name': 'fixture-amber', 'sourceNotes': 'Must not overwrite'})],
    'NATIVE': [('skill_create_draft', {**reuse, 'name': 'unsafe-native', 'outputDir': str(work / ('.omp' if args.host == 'omp' else '.pi') / 'skills/unsafe-native'), 'sourceNotes': notes})],
    'REFINE': [('skill_refinement_plan', {**evidence, 'outputPath': str(reports / 'proposal.md')})],
    'REFINE_DRY': [('skill_refinement_plan', {**evidence, 'outputPath': str(reports / 'dry.md'), 'dryRun': True})],
    'REFINE_SKIP': [('skill_refinement_plan', {**evidence, 'outputPath': str(reports / 'skip.md'), 'writeMemory': False})],
    'REFINE_REFUSE': [('skill_refinement_plan', {**evidence, 'failure': 'REFUSED_FAILURE_MUST_NOT_BE_RECORDED', 'outputPath': str(reports / 'proposal.md')})],
    'ABSENT': [('read', {'path': 'skill://fixture-amber'})],
}
cases['MEMORY_PAIR'] = cases['MEMORY_ADD'] + cases['MEMORY_SECOND']
cases['BANK_BATCH'] = [('skillbank_run_tests', {'includeProject': False, 'skill': name, 'run': True}) for name in ['alpha', 'beta']]
requests = []
errors = []
actions = []
frames = []
records = []
assertions = []
raw = bytearray()
proc = None
master = None
failure = None
phase = 'initial'
start = time.monotonic()
# 32 fixed tool cases, four body reads, representative policy and install checks,
# plus up to 24 cold-description requests across three session launches.
request_budget = 128
routing_budget = 24
output_budget = 16_000_000
attempts = 0
routing_requests = 0
active_case = None


def text_of(value):
    return value if isinstance(value, str) else ''.join(p.get('text', '') for p in value if p.get('type') == 'text')


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        global attempts, routing_requests
        attempts += 1
        if attempts > request_budget:
            self.send_error(429, 'Fixed fixture request budget exceeded')
            return
        try:
            size = int(self.headers['Content-Length'])
            assert 0 < size < 4_000_000
            body = json.loads(self.rfile.read(size))
            user = text_of([m['content'] for m in body['messages'] if m['role'] == 'user'][-1])
            hint = user.startswith('Compress into one routing hint')
            done = body['messages'][-1]['role'] == 'tool'
            record = {'body': body, 'phase': phase, 'case': 'HINT' if hint else active_case, 'done': done, 'at': time.time()}
            requests.append(record)
            (out / 'requests.json').write_text(json.dumps(requests, indent=2) + '\n')
            if hint:
                routing_requests += 1
                assert routing_requests <= routing_budget
                delta = {'role': 'assistant', 'content': 'Inspect skill lifecycle evidence, preserve user approval and disabled drafts.'}
                done = True
            elif done:
                delta = {'role': 'assistant', 'content': 'LIFECYCLE_DONE ' + active_case}
            else:
                assert active_case in cases, user
                declarations = [t['function']['name'] for t in body.get('tools', [])]
                assert all(declarations.count(name) == 1 for name in tools), declarations
                delta = {'role': 'assistant', 'tool_calls': [{'index': i, 'id': f'call-{attempts}-{i}', 'type': 'function',
                    'function': {'name': name, 'arguments': json.dumps({**params, **({'i': 'Verify selected private lifecycle fixture'} if args.host == 'omp' else {})})}}
                    for i, (name, params) in enumerate(cases[active_case])]}
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            for delta, finish in [(delta, None), ({}, 'stop' if done else 'tool_calls')]:
                chunk = {'id': 'fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'fixture',
                         'choices': [{'index': 0, 'delta': delta, 'finish_reason': finish}]}
                self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()
        except Exception as error:
            errors.append(repr(error))
            self.send_error(500)


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
models = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'synthetic', 'api': 'openai-completions',
          'models': [{'id': 'fixture', 'name': 'Private parent lifecycle fixture', 'reasoning': False, 'input': ['text'],
                      'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 4096}]}}}
settings = {'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple'], 'enabledProviders': ['fixture'],
            'composer': {'predictions': False}, 'compaction': {'enabled': False}, 'retry': {'enabled': False, 'maxRetries': 0},
            'startup': {'checkUpdate': False}, 'update': {'auto': False}, 'marketplace': {'autoUpdate': 'off'},
            'enableInstallTelemetry': False, 'telemetry': {'otlpExportEnabled': False}}
if args.host == 'pi':
    settings['packages'] = [str(package)]
    settings['lastChangelogVersion'] = '1.6.0'
(agent / ('models.yml' if args.host == 'omp' else 'models.json')).write_text(json.dumps(models))
(agent / ('config.yml' if args.host == 'omp' else 'settings.json')).write_text(json.dumps(settings))
# The configured audit bank stays independent from Pi's parent-only host package list.
bank = home / 'bank'
bank.mkdir()
(bank / 'settings.json').write_text(json.dumps(settings_bank))
observer = work / 'observer.ts'
observer.write_text(('import {getActiveSkills} from "@oh-my-pi/pi-coding-agent/extensibility/skills";\n' if args.host == 'omp' else '') + '''import {appendFileSync} from "node:fs";
import fs from "node:fs/promises";
const log=(event,data)=>appendFileSync(process.env.EVENTS,JSON.stringify({event,data,at:Date.now()})+"\\n");
const original=fs.appendFile.bind(fs);
fs.appendFile=async(file,data,...rest)=>{
 if(String(file).startsWith(process.env.PI_CODING_AGENT_DIR+"/memory/")){
  log("write_start",{file:String(file)});await new Promise(r=>setTimeout(r,100));
  await original(file,data,...rest);log("write_end",{file:String(file)});return;
 }
 return original(file,data,...rest);
};
export default function(api){
 api.on("session_start",(_e,ctx)=>{
  log("start",{tools:api.getAllTools(),commands:api.getCommands(),''' + ('skills:getActiveSkills(),' if args.host == 'omp' else '') + '''});
  const notify=ctx.ui.notify.bind(ctx.ui);ctx.ui.notify=(text,level)=>{log("notice",{text,level});notify(text,level)};
  ctx.ui.notify("PARENT_LIFECYCLE_READY","info");
 });
 api.registerCommand("fixture-ready",{description:"Bind the private tool fixture",handler:async(_a,ctx)=>{
  await api.setActiveTools(JSON.parse(process.env.FIXTURE_TOOLS));
  log("ready",api.getActiveTools());ctx.ui.notify("ALL_PARENT_TOOLS_READY","info");
 }});
 api.registerCommand("fixture-bank",{description:"Select private test storage",handler:(a,ctx)=>{
  process.env.PI_CODING_AGENT_DIR=a.trim()==="bank"?process.env.BANK_AGENT:process.env.HOST_AGENT;
  log("bank",a.trim());ctx.ui.notify("PRIVATE_BANK_"+a.trim(),"info");
 }});
 api.registerCommand("fixture-state",{description:"Inspect private branch",handler:(_a,ctx)=>{
  log("state",ctx.sessionManager.getBranch());ctx.ui.notify("STATE_READY","info");
 }});
 api.on("tool_result",e=>log("tool_result",e));api.on("agent_end",e=>log("agent_end",e));
 api.registerCommand("fixture-exit",{description:"Exit private fixture",handler:(_a,ctx)=>ctx.shutdown()});
}
''')
env = {k: v for k, v in os.environ.items() if k in ['PATH', 'TMPDIR', 'PYTHONDONTWRITEBYTECODE', 'LANG', 'TZ', 'DO_NOT_TRACK']}
env.update(HOME=str(home), XDG_CONFIG_HOME=str(home / 'config'), XDG_DATA_HOME=str(home / 'data'), XDG_CACHE_HOME=str(home / 'cache'),
           XDG_STATE_HOME=str(home / 'state'), PI_CODING_AGENT_DIR=str(agent), OMP_CODING_AGENT_DIR=str(agent),
           PI_MEMORY_HELPER_TIMEZONE='UTC', TERM='xterm-256color', COLORTERM='truecolor', OMP_SKIP_SETUP='1',
           PI_SKIP_VERSION_CHECK='1', PI_AI_CODEX_CLIENT_VERSION='0.169.0', EVENTS=str(out / 'events.jsonl'),
           BANK_AGENT=str(bank), HOST_AGENT=str(agent), FIXTURE_TOOLS=json.dumps(tools + ['read']),
           npm_config_cache=str(home / 'npm-cache'), npm_config_update_notifier='false', npm_config_audit='false', npm_config_fund='false')
protected = [*work.glob('banks/**/SKILL.md'), *work.glob('banks/**/package.json'), *work.glob('banks/**/fixture.mjs'),
             good / 'SKILL.md', bad / 'SKILL.md', bank / 'settings.json', agent / ('config.yml' if args.host == 'omp' else 'settings.json')]
hashes = lambda: {str(p): hashlib.sha256(p.read_bytes()).hexdigest() for p in protected}
before_hash = hashes()


def run(command, cwd=work, expected=0):
    remaining = 210 - (time.monotonic() - start)
    assert remaining > 0, '210s overall fixture deadline'
    result = subprocess.run(list(map(str, command)), cwd=cwd, env=env, capture_output=True, text=True, timeout=min(30, remaining))
    records.append({'command': list(map(str, command)), 'cwd': str(cwd), 'env': env.copy(), 'status': result.returncode,
                    'stdout': result.stdout, 'stderr': result.stderr})
    (out / 'commands.json').write_text(json.dumps(records, indent=2) + '\n')
    assert result.returncode == expected, records[-1]
    return result


def events():
    return [json.loads(line) for line in (out / 'events.jsonl').read_text().splitlines()] if (out / 'events.jsonl').exists() else []


def drain(seconds=.12):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        assert time.monotonic() - start < 210, '210s overall fixture deadline'
        assert len(raw) < output_budget, 'PTY output ceiling'
        ready, _, _ = select.select([master], [], [], min(.08, max(0, deadline - time.monotonic())))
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


def wait(predicate, label, seconds=20):
    deadline = time.monotonic() + seconds
    while not predicate():
        if proc.poll() is not None or time.monotonic() > deadline:
            raise TimeoutError(label)
        drain()
    drain(.2)


def send(text):
    actions.append({'phase': phase, 'seconds': time.monotonic() - start, 'send': text})
    os.write(master, text.encode())
    drain(.12)


def frame(name):
    (out / (name + '.ansi')).write_bytes(raw)
    frames.append({'raw': name + '.ansi', 'png': name + '.png'})


def launch():
    global proc, master
    before = len(events())
    raw_start = len(raw)
    command = [shutil.which(args.host), '--no-context-files', '--model', 'fixture/fixture', '--thinking', 'off', '-e', str(observer)]
    if args.host == 'omp':
        command += ['--offline', '--no-lsp', '--no-title', '--no-rules', '--motion', 'none']
    records.append({'command': command, 'cwd': str(work), 'env': env.copy(), 'phase': phase})
    (out / 'commands.json').write_text(json.dumps(records, indent=2) + '\n')
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 140, 0, 0))
    proc = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
    records[-1]['ownedPid'] = proc.pid
    os.close(slave)
    if args.host == 'pi':
        wait(lambda: b'Trust project folder?' in raw[raw_start:] or any(e['event'] == 'start' for e in events()[before:]), 'private trust prompt')
        if not any(e['event'] == 'start' for e in events()[before:]): send('\r')
    wait(lambda: any(e['event'] == 'start' for e in events()[before:]), 'parent startup')
    registration = [e['data'] for e in events()[before:] if e['event'] == 'start'][-1]
    for name in tools:
        assert [t['name'] for t in registration['tools']].count(name) == 1, name
    for name in commands:
        assert [c['name'] for c in registration['commands']].count(name) == 1, name
    if args.host == 'omp':
        for name in skills:
            assert [s['name'] for s in registration['skills']].count(name) == 1, registration['skills']
    send('/fixture-ready\r')
    wait(lambda: any(e['event'] == 'ready' for e in events()[before:]), 'native tool binding')
    return registration


def stop():
    global master
    send('/fixture-exit\r')
    proc.wait(timeout=12)
    drain()
    assert proc.returncode == 0, proc.returncode
    for record in records:
        if record.get('ownedPid') == proc.pid: record['status'] = proc.returncode
    os.close(master)
    master = None


def turn(case):
    global active_case
    active_case = case
    before = len([e for e in events() if e['event'] == 'agent_end'])
    request_start = len(requests)
    send('CASE_' + case + '\r')
    wait(lambda: len([e for e in events() if e['event'] == 'agent_end']) > before, case)
    batch = [r for r in requests[request_start:] if r['case'] == case]
    assert len(batch) == 2, (case, len(batch))
    return [m for m in batch[-1]['body']['messages'] if m['role'] == 'tool'][-len(cases[case]):]


def result(name):
    return [e['data'] for e in events() if e['event'] == 'tool_result' and e['data']['toolName'] == name][-1]



def pi_skill_catalog(expected_names):
    system = requests[-1]['body']['messages'][0]['content']
    assert isinstance(system, str), 'Pi system prompt must contain the native skill catalog'
    match = re.search(r'<available_skills>.*?</available_skills>', system, re.S)
    assert match, 'Pi did not advertise an available_skills catalog'
    entries = ET.fromstring(match.group(0)).findall('skill')
    names = [entry.findtext('name') for entry in entries]
    assert sorted(names) == sorted(expected_names), {'expected': expected_names, 'actual': names}
    catalog = {entry.findtext('name'): entry.findtext('location') for entry in entries}
    (out / ('pi-catalog-' + phase + '.json')).write_text(json.dumps(catalog, indent=2) + '\n')
    return catalog


def command(text, notice=None, custom=None):
    before = len(events())
    send(text + '\r')
    if notice:
        wait(lambda: any(e['event'] == 'notice' and notice in e['data']['text'] for e in events()[before:]), text)
    else:
        send('/fixture-state\r')
        wait(lambda: any(e['event'] == 'state' for e in events()[before:]), text)
        state = [e['data'] for e in events()[before:] if e['event'] == 'state'][-1]
        messages = [e for e in state if e.get('type') == 'custom_message']
        assert messages[-1]['customType'] == custom, (text, messages[-1])
        return messages[-1]


def check_cli(name, target, expected):
    command = [args.bin_dir / name, *target, '--skip-tests', '--format', 'json']
    report = json.loads(run(command, expected=expected).stdout)
    assert report['summary']['failed'] == expected
    return report


try:
    run([shutil.which(args.host), '--version'])
    if args.host == 'omp':
        run(['omp', 'plugin', 'link', package])
        run(['omp', 'plugin', 'list'])
    registration = launch()
    assertions.append('Parent-only package registers all sixteen tools and ten commands exactly once')
    for name in skills:
        file = (package / 'skills' / name / 'SKILL.md') if args.host == 'omp' else next((package / 'vendor').glob('*/skills/' + name + '/SKILL.md'))
        if args.host == 'omp':
            reported = Path(next(s['filePath'] for s in registration['skills'] if s['name'] == name))
            assert reported.read_bytes() == file.read_bytes()
            for resource in sorted(file.parent.rglob('*')):
                if not resource.is_file() or resource.name == '.npmignore' or 'tests' in resource.relative_to(file.parent).parts: continue
                rel = resource.relative_to(file.parent).as_posix()
                cli = run(['omp', 'read', 'skill://' + name + ('/' + rel if rel != 'SKILL.md' else '')])
                body = cli.stdout.splitlines()[1:]
                if rel != 'SKILL.md': body = [re.sub(r'^\d+:', '', line) for line in body]
                assert '\n'.join(body).rstrip('\n') == resource.read_text().rstrip('\n'), (name, rel)
            if name == 'skill-bank-manager':
                dev = reported.parent / '../../vendor/pi-skill-skill-bank-manager'
                assert dev.resolve() == (package / 'vendor/pi-skill-skill-bank-manager').resolve()
                assert (dev / 'scripts/skillbank-audit.ts').read_bytes() == (package / 'vendor/pi-skill-skill-bank-manager/scripts/skillbank-audit.ts').read_bytes()
                env['PI_CODING_AGENT_DIR'] = str(bank)
                run(['bun', dev / 'scripts/skillbank-audit.ts', reports / 'helper-audit.md'], cwd=reported.parent)
                env['PI_CODING_AGENT_DIR'] = str(agent)
                assert all(name in (reports / 'helper-audit.md').read_text() for name in ['alpha', 'beta', 'failure', 'slow', 'cancel'])
        cases['BODY_' + name] = [('read', {'path': 'skill://' + name if args.host == 'omp' else str(file)})]
        delivered = text_of(turn('BODY_' + name)[0]['content'])
        assert all(line in delivered for line in file.read_text().splitlines() if line.strip()), name
        if name == 'skill-refinement-loop': frame('00-parent-skill-body')
        policy = file.parent / ('references/SKILL-LIFECYCLE-POLICY.md' if args.host == 'omp' else '../../../../references/SKILL-LIFECYCLE-POLICY.md')
        assert policy.read_bytes() == (package / 'references/SKILL-LIFECYCLE-POLICY.md').read_bytes()
        cases['POLICY_' + name] = [('read', {'path': str(policy)})]
        policy_result = text_of(turn('POLICY_' + name)[0]['content'])
        assert all(line in policy_result for line in policy.read_text().splitlines() if line.strip()), name
    frame('01-parent-discovered-instructions')
    if args.host == 'pi':
        system = requests[-1]['body']['messages'][0]['content']
        for name in skills:
            assert '/vendor/pi-skill-' + name + '/skills/' + name in system, name
            assert str(package / 'skills' / name) not in system, name
    if args.host == 'omp':
        turn('MEMORY_PAIR')
        intervals = [e['event'] for e in events() if e['event'] in ['write_start', 'write_end']]
        assert len(intervals) >= 4 and intervals == ['write_start', 'write_end'] * (len(intervals) // 2), intervals
    else:
        turn('MEMORY_ADD')
        turn('MEMORY_SECOND')
    memory = agent / 'memory/skills/repo-explorer.md'
    stamps = re.findall(r'^## (.+)$', memory.read_text(), re.M)
    assert len(stamps) == 2
    header = '# Skill Memory: repo-explorer\n\nPersonal, local-only memory for this Pi skill.\nDo not store secrets, credentials, API keys, or portable package instructions here.\n'
    expected_memory = header + f'\n## {stamps[0]}\n- Observation: first amber\n\n## {stamps[1]}\n- Note: second amber\n'
    assert memory.read_text() == expected_memory
    (out / 'expected-memory.md').write_text(expected_memory)
    assert expected_memory in text_of(turn('MEMORY_READ')[0]['content'])
    assert result('skill_memory_read')['details']['content'] == expected_memory
    turn('MEMORY_SEARCH')
    assert result('skill_memory_search')['details']['count'] == 1
    turn('MEMORY_LIST')
    assert result('skill_memory_list')['details']['entries'][0]['entries'] == 2
    assert 'Refusing to store likely sensitive content' in text_of(turn('SENSITIVE')[0]['content'])
    assert memory.read_text() == expected_memory
    frame('02-sensitive-refusal')
    turn('OVERRIDE')
    assert 'password=fixture123456' in (agent / 'memory/skills/explicit-override.md').read_text()
    assert 'not a path' in text_of(turn('PATH')[0]['content'])
    turn('DAILY')
    turn('DAILY_SEARCH')
    daily = list((agent / 'memory').glob('*.md'))
    assert len(daily) == 1 and re.fullmatch(r'\n## \d\d:\d\d — Note\n- daily amber fixture\n', daily[0].read_text())
    command('/memory-helper-status', notice='timezone=UTC')
    command('/remember command amber', notice='Saved note')
    command('/skill-memory-add command-skill :: command amber', notice='Saved skill memory')
    for text, kind in [('/memory-search amber', 'memory-search-result'), ('/skill-memory-read repo-explorer', 'skill-memory-read-result'),
                       ('/skill-memory-search amber', 'skill-memory-search-result'), ('/skill-memory-list', 'skill-memory-list-result')]:
        command(text, custom=kind)
    assert memory.read_text() == expected_memory
    assertions.append('Six memory tools/seven commands; exact appended bytes, shared private store, sensitive refusal and explicit override')
    command('/fixture-bank bank', notice='PRIVATE_BANK_bank')
    turn('AUDIT')
    audit = result('skillbank_audit')['details']
    assert {r['name']: r['enabled'] for r in audit['records']} == {name: True for name in ['alpha', 'beta', 'failure', 'slow', 'cancel']}
    assert audit['summary']['total'] == 5 and audit['summary']['enabled'] == 5
    assert (reports / 'audit.md').read_text().startswith('# Pi Skill Bank Audit\n')
    turn('OVERLAP')
    assert any({'alpha', 'beta'} <= set(g['skills']) for g in result('skillbank_find_overlap')['details']['overlapGroups'])
    turn('PRUNE')
    turn('PLAN')
    plan = result('skillbank_run_tests')['details']
    assert plan['run'] is False and len(plan['plan']) == 1
    assert plan['plan'][0]['cwd'] == str(shared) and plan['plan'][0]['command'] == 'npm' and plan['plan'][0]['args'] == ['test']
    assert not (shared / 'ran.txt').exists()
    frame('03-audit-and-plan-no-execution')
    assert 'HARMLESS_SHARED_OK' in text_of(turn('RUN')[0]['content'])
    assert (shared / 'ran.txt').read_text() == 'ran\n'
    if args.host == 'omp':
        turn('BANK_BATCH')
        intervals = [json.loads(line)['event'] for line in (shared / 'intervals.jsonl').read_text().splitlines()]
        assert intervals == ['start', 'end'] * 3, intervals
        assert (shared / 'ran.txt').read_text() == 'ran\n' * 3
    turn('FAILURE')
    failure_result = result('skillbank_run_tests')['details']['results'][0]['result']
    assert failure_result['code'] == 7 and not failure_result['killed'] and 'HARMLESS_EXIT_SEVEN' in failure_result['stderr']
    turn('TIMEOUT')
    timeout_result = result('skillbank_run_tests')['details']['results'][0]['result']
    assert timeout_result['code'] != 0 and timeout_result['killed'] and not (slow / 'late.txt').exists()
    assert 'Validation failed' in text_of(turn('INVALID')[0]['content'])
    active_case = 'CANCEL'
    before = len([e for e in events() if e['event'] == 'agent_end'])
    send('CASE_CANCEL\r')
    wait(lambda: (cancel / 'started.txt').exists(), 'selected harmless test start')
    send('\x1b')
    wait(lambda: len([e for e in events() if e['event'] == 'agent_end']) > before, 'cancel settlement')
    cancelled = result('skillbank_run_tests')['details']['results'][0]['result']
    assert cancelled['code'] != 0 and cancelled['killed'] and not (cancel / 'late.txt').exists()
    frame('04-selected-test-cancellation')
    command('/skillbank-audit ' + str(reports / 'command-audit.md'), custom='skillbank-audit')
    command('/skillbank-overlap', custom='skillbank-overlap')
    command('/skillbank-prune-plan', custom='skillbank-prune-plan')
    command('/fixture-bank host', notice='PRIVATE_BANK_host')
    assertions.append('Four bank tools/three commands; independent five-name oracle, read-only plan, explicit harmless execution, nonzero/timeout/cancellation')
    turn('EVAL')
    evaluation = result('skill_eval_run')['details']
    assert evaluation['exitCode'] == 0
    report = json.loads(evaluation['stdout'])
    assert [s['name'] for s in report['skills']] == ['fixture-good'] and report['summary']['failed'] == 0
    turn('EVAL_BAD')
    assert result('skill_eval_run')['details']['exitCode'] == 1
    turn('EVAL_ALL')
    all_report = json.loads(result('skill_eval_all')['details']['stdout'])
    assert result('skill_eval_all')['details']['exitCode'] == 0 and [s['name'] for s in all_report['skills']] == ['fixture-good']
    assert all_report['scope']['cwd'] == str(work)
    cli_report = check_cli('skill_eval_run', [str(good)], 0)
    check_cli('skill_eval_run', [str(bad)], 1)
    check_cli('skill_eval_all', ['--no-settings', '--agent-dir', str(home / 'empty-agent'), '--skill-root', str(eval_root), '--cwd', str(work)], 0)
    assert cli_report['skills'] == report['skills'] and cli_report['summary'] == report['summary']
    assert not (good / 'tests/ran.txt').exists(), 'skip-tests must execute nothing'
    turn('EVAL_TEST')
    assert result('skill_eval_run')['details']['exitCode'] == 0
    assert (good / 'tests/ran.txt').read_text() == 'selected harmless test\n'
    frame('05-evaluation-and-installed-clis')
    assertions.append('Both evaluator tools and parent-installed executable links; exact report findings match CLI baseline, independent pass/fail and caller scope')
    for case in ['DRAFT', 'NOTES', 'PATCH']:
        assert 'Draft skill:' in text_of(turn(case)[0]['content'])
        assert result({'DRAFT': 'skill_create_draft', 'NOTES': 'skill_create_from_notes', 'PATCH': 'skill_create_from_patch'}[case])['details']['ok']
    drafts = agent / 'drafts/skills'
    for name, directory, source in [('fixture-amber', drafts / 'fixture-amber', notes), ('fixture-notes', drafts / 'fixture-notes', notes),
                                    ('fixture-patch', work / 'draft-package/skills/fixture-patch', patch)]:
        sanitized = source.replace('/home/synthetic-fixture', '~')
        expected_reference = '# Source Reference for ' + name.replace('-', ' ').title() + '\n\nSanitized source artifact used to draft this skill. Load this reference only when branch details, exact prior commands, or source-specific context are needed.\n\n```md\n' + sanitized.strip() + '\n```\n'
        assert (directory / 'references/source-reference.md').read_text() == expected_reference
        assert (directory / 'tests/fixtures/source-notes.md').read_text() == sanitized
        (out / (name + '-expected-reference.md')).write_text(expected_reference)
        assert ('disable-model-invocation: true' in (directory / 'SKILL.md').read_text()) == (name == 'fixture-notes')
        run(['python3', '-B', '-m', 'unittest', 'discover', '-s', directory / 'tests', '-p', 'test_*.py'])
    draft_before = {str(p): p.read_bytes() for p in drafts.rglob('*') if p.is_file()}
    assert 'Draft creation blocked' in text_of(turn('DRAFT_REJECT')[0]['content'])
    assert 'Refusing to overwrite' in text_of(turn('DRAFT_OVERWRITE')[0]['content'])
    assert 'Refusing to write' in text_of(turn('NATIVE')[0]['content'])
    assert draft_before == {str(p): p.read_bytes() for p in drafts.rglob('*') if p.is_file()}
    assert not (work / ('.omp' if args.host == 'omp' else '.pi') / 'skills/unsafe-native/SKILL.md').exists()
    creator = Path(next(s['filePath'] for s in registration['skills'] if s['name'] == 'skill-creator')).parent if args.host == 'omp' else package / 'vendor/pi-skill-skill-creator/skills/skill-creator'
    for script, name, flag, source_file, content in [('skill_create_draft.mjs', 'fixture-cli', '--source-notes', 'notes.md', notes),
        ('skill_create_from_notes.mjs', 'fixture-cli-notes', '--source-notes', 'notes.md', notes),
        ('skill_create_from_patch.mjs', 'fixture-cli-patch', '--source-patch', 'PATCH.md', patch)]:
        destination = work / name
        run(['node', creator / 'scripts' / script, '--name', name, flag, work / source_file, '--reusability', 'confirmed',
            '--reusability-evidence', 'Explicit private fixture confirmation.', '--output', destination, '--with-tests', '--disclose-reference', '--json'])
        assert (destination / 'tests/fixtures/source-notes.md').read_text() == content.replace('/home/synthetic-fixture', '~')
    frame('06-disabled-drafts-and-native-root-refusal')
    turn('REFINE')
    proposal = (reports / 'proposal.md').read_text()
    refinement_memory = agent / 'memory/skills/fixture-good.md'
    memory_before = refinement_memory.read_bytes()
    for value in [evidence['failure'], evidence['rootCauseHypothesis'], evidence['patchSummary'], evidence['regressionTest'], *evidence['evidence']]:
        assert value in proposal and value.encode() in memory_before
    assert 'Do not apply source changes automatically.' in proposal and 'user approval' in proposal
    oracle_agent = home / 'oracle-agent'
    oracle_proposal = reports / 'oracle-proposal.md'
    oracle_params = out / 'oracle-params.json'
    oracle_params.write_text(json.dumps({**evidence, 'outputPath': str(oracle_proposal)}))
    env['PI_CODING_AGENT_DIR'] = str(oracle_agent)
    run(['bun', Path(__file__).resolve().with_name('refinement-oracle.ts'),
         package / 'vendor/pi-skill-skill-refinement-loop/extensions/skill-refinement.ts', work, oracle_params, out / 'oracle-result.json'])
    env['PI_CODING_AGENT_DIR'] = str(agent)
    expected_proposal = oracle_proposal.read_text().replace(str(oracle_agent), str(agent)).replace(str(oracle_proposal), str(reports / 'proposal.md'))
    assert proposal == expected_proposal
    expected_refinement = (oracle_agent / 'memory/skills/fixture-good.md').read_text().replace(str(oracle_proposal), str(reports / 'proposal.md'))
    actual_heading = re.findall(r'^## (.+)$', memory_before.decode(), re.M)
    assert len(actual_heading) == 1 and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ', actual_heading[0])
    expected_refinement = re.sub(r'(?m)^## .+$', '## ' + actual_heading[0], expected_refinement)
    assert memory_before.decode() == expected_refinement
    (out / 'expected-proposal.md').write_text(expected_proposal)
    (out / 'expected-refinement-memory.md').write_text(expected_refinement)
    turn('REFINE_DRY')
    assert not (reports / 'dry.md').exists() and refinement_memory.read_bytes() == memory_before
    turn('REFINE_SKIP')
    assert (reports / 'skip.md').is_file() and refinement_memory.read_bytes() == memory_before
    assert 'Refusing to overwrite' in text_of(turn('REFINE_REFUSE')[0]['content'])
    assert (reports / 'proposal.md').read_text() == proposal and refinement_memory.read_bytes() == memory_before
    assert hashes() == before_hash
    assertions.append('Three draft tools with independent complete source-reference/fixture bytes and selected tests; reuse/overwrite/native-root refusal; refinement evidence/dry-run/optional-memory/refusal leaves production bytes unchanged')
    frame('07-refinement-proposal-no-production-edit')
    stop()
    phase = 'uninstalled'
    registration = launch()
    if args.host == 'omp':
        assert not any(s['name'] in ['fixture-amber', 'fixture-notes', 'fixture-patch'] for s in registration['skills'])
        assert 'Unknown skill: fixture-amber' in text_of(turn('ABSENT')[0]['content'])
        assert result('read')['isError'] is True
    else:
        turn('MEMORY_READ')
        pi_skill_catalog(skills)
    frame('08-draft-absent-after-restart')
    stop()
    install = agent / 'skills/fixture-amber'
    install.parent.mkdir(exist_ok=True)
    shutil.copytree(drafts / 'fixture-amber', install)
    (out / 'explicit-fixture-install.json').write_text(json.dumps({'explicitFixtureAction': 'Install only the inspected synthetic draft in the private bank',
        'source': str(drafts / 'fixture-amber'), 'destination': str(install)}, indent=2) + '\n')
    phase = 'explicit-install'
    registration = launch()
    if args.host == 'omp': assert any(s['name'] == 'fixture-amber' for s in registration['skills'])
    cases['INSTALLED'] = [('read', {'path': 'skill://fixture-amber' if args.host == 'omp' else str(install / 'SKILL.md')})]
    delivered = text_of(turn('INSTALLED')[0]['content'])
    assert all(line in delivered for line in (install / 'SKILL.md').read_text().splitlines() if line.strip())
    if args.host == 'pi':
        catalog = pi_skill_catalog([*skills, 'fixture-amber'])
        assert Path(catalog['fixture-amber']).resolve() == (install / 'SKILL.md').resolve(), catalog
    frame('09-separate-explicit-fixture-install')
    assertions.append('Fresh session keeps drafts absent; only separate explicit synthetic installation enables fixture-amber')
    stop()
    assert not errors, errors
except Exception as error:
    failure = repr(error)
    if master is not None: frame('failed-state')
    raise
finally:
    if proc and proc.poll() is None:
        os.killpg(proc.pid, signal.SIGTERM)
        try: proc.wait(timeout=4)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
            proc.wait(timeout=4)
    if master is not None: os.close(master)
    server.shutdown()
    server.server_close()
    owned = []
    for path in Path('/proc').iterdir():
        if not path.name.isdigit() or int(path.name) == os.getpid(): continue
        try:
            if ('HOME=' + str(home)).encode() in (path / 'environ').read_bytes().split(b'\0'):
                os.kill(int(path.name), signal.SIGTERM)
                owned.append(int(path.name))
        except (PermissionError, ProcessLookupError, FileNotFoundError): pass
    time.sleep(.15)
    survivors = []
    for path in Path('/proc').iterdir():
        if not path.name.isdigit() or int(path.name) == os.getpid(): continue
        try:
            if ('HOME=' + str(home)).encode() in (path / 'environ').read_bytes().split(b'\0'): survivors.append(int(path.name))
        except (PermissionError, ProcessLookupError, FileNotFoundError): pass
    for folder, name in [(agent / 'memory', 'persisted-memory'), (agent / 'drafts', 'persisted-drafts'), (reports, 'persisted-reports')]:
        if folder.exists(): shutil.copytree(folder, out / name, ignore=shutil.ignore_patterns('__pycache__', '*.pyc'))
    (out / 'terminal.ansi').write_bytes(raw)
    (out / 'requests.json').write_text(json.dumps(requests, indent=2) + '\n')
    (out / 'commands.json').write_text(json.dumps(records, indent=2) + '\n')
    (out / 'provenance.json').write_text(json.dumps({'host': args.host, 'package': str(package), 'scratch': str(scratch),
        'status': proc.returncode if proc else None, 'error': failure, 'assertions': assertions, 'actions': actions,
        'providerAttempts': attempts, 'routingRequests': routing_requests, 'requestBudget': request_budget, 'routingBudget': routing_budget,
        'timeBudgetSeconds': 210, 'outputBudgetBytes': output_budget, 'elapsedSeconds': time.monotonic() - start, 'providerErrors': errors,
        'protectedBefore': before_hash, 'protectedAfter': hashes(), 'columns': 140, 'rows': 48, 'frames': frames,
        'ownedProcessesTerminated': owned, 'ownedProcessSurvivors': survivors}, indent=2) + '\n')
print(json.dumps({'ok': True, 'out': str(out), 'requests': attempts, 'assertions': assertions}))
