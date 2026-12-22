"""Actual fixed-host fixture. Run under a resource limiter, env -i and unshare -Urn.

Only loopback scripted inference is used. No live config or upstream downloads.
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
parser.add_argument('--generated', type=Path, help='OMP-generated package to load in Pi too')
args = parser.parse_args()
package = Path(__file__).resolve().parents[1]
out = args.out.resolve(); out.mkdir(parents=True, exist_ok=True)
scratch = Path(tempfile.mkdtemp(prefix='wiki-host-'))
home, work = scratch/'home', scratch/'work'
agent = home/'agent'; agent.mkdir(parents=True); work.mkdir()
source = work/'package'
if args.archive:
    with tarfile.open(args.archive) as tar: tar.extractall(work, filter='data')
else:
    shutil.copytree(package, source, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
shutil.copytree(package.parent/'pi-utils', work/'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
modules = work/'node_modules'; (modules/'@firstpick').mkdir(parents=True)
(modules/'@firstpick/pi-utils').symlink_to(work/'pi-utils')
(modules/'typebox').symlink_to(PI_ROOT/'node_modules/typebox')
env = {'HOME':str(home), 'PATH':'/usr/bin:/bin', 'TMPDIR':str(scratch),
       'XDG_CONFIG_HOME':str(home/'.config'), 'XDG_CACHE_HOME':str(home/'.cache'), 'XDG_DATA_HOME':str(home/'.local/share'),
       'PI_CODING_AGENT_DIR':str(agent), 'PI_WEBUI_SETTINGS_FILE':str(home/'profiles.json'), 'PYTHONDONTWRITEBYTECODE':'1',
       'TERM':'xterm-256color', 'COLORTERM':'truecolor', 'LANG':'C.UTF-8', 'OMP_SKIP_SETUP':'1', 'PI_OFFLINE':'1', 'PI_TELEMETRY':'0',
       'npm_config_cache':str(home/'npm-cache'), 'npm_config_update_notifier':'false', 'FIXTURE_EVENTS':str(out/'events.jsonl')}
commands, requests, actions, frames, assertions = [], [], [], [], []

def run(command, cwd=work):
    result = subprocess.run(['timeout','--kill-after=5','40',*map(str,command)], cwd=cwd, env=env, capture_output=True, text=True, timeout=48)
    entry = {'command':list(map(str,command)), 'externalTimeout':40, 'cwd':str(cwd), 'environment':env, 'exitCode':result.returncode, 'stdout':result.stdout, 'stderr':result.stderr}
    commands.append(entry); (out/'commands.json').write_text(json.dumps(commands,indent=2)+'\n')
    if result.returncode: raise RuntimeError(str(entry))
    return result

run(['ip','link','set','lo','up'])
fixture_template = work/'fixture-template'
shutil.copytree(source/'templates/local-wiki-extension', fixture_template)
(fixture_template/'oracle.txt.tmpl').write_text('topic={{topicName}}\npackage={{packageName}}\nskill={{skillName}}\n')
target = work/'pi-extension-amber-wiki-local'
docs = home/'.amberwiki'; docs.mkdir()
corpus = {'routing.md':'# Amber routing\n\n## Recovery\nThe amber relay uses port 7319.\n\n[Connections](connections.md)\n',
          'connections.md':'# Amber connections\n\n## Cabling\nAttach the violet cable to socket seven.\n'}
for name, text in corpus.items(): (docs/name).write_text(text)
spec = {'topicName':'Cobalt','extensionId':'cobalt','displayName':'Cobalt Fixture','skillName':'cobalt-local',
        'packageName':'@fixture/cobalt','targetDir':str(work/'cobalt'), 'docsPath':str(docs), 'repoUrl':'',
        'fileExtensionsRegex':r'\.mdx?$', 'docFormat':'markdown', 'promptDetectionRegex':r'\bcobalt\b',
        'setupCommand':'/cobalt-wiki-local-setup','template':str(fixture_template),
        'queryExpansionsCode':'relay: ["routing"],','searchStopWordsCode':'"the",','termWeightsCode':'',
        'diagnosticsExamples':'pwd','mutationWarnings':'Ask before changing fixture files.'}
# An explicit nonempty weight comment avoids the generator's existing empty-value fallback.
spec['termWeightsCode']='// No fixture weights.'
expected_paths={'package.json','index.ts','omp.ts','README.md','TECHNICAL.md','DEVELOPMENT.md','LICENSE','skills/cobalt-local/SKILL.md','references/scaffold-checklist.md','references/evaluation.md','oracle.txt'}
dry_plan=None
cases = {'LIST':('list_wiki_templates',{}), 'DRY':('create_wiki',{**spec,'targetDir':str(work/'dry'),'dryRun':True}),
         'CREATE':('create_wiki',spec), 'REFUSE':('create_wiki',spec), 'PREVIEW':('update_wiki',{**spec,'overwrite':True}),
         'APPLY':('update_wiki',{**spec,'overwrite':True,'dryRun':False}), 'VALIDATE':('validate_wiki',{'targetDir':str(work/'cobalt')}),
         'SEARCH':('amber_wiki_search',{'query':'relay','includeSnippets':True}),
         'EXTRACT':('amber_wiki_extract',{'page':'Amber routing','section':'Recovery'}),
         'READ':('amber_wiki_read',{'page':'Amber connections'}),
         'SECTIONS':('amber_wiki_sections',{'page':'Amber routing'}),
         'RELATED':('amber_wiki_related',{'page':'Amber routing'}), 'SMOKE':('amber_wiki_smoke_test',{})}

def text_of(content):
    if isinstance(content,str): return content
    return ''.join(p.get('text','') for p in content if isinstance(p,dict) and p.get('type')=='text')

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self,*_args): pass
    def do_POST(self):
        body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        user=text_of([m['content'] for m in body['messages'] if m['role']=='user'][-1])
        if user.startswith('<system-reminder>'): user=user.split('</system-reminder>',1)[1]
        case='HINT' if user.startswith('Compress into one routing hint') else user.removeprefix('CASE_').strip()
        done=body['messages'][-1]['role']=='tool'
        requests.append({'path':self.path,'body':body,'user':user,'case':case,'at':time.time()})
        (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
        if len(requests)>48: self.send_error(429,'Fixed request budget exceeded'); return
        tool=cases.get(case) if not done else None
        if tool:
            params={**tool[1],**({'i':'Verify private wiki fixture'} if args.host=='omp' else {})}
            delta={'role':'assistant','tool_calls':[{'index':0,'id':f'call-{len(requests)}','type':'function','function':{'name':tool[0],'arguments':json.dumps(params)}}]}
        else: delta={'role':'assistant','content':'FIXTURE_TURN_DONE '+('REVIEW' if user.startswith('Audit and finish') else case)}
        self.send_response(200); self.send_header('Content-Type','text/event-stream'); self.end_headers()
        for value,finish in [(delta,None),({},'tool_calls' if tool else 'stop')]:
            chunk={'id':'fixture','object':'chat.completion.chunk','created':1,'model':'fixture','choices':[{'index':0,'delta':value,'finish_reason':finish}]}
            self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n'); self.wfile.flush()

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider)
threading.Thread(target=server.serve_forever,daemon=True).start()
model={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'synthetic','api':'openai-completions','models':[{'id':'fixture','name':'Private wiki fixture','reasoning':False,'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':4096}]}}}
(agent/('models.yml' if args.host=='omp' else 'models.json')).write_text(json.dumps(model))
if args.host=='omp': (agent/'config.yml').write_text('disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\nupdate:\n  auto: false\nmarketplace:\n  autoUpdate: off\n')
observer=work/'observer.ts'
observer.write_text('''import {appendFileSync} from "node:fs";
export default function(api) {
 const log=(event,data)=>appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event,data})+"\\n");
 api.on("session_start",(_e,ctx)=>{
   log("start",{mode:ctx.mode,tools:api.getAllTools(),commands:api.getCommands()});
   const notify=ctx.ui.notify.bind(ctx.ui);
   ctx.ui.notify=(text,level)=>{log("notice",{text,level});notify(text,level)};
   ctx.ui.notify("WIKI_FIXTURE_READY","info");
 });
 api.on("before_agent_start",e=>log("prompt",e));
 api.on("tool_result",e=>log("tool_result",e));
 api.on("agent_end",e=>log("agent_end",e));
 api.registerCommand("fixture-ping",{description:"Verify dialog released input",handler:(_a,ctx)=>ctx.ui.notify("WIKI_DIALOG_CLOSED","info")});
 api.registerCommand("fixture-exit",{description:"Exit fixture",handler:(_a,ctx)=>ctx.shutdown()});
}
''')
raw=bytearray(); process=None; master=None; started=time.monotonic(); error=None; sessions=[]

def events():
    p=out/'events.jsonl'; return [json.loads(l) for l in p.read_text().splitlines()] if p.exists() else []
def drain(seconds):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        ready,_,_=select.select([master],[],[],min(.1,max(0,deadline-time.monotonic())))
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
def command(text,expected):
    start=len(raw); before=len(events()); send((text+'\r').encode(),text)
    wait(lambda:expected.encode() in raw[start:] or any(e['event']=='notice' and expected in e['data']['text'] for e in events()[before:]),expected)
def frame(name):
    (out/(name+'.ansi')).write_bytes(raw); frames.append({'raw':name+'.ansi','png':name+'.png'})
def prompt(text):
    before=len([e for e in events() if e['event']=='agent_end']); start=len(requests)
    send((text+'\r').encode(),text)
    wait(lambda:len([e for e in events() if e['event']=='agent_end'])>before,'turn '+text)
    return [r for r in requests[start:] if r['case']!='HINT']
def foreground_requests(): return [r for r in requests if r['case']!='HINT']
def snapshot(directory):
    return {str(p.relative_to(directory)):hashlib.sha256(p.read_bytes()).hexdigest() for p in directory.rglob('*') if p.is_file()}
def launch(paths,tools):
    global process,master
    if args.host=='omp':
        for directory in paths: run([OMP_BIN,'plugin','link',directory])
        base=[OMP_BIN,'--offline','--no-lsp','--no-title','--no-context-files','--no-rules','--motion','none']
    else:
        (agent/'settings.json').write_text(json.dumps({'packages':list(map(str,paths)),'compaction':{'enabled':False},'retry':{'enabled':False,'maxRetries':0}}))
        base=[PI_BIN,'--offline','--no-mcp','--no-themes','--no-context-files','--approve']
    invocation=['timeout','--signal=TERM','--kill-after=5','180',*base,'--model','fixture/fixture','--thinking','off','--tools',','.join(tools),'-e',str(observer)]
    before=len([e for e in events() if e['event']=='start'])
    master,slave=pty.openpty(); fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',52,140,0,0))
    process=subprocess.Popen(invocation,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True); os.close(slave)
    sessions.append({'command':invocation,'environment':env,'cwd':str(work),'pid':process.pid})
    wait(lambda:len([e for e in events() if e['event']=='start'])>before,'host startup')
    return [e['data'] for e in events() if e['event']=='start'][-1]
def close():
    send(b'/fixture-exit\r','Shutdown owned fixture host'); process.wait(timeout=10); drain(.1)
    sessions[-1]['exitCode']=process.returncode
    assert process.returncode==0,process.returncode
    os.close(master)

try:
    ownership=launch([source],['read','list_wiki_templates','create_wiki','update_wiki','validate_wiki'])
    for name in ['wiki-templates','wiki-create','wiki-update','wiki-validate']:
        assert any(c['name']==name and c.get('source')=='extension' for c in ownership['commands']),ownership
    command('/wiki-templates','local-wiki-extension')
    command('/wiki-create','Wiki source'); send(b'\x1b','Cancel native input'); until('wiki-create cancelled')
    command('/wiki-create','Wiki source'); send(b'Amber\r','Enter synthetic topic'); until('Create local wiki package?')
    frame('01-native-create-choice')
    send(b'\x1b','Cancel native selection')
    command('/fixture-ping','WIKI_DIALOG_CLOSED')
    assert not target.exists() and not foreground_requests()
    command('/wiki-create','Wiki source'); send(b'Amber\r','Enter topic again'); until('Create local wiki package?')
    send(b'\x1b[B\x1b[B\r','Create without agent review')
    wait(lambda:(target/'omp.ts').exists(),'generated native entry'); until('no template placeholders')
    assert not foreground_requests()
    command('/wiki-validate '+str(target),'no template placeholders'); frame('02-created-and-validated')
    assert json.loads((target/'package.json').read_text())['omp']['extensions']==['./omp.ts']
    original=snapshot(target)
    command('/wiki-create Amber --target-dir '+str(target)+' --yes --no-agent-review','Target already exists')
    assert snapshot(target)==original
    (target/'README.md').write_text('CUSTOM PREVIEW SENTINEL\n'); custom=snapshot(target)
    command('/wiki-update Amber --target-dir '+str(target)+' --overwrite','"dryRun": true')
    assert snapshot(target)==custom
    command('/wiki-update Amber --target-dir '+str(target)+' --apply --overwrite','"dryRun": false')
    assert snapshot(target)==original
    command('/wiki-create Amber --target-dir '+str(work/'dry-command')+' --yes --agent-review --dry-run','"dryRun": true')
    assert not (work/'dry-command').exists() and not foreground_requests()
    command('/wiki-create Amber --target-dir '+str(work/'unattended')+' --yes --no-agent-review','no template placeholders')
    assert (work/'unattended/omp.ts').is_file() and not foreground_requests()
    assertions.append('Native input/select cancel, no-review create, validate, unchanged refusal/preview, explicit apply, dry-run no output/review')
    for case in ['LIST','DRY','CREATE','REFUSE','PREVIEW','APPLY','VALIDATE']:
        before=snapshot(work/'cobalt') if (work/'cobalt').exists() else None
        batch=prompt('CASE_'+case); assert len(batch)==2,(case,batch)
        text=text_of(batch[-1]['body']['messages'][-1]['content'])
        if case=='LIST': assert 'local-wiki-extension' in text
        elif case=='DRY':
            assert not (work/'dry').exists() and '"dryRun": true' in text
            dry_plan=json.loads(text)['plan']
            assert {str(Path(p['target']).relative_to(work/'dry')) for p in dry_plan}==expected_paths
            assert all(p['action']=='create' for p in dry_plan)
        elif case=='REFUSE': assert 'Target already exists' in text and snapshot(work/'cobalt')==before
        elif case=='PREVIEW': assert '"dryRun": true' in text and snapshot(work/'cobalt')==before
        elif case=='VALIDATE': assert '"ok": true' in text,text
        else: assert '"written"' in text,text
    # Independent explicit inputs, expected paths and template expansion oracle.
    generated=work/'cobalt'; assert set(snapshot(generated))==expected_paths
    values={**spec,'year':str(time.localtime().tm_year),'author':'Firstpick'}
    for file in fixture_template.rglob('*'):
        if not file.is_file(): continue
        name=str(file.relative_to(fixture_template)).removesuffix('.tmpl').replace('__skill-name__','cobalt-local')
        expected=file.read_text()
        for key,value in values.items(): expected=expected.replace('{{'+key+'}}',value)
        assert (generated/name).read_text()==expected,name
    assert (generated/'oracle.txt').read_text()=='topic=Cobalt\npackage=@fixture/cobalt\nskill=cobalt-local\n'
    (out/'independent-oracle.json').write_text(json.dumps({'paths':sorted(expected_paths),'dryPlan':dry_plan,'explicitInputs':spec,'actualHashes':snapshot(generated)},indent=2)+'\n')
    assertions.append('All planned/generated paths and complete file bytes match independent explicit-input oracle')
    batch=prompt('/skill:wiki-tools')
    skill=(source/'skills/wiki-tools/SKILL.md').read_text().split('---',2)[2].strip()
    assert len(batch)==1 and skill in batch[0]['user'],batch
    assertions.append('Complete scaffolder skill instruction delivery through actual host expansion')
    before=len(requests)
    command('/wiki-create Amber --target-dir '+str(work/'review')+' --yes --agent-review','"written"')
    wait(lambda:len(requests)>before and any(e['event']=='agent_end' for e in events()[::-1]),'requested review')
    until('FIXTURE_TURN_DONE REVIEW')
    assert len(requests)==before+1 and requests[-1]['user'].startswith('Audit and finish the local wiki package'),requests[-1]
    assert 'Actively inspect and finish' in requests[-1]['user']
    assertions.append('Requested review policy delivered exactly once to loopback')
    close()
    selected=args.generated.resolve() if args.generated else target
    # Preserve the originating OMP package, including its original private corpus path.
    (out/'generated-path.txt').write_text(str(selected)+'\n')
    result=run(['npm','pack','--ignore-scripts','--pack-destination',scratch,'--json'],selected)
    pack_result=json.loads(result.stdout)
    packed=pack_result[0] if isinstance(pack_result,list) else next(iter(pack_result.values()))
    generated_archive=scratch/packed['filename']
    with tarfile.open(generated_archive) as tar:
        members=[m for m in tar.getmembers() if m.isfile()]
        for member in members:
            assert tar.extractfile(member).read()==(selected/member.name.removeprefix('package/')).read_bytes(),member.name
        tar.extractall(work/'generated-archive',filter='data')
    archive_generated=work/'generated-archive/package'
    shutil.copy2(generated_archive,out/generated_archive.name)
    for phase,loaded in [('generated-source',selected),('generated-archive',archive_generated)]:
        ownership=launch([source,loaded],['read',*['amber_wiki_'+n for n in ['search','read','sections','extract','related','smoke_test']]])
        assert any(c['name']=='skill:amber-local' for c in ownership['commands']),ownership
        command('/amber_wiki-status','pageCount')
        command('/amber_wiki-smoke-test','brokenLinks')
        for case in ['SEARCH','EXTRACT','READ','SECTIONS','RELATED','SMOKE']:
            batch=prompt('CASE_'+case); assert len(batch)==2,(case,batch)
            text=text_of(batch[-1]['body']['messages'][-1]['content'])
            if case=='SEARCH': assert 'routing.md' in text and 'Amber routing' in text,text
            elif case=='EXTRACT': assert 'port 7319' in text and 'routing.md' in text,text
            elif case=='READ': assert 'socket seven' in text and 'connections.md' in text,text
            elif case=='SECTIONS': assert 'Recovery' in text,text
            elif case=='RELATED': assert 'connections.md' in text,text
            elif case=='SMOKE': assert '"ok": true' in text,text
            if case=='EXTRACT':
                send(b'\x0f','Expand actual tool passages and citations')
                frame(phase+'-lookup')
        batch=prompt('Amber routing question')
        system=batch[0]['body'].get('system',batch[0]['body']['messages'][0])
        assert 'amber_wiki_search' in json.dumps(system),system
        prompts=[e['data'] for e in events() if e['event']=='prompt']
        if args.host=='omp': assert isinstance(prompts[-1]['systemPrompt'],list),prompts[-1]
        batch=prompt('/skill:amber-local')
        skill=(loaded/'skills/amber-local/SKILL.md').read_text().split('---',2)[2].strip()
        assert skill in batch[0]['user'],batch[0]['user']
        assertions.append(phase+': all six real tools, exact local passages/citations, skill delivery and prompt routing')
        close()
    shutil.copytree(target,out/'generated-default')
    shutil.copytree(generated,out/'generated-oracle')
except Exception as exc:
    error=repr(exc)
    if master is not None:
        try: frame('failed-state')
        except OSError: pass
    raise
finally:
    if process is not None and process.poll() is None:
        os.killpg(process.pid,signal.SIGTERM)
        try: process.wait(timeout=5)
        except subprocess.TimeoutExpired: os.killpg(process.pid,signal.SIGKILL); process.wait(timeout=5)
        sessions[-1]['exitCode']=process.returncode
    # Compiled OMP workers can detach. Select only this exact private HOME and cwd.
    cleaned=[]
    for proc in Path('/proc').iterdir():
        if not proc.name.isdigit() or int(proc.name)==os.getpid(): continue
        try:
            proc_env=(proc/'environ').read_bytes().split(b'\0')
            if ('HOME='+str(home)).encode() in proc_env and (proc/'cwd').resolve()==work and b'omp' in (proc/'cmdline').read_bytes():
                os.kill(int(proc.name),signal.SIGTERM); cleaned.append(int(proc.name))
        except (FileNotFoundError,PermissionError,ProcessLookupError): pass
    server.shutdown(); server.server_close()
    (out/'terminal.ansi').write_bytes(raw)
    (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
    (out/'provenance.json').write_text(json.dumps({'package':'pi-extension-wiki-tools','version':json.loads((source/'package.json').read_text())['version'],'host':args.host,'archive':str(args.archive) if args.archive else None,'scratch':str(scratch),'sessions':sessions,'environment':env,'cwd':str(work),'exitCode':process.returncode if process else None,'error':error,'requestBudget':48,'requestCount':len(requests),'actions':actions,'assertions':assertions,'columns':140,'rows':52,'frames':frames,'ownedWorkerCleanup':cleaned,'sourceSha256':snapshot(source),'generatedSha256':snapshot(target) if target.exists() else {},'capture':'Unmodified cumulative PTY bytes. Scripted loopback provider; no model-compliance claim.'},indent=2)+'\n')
print(json.dumps({'ok':True,'out':str(out),'requests':len(requests),'generated':str(target),'assertions':assertions}))
