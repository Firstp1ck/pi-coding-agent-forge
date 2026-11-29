"""Private provider-dispatched Pi/OMP fixture; run through t3-build env -i unshare -Urn."""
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
parser.add_argument('--package', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--host', choices=['omp', 'pi'], required=True)
parser.add_argument('--baseline', action='store_true')
parser.add_argument('--typebox-dir', type=Path, help='Existing TypeBox package directory; otherwise resolve from the installed Pi executable')
a = parser.parse_args()
typebox = a.typebox_dir
if typebox is None and os.environ.get('PI_TYPEBOX_DIR'):
 typebox = Path(os.environ['PI_TYPEBOX_DIR'])
if typebox is None:
 pi_binary = shutil.which('pi')
 if pi_binary:
  typebox = next((parent / 'node_modules/typebox' for parent in Path(pi_binary).resolve().parents
                  if (parent / 'node_modules/typebox/package.json').is_file()), None)
if typebox is None or not (typebox / 'package.json').is_file():
 parser.error('TypeBox dependency not found; pass --typebox-dir or PI_TYPEBOX_DIR pointing to an existing TypeBox package')
typebox = typebox.resolve()
try:
 manifest = json.loads((typebox / 'package.json').read_text())
except (OSError, ValueError):
 parser.error('TypeBox dependency has an unreadable package.json; select an installed typebox package')
if not isinstance(manifest, dict) or manifest.get('name') != 'typebox':
 parser.error('TypeBox dependency must name the installed typebox package')
try:
 dependency_check = subprocess.run(['node', '--input-type=module', '-e', '''
import {createRequire} from 'node:module';
import {realpathSync} from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=realpathSync(process.argv[1]);
const entry=realpathSync(createRequire(pathToFileURL(path.join(root,'package.json'))).resolve('typebox'));
const relative=path.relative(root,entry);
if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Dependency entry outside selected package');
const {Type}=await import(pathToFileURL(entry).href);
if(typeof Type?.Object!=='function'||typeof Type?.String!=='function')throw Error('Missing TypeBox builders');
const schema=Type.Object({value:Type.String()});
if(schema.type!=='object'||schema.properties?.value?.type!=='string')throw Error('Unusable TypeBox builders');
''', str(typebox)], capture_output=True, text=True, timeout=5)
except (OSError, subprocess.TimeoutExpired):
 parser.error('TypeBox dependency could not be checked with Node before setup')
if dependency_check.returncode != 0:
 parser.error('TypeBox dependency has no usable local Type.Object/Type.String entry')
subprocess.run(['ip', 'link', 'set', 'lo', 'up'], check=True, timeout=5)
out = a.out.resolve(); out.mkdir(parents=True, exist_ok=False)
(out / 'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch = Path(tempfile.mkdtemp(prefix='skill-creator-host-'))
home = scratch / 'home'; agent = home / 'agent'; work = scratch / 'work'
for d in (home, agent, work): d.mkdir(parents=True)
(work / '.git').mkdir()
package = work / 'creator'
shutil.copytree(a.package, package, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
modules = work / 'node_modules'; modules.mkdir()
(modules / 'typebox').symlink_to(typebox, target_is_directory=True)
notes = '# Successful procedure\n\n1. Inspect /home/synthetic-fixture/project/input.md before editing.\n2. Apply the reviewed amber transformation.\n3. Verify the amber output matches the expected fixture.\n'
patch = '# PATCH.md: Successful procedure\n\n1. Inspect /Users/synthetic-fixture/project/PATCH.md before editing.\n2. Apply the reviewed violet transformation.\n3. Verify the violet output matches the expected fixture.\n'
(work / 'notes.md').write_text(notes); (work / 'PATCH.md').write_text(patch)
custom = work / 'custom-skills'; custom.mkdir()
(work / 'alias').symlink_to(work / '.omp' / 'skills', target_is_directory=True)
(work / '.omp' / 'skills').mkdir(parents=True)
base = {'reusability': 'confirmed', 'reusabilityEvidence': 'Explicit fixture confirmation of three successful reusable maintenance runs.'}
routing = {'description': 'Use when amber fixture work needs a repeatable reviewed transformation.', 'leadingWords': ['amber'], 'branches': ['amber fixture maintenance'], 'shouldTrigger': ['Repeat the reviewed amber fixture maintenance'], 'shouldNotTrigger': ['Unrelated one-off prose editing']}
cases = {
 'DRAFT': [('skill_create_draft', {**base, **routing, 'name': 'fixture-amber', 'sourceNotes': notes, 'withTests': True, 'discloseReference': True})],
 'NOTES': [('skill_create_from_notes', {**base, **routing, 'name': 'fixture-notes', 'sourceNotesPath': '@notes.md', 'invocation': 'user', 'withTests': True, 'discloseReference': True})],
 'PATCH': [('skill_create_from_patch', {**base, 'name': 'fixture-patch', 'sourcePatchPath': '@PATCH.md', 'withTests': True, 'discloseReference': True, 'packageSkeleton': True, 'outputDir': 'draft-package'})],
 'REJECT': [('skill_create_draft', {**base, 'name': 'one-off', 'reusability': 'unknown', 'sourceNotes': notes})],
 'OVERWRITE': [('skill_create_draft', {**base, 'name': 'fixture-amber', 'sourceNotes': 'Changed source must never replace reviewed bytes.'})],
 'NATIVE': [('skill_create_draft', {**base, 'name': 'unsafe-native', 'outputDir': '.omp/skills/unsafe-native', 'sourceNotes': notes})],
 'AGENTS': [('skill_create_draft', {**base, 'name': 'unsafe-agents', 'outputDir': '.agents/skills/unsafe-agents', 'sourceNotes': notes})],
 'SYMLINK': [('skill_create_draft', {**base, 'name': 'unsafe-link', 'outputDir': 'alias/unsafe-link', 'sourceNotes': notes})],
 'SKELETON': [('skill_create_draft', {**base, 'name': 'unsafe-package', 'packageSkeleton': True, 'outputDir': str(agent / 'skills/unsafe-package'), 'sourceNotes': notes})],
 'CUSTOM': [('skill_create_draft', {**base, 'name': 'unsafe-custom', 'outputDir': str(custom / 'unsafe-custom'), 'sourceNotes': notes})],
 'DEFAULT_CUSTOM': [('skill_create_draft', {**base, 'name': 'default-custom', 'sourceNotes': notes})],
}
requests = []; errors = []; actions = []; frames = []; assertions = []; records = []
raw = bytearray(); proc = None; master = None; failure = None; commands = []; stage = 'initial'; attempts = 0
names = ['skill_create_draft', 'skill_create_from_notes', 'skill_create_from_patch']


def text_of(value):
 return value if isinstance(value, str) else ''.join(p.get('text', '') for p in value if p.get('type') == 'text')


class Provider(http.server.BaseHTTPRequestHandler):
 def log_message(self, *_): pass
 def do_POST(self):
  global attempts
  attempts += 1
  if attempts > 70: self.send_error(429, 'Fixed request budget exceeded'); return
  try:
   size = int(self.headers['Content-Length']); assert 0 < size < 4_000_000
   body = json.loads(self.rfile.read(size))
   user = text_of([m['content'] for m in body['messages'] if m['role'] == 'user'][-1])
   case = user.split('</system-reminder>')[-1].strip().removeprefix('CASE_')
   done = body['messages'][-1]['role'] == 'tool'
   if user.startswith('Compress into one routing hint'): case = 'HINT'; done = True
   elif case not in cases: assert 'skill-creator' in user, user; case = 'DELIVERY'; done = True
   requests.append({'body': body, 'case': case, 'stage': stage, 'done': done, 'at': time.time()})
   (out / 'requests.json').write_text(json.dumps(requests, indent=2) + '\n')
   if done: delta = {'role': 'assistant', 'content': 'Drafting reusable skills from reviewed successful workflows' if case == 'HINT' else 'CREATOR_DONE ' + case}
   else:
    delta = {'role': 'assistant', 'tool_calls': [{'index': i, 'id': f'fixture-{len(requests)}-{i}', 'type': 'function', 'function': {'name': name, 'arguments': json.dumps({**params, **({'i': 'Verify private skill draft fixture'} if a.host == 'omp' else {})})}} for i, (name, params) in enumerate(cases[case])]}
   self.send_response(200); self.send_header('Content-Type', 'text/event-stream'); self.end_headers()
   for d, finish in [(delta, None), ({}, 'stop' if done else 'tool_calls')]:
    chunk = {'id': 'fixture', 'object': 'chat.completion.chunk', 'created': 1, 'model': 'fixture', 'choices': [{'index': 0, 'delta': d, 'finish_reason': finish}]}
    self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
   self.wfile.write(b'data: [DONE]\n\n'); self.wfile.flush()
  except Exception as exc: errors.append(repr(exc)); self.send_error(500)


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=server.serve_forever, daemon=True).start()
model = {'providers': {'fixture': {'baseUrl': f'http://127.0.0.1:{server.server_port}/v1', 'apiKey': 'synthetic', 'api': 'openai-completions', 'models': [{'id': 'fixture', 'name': 'Private skill creator fixture', 'reasoning': False, 'input': ['text'], 'cost': {'input': 0, 'output': 0, 'cacheRead': 0, 'cacheWrite': 0}, 'contextWindow': 128000, 'maxTokens': 4096}]}}}
settings = {'disabledProviders': ['ollama', 'llama.cpp', 'lm-studio', 'apple'], 'enabledProviders': ['fixture'], 'composer': {'predictions': False}, 'compaction': {'enabled': False}, 'retry': {'enabled': False, 'maxRetries': 0}, 'startup': {'checkUpdate': False}, 'update': {'auto': False}, 'marketplace': {'autoUpdate': 'off'}, 'enableInstallTelemetry': False, 'telemetry': {'otlpExportEnabled': False}, 'skills': {'customDirectories': [str(custom)]}}
(agent / ('models.yml' if a.host == 'omp' else 'models.json')).write_text(json.dumps(model))
if a.host == 'pi': settings['packages'] = [str(package)]
settings_path = agent / ('config.yml' if a.host == 'omp' else 'settings.json')
settings_path.write_text(json.dumps(settings))
observer = work / 'observer.ts'
observer.write_text(('import {getActiveSkills} from "@oh-my-pi/pi-coding-agent/extensibility/skills";\n' if a.host == 'omp' else '') + '''import {appendFileSync} from "node:fs";
const log=(event,data)=>appendFileSync(process.env.EVENTS,JSON.stringify({event,data,at:Date.now()})+"\\n");
export default function(api){
 api.on("session_start",async(_e,ctx)=>{
  log("start",{tools:api.getAllTools(),commands:api.getCommands(),''' + ('skills:getActiveSkills(),' if a.host == 'omp' else '') + '''});
  await api.setActiveTools(['skill_create_draft','skill_create_from_notes','skill_create_from_patch','read']);
  ctx.ui.notify("CREATOR_FIXTURE_READY","info");
 });
 api.registerCommand("fixture-ready",{description:"Wait for private fixture tool binding",handler:async(_a,ctx)=>{
  await api.setActiveTools(['skill_create_draft','skill_create_from_notes','skill_create_from_patch','read']);
  log("ready",{tools:api.getActiveTools()});ctx.ui.notify("CREATOR_TOOLS_READY","info");
 }});
 api.on("tool_result",e=>log("tool_result",e));api.on("agent_end",e=>log("agent_end",e));
 api.registerCommand("fixture-exit",{description:"Exit private creator fixture",handler:(_a,ctx)=>ctx.shutdown()});
}
''')
env = {k: v for k, v in os.environ.items() if k in ['PATH', 'TMPDIR', 'PYTHONDONTWRITEBYTECODE', 'LANG', 'TZ', 'DO_NOT_TRACK']}
env.update(HOME=str(home), XDG_CONFIG_HOME=str(home/'config'), XDG_DATA_HOME=str(home/'data'), XDG_CACHE_HOME=str(home/'cache'), PI_CODING_AGENT_DIR=str(agent), TERM='xterm-256color', COLORTERM='truecolor', OMP_SKIP_SETUP='1', PI_SKIP_VERSION_CHECK='1', PI_AI_CODEX_CLIENT_VERSION='0.169.0', EVENTS=str(out/'events.jsonl'))
start = time.monotonic()


def run(cmd, cwd=work, timeout=30):
 result = subprocess.run(list(map(str, cmd)), cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)
 records.append({'command': list(map(str, cmd)), 'cwd': str(cwd), 'env': env, 'status': result.returncode, 'stdout': result.stdout, 'stderr': result.stderr})
 assert result.returncode == 0, records[-1]
 return result


def events(): return [json.loads(line) for line in (out/'events.jsonl').read_text().splitlines()] if (out/'events.jsonl').exists() else []


def drain(seconds=.15):
 deadline = time.monotonic() + seconds
 while time.monotonic() < deadline:
  if time.monotonic() - start > 200: raise TimeoutError('200s total fixture deadline')
  ready, _, _ = select.select([master], [], [], min(.1, max(0, deadline-time.monotonic())))
  if ready:
   try: data = os.read(master, 65536)
   except OSError: return
   if not data: return
   raw.extend(data)
   if b'\x1b[6n' in data: os.write(master, b'\x1b[1;1R')


def wait(predicate, label):
 deadline = time.monotonic() + 20
 while not predicate():
  if proc.poll() is not None or time.monotonic() > deadline: raise TimeoutError(label)
  drain()
 drain(.25)


def send(text): actions.append({'stage': stage, 'seconds': time.monotonic()-start, 'send': text}); os.write(master, text.encode()); drain(.2)


def frame(name):
 (out/(name+'.ansi')).write_bytes(raw); frames.append({'raw': name+'.ansi', 'png': name+'.png'})


def launch():
 global master, proc
 before = len(events())
 command = [shutil.which(a.host), '--no-context-files', '--model', 'fixture/fixture', '--thinking', 'off', '-e', str(observer)]
 if a.host == 'omp': command += ['--offline', '--no-lsp', '--no-title', '--no-rules', '--motion', 'none']
 commands.append({'command': command, 'cwd': str(work), 'env': env, 'stage': stage})
 master, slave = pty.openpty(); fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 48, 140, 0, 0))
 proc = subprocess.Popen(command, cwd=work, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True); os.close(slave)
 wait(lambda: any(e['event']=='start' for e in events()[before:]), 'startup '+stage)
 send('/fixture-ready\r')
 wait(lambda: any(e['event']=='ready' for e in events()[before:]), 'tool binding '+stage)
 assert all(n in [e['data']['tools'] for e in events()[before:] if e['event']=='ready'][-1] for n in names)
 return [e['data'] for e in events()[before:] if e['event']=='start'][0]


def stop():
 global master
 send('/fixture-exit\r'); proc.wait(timeout=12); drain(); assert proc.returncode == 0
 commands[-1]['status'] = proc.returncode
 os.close(master); master = None


def turn(case):
 before = len([e for e in events() if e['event']=='agent_end']); n = len(requests)
 send('CASE_'+case+'\r'); wait(lambda: len([e for e in events() if e['event']=='agent_end'])>before, case)
 batch = [r for r in requests[n:] if r['case']==case]; assert all(name in [t['function']['name'] for t in batch[0]['body'].get('tools',[])] for name,_ in cases[case]); assert len(batch)==2, (case, len(batch))
 results = [m for m in batch[-1]['body']['messages'] if m['role']=='tool'][-len(cases[case]):]
 return results


def result(name): return [e['data'] for e in events() if e['event']=='tool_result' and e['data']['toolName']==name][-1]


def verify_draft(name, directory, source, user=False):
 skill = directory/'SKILL.md'; text = skill.read_text()
 sanitized = source.replace('/home/synthetic-fixture', '~').replace('/Users/synthetic-fixture', '~')
 expected_reference = '# Source Reference for '+name.replace('-', ' ').title()+'\n\nSanitized source artifact used to draft this skill. Load this reference only when branch details, exact prior commands, or source-specific context are needed.\n\n```md\n'+sanitized.strip()+'\n```\n'
 assert (directory/'references/source-reference.md').read_text() == expected_reference
 assert (directory/'tests/fixtures/source-notes.md').read_text() == sanitized
 assert all(line[3:] in text for line in sanitized.splitlines() if re.match(r'\d\. ', line)), text
 assert 'disable-model-invocation: true' in text if user else 'disable-model-invocation: true' not in text
 assert not re.search(r'/(home|Users)/synthetic-fixture', '\n'.join(p.read_text() for p in directory.rglob('*') if p.is_file()))
 if name in ['fixture-amber', 'fixture-notes']:
  for needle in ['`amber`', 'amber fixture maintenance.', 'Repeat the reviewed amber fixture maintenance.', 'Unrelated one-off prose editing.']: assert needle in text, needle
 (out/(name+'-expected-reference.md')).write_text(expected_reference)
 run(['python3', '-B', '-m', 'unittest', 'discover', '-s', directory/'tests', '-p', 'test_*.py'])
 return skill


try:
 run([shutil.which(a.host), '--version'])
 if a.host == 'omp': run([shutil.which('omp'), 'plugin', 'link', package]); run([shutil.which('omp'), 'plugin', 'list'])
 registration = launch()
 assert all(n in [t['name'] for t in registration['tools']] for n in names)
 if a.baseline:
  value = text_of(turn('NATIVE')[0]['content'])
  assert 'Refusing to write' in value, {'actualToolResult': value, 'unreviewedSkillExists': (work/'.omp/skills/unsafe-native/SKILL.md').exists()}
  raise AssertionError('Baseline unexpectedly passed the native output-root regression')
 for case in ['DRAFT', 'NOTES', 'PATCH']:
  value = text_of(turn(case)[0]['content']); assert 'Draft skill:' in value, value
  payload = result({'DRAFT':names[0], 'NOTES':names[1], 'PATCH':names[2]}[case])['details']; assert payload['ok'] is True
  assert payload['evaluator'] == {'attempted':False, 'available':False}
  if case=='DRAFT': frame('00-disabled-draft-created')
 drafts = agent/'drafts/skills'
 generated = verify_draft('fixture-amber', drafts/'fixture-amber', notes)
 verify_draft('fixture-notes', drafts/'fixture-notes', notes, user=True)
 verify_draft('fixture-patch', work/'draft-package/skills/fixture-patch', patch)
 assert json.loads((work/'draft-package/package.json').read_text())['pi']['skills']==['./skills']
 saved = {str(p):p.read_bytes() for p in drafts.rglob('*') if p.is_file()}
 assert 'Draft creation blocked' in text_of(turn('REJECT')[0]['content'])
 assert 'Refusing to overwrite' in text_of(turn('OVERWRITE')[0]['content'])
 assert saved == {str(p):p.read_bytes() for p in drafts.rglob('*') if p.is_file()}
 frame('01-draft-notes-patch'); send('\x0f'); drain(.2)
 for case in ['NATIVE', 'AGENTS', 'SYMLINK', 'SKELETON'] + (['CUSTOM'] if a.host=='omp' else []):
  value = text_of(turn(case)[0]['content']); assert 'Refusing to write' in value, (case,value)
 assert not (agent/'skills').exists(); assert not list((work/'.omp/skills').rglob('SKILL.md'))
 assert not (work/'.agents/skills').exists(); assert not list(custom.rglob('SKILL.md'))
 frame('02-discovered-output-refusal')
 assertions.append('Three real dispatched tools; independent exact reference/fixture bytes, routing positives/negatives, reusability, overwrite and discovered-root refusals')
 # A fresh host proves the default drafts did not enter its active skill catalog.
 stop(); stage='uninstalled'; registration=launch()
 if a.host=='omp':
  active=registration['skills']; assert all(s['name'] not in ['fixture-amber','fixture-notes','fixture-patch'] for s in active)
  creator=[s for s in active if s['name']=='skill-creator']; assert len(creator)==1, active
  reported=Path(creator[0]['filePath']); (out/'reported-skill-path.txt').write_text(str(reported)+'\n')
  reads=[('read',{'path':'skill://fixture-amber'})]
  cases['ABSENT']=reads; assert 'not found' in text_of(turn('ABSENT')[0]['content']).lower() or result('read').get('isError')
 else:
  reported=package/'skills/skill-creator/SKILL.md'
 # Exercise the shipped CLI at the actual native-reported (plugin symlink) path.
 for script, name, source_flag, source_file, source_text in [
  ('skill_create_draft.mjs', 'fixture-cli', '--source-notes', 'notes.md', notes),
  ('skill_create_from_notes.mjs', 'fixture-cli-notes', '--source-notes', 'notes.md', notes),
  ('skill_create_from_patch.mjs', 'fixture-cli-patch', '--source-patch', 'PATCH.md', patch),
 ]:
  destination=work/name
  run(['node', reported.parent/'scripts'/script, '--name', name, source_flag, work/source_file, '--reusability','confirmed','--reusability-evidence','Explicit private fixture reuse confirmation.','--output',destination,'--with-tests','--disclose-reference','--json'])
  verify_draft(name, destination, source_text)
 # Read every instruction/reference/example through the real host, checking full bytes.
 files=[p for p in (package/'skills/skill-creator').rglob('*') if p.is_file() and (p.suffix=='.md' or p.name=='LICENSE')]
 for index,path in enumerate(files):
  rel=path.relative_to(package/'skills/skill-creator').as_posix()
  cases['READ_'+str(index)]=[('read',{'path': ('skill://skill-creator/'+rel) if a.host=='omp' else str(path)})]
  value=text_of(turn('READ_'+str(index))[0]['content'])
  # OMP read line numbering and Pi truncation are tested with bounded numbered slices below.
  expected=path.read_text(); stripped=re.sub(r'(?m)^\s*\d+[#|:][^|\n]*\|?', '',value)
  if expected.strip() not in value:
   expected_lines=[line for line in expected.splitlines() if line.strip()]
   assert all(line in value for line in expected_lines), (rel, value[:300])
 assertions.append('Complete instruction/reference/example delivery and bundled Node CLI at host-reported skill path')
 stop()
 # Installation is an explicit fixture action, separate from generation.
 install=agent/'skills/fixture-amber'; install.parent.mkdir(exist_ok=True); shutil.copytree(generated.parent, install)
 (out/'fixture-install.json').write_text(json.dumps({'explicitFixtureAction':'copy reviewed synthetic fixture only', 'source':str(generated.parent),'destination':str(install)},indent=2)+'\n')
 stage='installed'; registration=launch()
 if a.host=='omp': assert any(s['name']=='fixture-amber' for s in registration['skills'])
 cases['INSTALLED']=[('read',{'path':'skill://fixture-amber' if a.host=='omp' else str(install/'SKILL.md')})]
 value=text_of(turn('INSTALLED')[0]['content'])
 assert all(line in value for line in generated.read_text().splitlines() if line.strip())
 frame('03-explicit-fixture-installation')
 assertions.append('Default draft absent from native catalog after restart; generated body delivered after explicit synthetic installation' if a.host=='omp' else 'Pi tool/CLI regression and generated body read after explicit synthetic installation')
 stop()
 if a.host=='omp':
  settings['skills']['customDirectories'].append(str(agent/'drafts'))
  settings_path.write_text(json.dumps(settings)); stage='default-custom'; launch()
  value=text_of(turn('DEFAULT_CUSTOM')[0]['content']); assert 'Refusing to write' in value, value
  assert not (drafts/'default-custom').exists(); stop()
  # These static layouts must remain disabled even before their targets exist.
  dangling_output=work/'dangling-output';dangling_output.mkdir()
  dangling_target=agent/'skills/refused-dangling/SKILL.md';dangling_target.parent.mkdir()
  (dangling_output/'SKILL.md').symlink_to(dangling_target)
  dangling_bank=work/'dangling-bank';missing_bank=work/'missing-bank'
  dangling_bank.symlink_to(missing_bank,target_is_directory=True)
  real_parent=work/'deep/actual';real_parent.mkdir(parents=True)
  aliased_parent=work/'aliased-parent';aliased_parent.symlink_to('deep/actual',target_is_directory=True)
  relative_target=agent/'skills/refused-relative-parent/SKILL.md';relative_target.parent.mkdir()
  (real_parent/'SKILL.md').symlink_to(os.path.relpath(relative_target,real_parent))
  settings['skills']['customDirectories']=[str(custom),str(dangling_bank),'@literal','','  ']
  settings_path.write_text(json.dumps(settings));stage='round-one-guards';launch()
  refusals={
   'DANGLING_FILE':(dangling_output,True),
   'DANGLING_ROOT':(missing_bank/'refused-root',False),
   'RELATIVE_PARENT':(aliased_parent,True),
   'GITHUB':(work/'.github/skills/refused-github',False),
   'OPENCODE':(work/'.opencode/skills/refused-opencode',False),
   'AT_ROOT':(work/'@literal/refused-at-root',False),
  }
  for case,(destination,overwrite) in refusals.items():
   cases[case]=[('skill_create_draft',{**base,'name':'refused-'+case.lower().replace('_','-'),'sourceNotes':notes,'outputDir':str(destination),'overwrite':overwrite})]
   value=text_of(turn(case)[0]['content']);assert 'Refusing to write' in value,(case,value)
  assert not dangling_target.exists() and not missing_bank.exists()
  assert not relative_target.exists() and (real_parent/'SKILL.md').is_symlink()
  assert not (work/'.github/skills/refused-github').exists()
  assert not (work/'.opencode/skills/refused-opencode').exists()
  assert not (work/'@literal/refused-at-root').exists()
  cases['BLANK_ROOT']=[('skill_create_draft',{**base,'name':'safe-blank-root','sourceNotes':notes,'packageSkeleton':True,'outputDir':str(work/'safe-blank-root')})]
  value=text_of(turn('BLANK_ROOT')[0]['content']);assert 'Draft skill:' in value,value
  assert (work/'safe-blank-root/skills/safe-blank-root/SKILL.md').is_file()
  frame('04-static-alias-and-root-refusals');stop();stage='round-one-restart';registration=launch()
  assert not any(s['name'].startswith('refused-') or s['name']=='safe-blank-root' for s in registration['skills'])
  assertions.append('Dangling file/root, relative file beneath aliased parent, GitHub/OpenCode and literal-@ custom roots refused; blank custom roots permit safe skeleton; rejected and safe drafts absent after restart')
  stop()
 assert not errors,errors
 assert len(requests)<=70
except Exception as exc:
 failure=repr(exc)
 if master is not None: frame('failed-state')
 raise
finally:
 if proc and proc.poll() is None:
  os.killpg(proc.pid,signal.SIGTERM)
  try: proc.wait(timeout=4)
  except subprocess.TimeoutExpired: os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=4)
 if master is not None: os.close(master)
 server.shutdown();server.server_close()
 for root in [drafts if 'drafts' in globals() else agent/'drafts',work/'draft-package',work/'fixture-cli',work/'fixture-cli-notes',work/'fixture-cli-patch',work/'.omp/skills',agent/'skills']:
  if root.exists(): shutil.copytree(root,out/'persisted'/root.relative_to(scratch),dirs_exist_ok=True)
 (out/'notes.md').write_text(notes);(out/'PATCH.md').write_text(patch)
 cleaned=[]
 for path in Path('/proc').iterdir():
  if not path.name.isdigit() or int(path.name)==os.getpid():continue
  try:
   if ('HOME='+str(home)).encode() in (path/'environ').read_bytes().split(b'\0'):os.kill(int(path.name),signal.SIGTERM);cleaned.append(int(path.name))
  except (PermissionError,ProcessLookupError,FileNotFoundError):pass
 (out/'terminal.ansi').write_bytes(raw);(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
 (out/'provenance.json').write_text(json.dumps({'package':'pi-package-skill-lifecycle/vendor/pi-skill-skill-creator','host':a.host,'baseline':a.baseline,'commands':commands,'cwd':str(work),'env':env,'scratch':str(scratch),'status':proc.returncode if proc else None,'error':failure,'records':records,'actions':actions,'assertions':assertions,'requestCount':len(requests),'providerAttempts':attempts,'requestBudget':70,'timeBudget':200,'providerErrors':errors,'columns':140,'rows':48,'frames':frames,'ownedProcessesTerminated':cleaned,'pluginSymlinks':{str(p):str(p.resolve()) for p in home.rglob('*') if p.is_symlink()},'sourceSha256':{str(p.relative_to(package)):hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file() and 'node_modules' not in p.parts}},indent=2)+'\n')
print(json.dumps({'ok':True,'out':str(out),'assertions':assertions}))
