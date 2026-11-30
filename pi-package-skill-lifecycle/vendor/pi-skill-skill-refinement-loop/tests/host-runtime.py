"""Run via t3-build env -i ... unshare -Urn; no credentials or real inference."""
import argparse, fcntl, hashlib, http.server, json, os, pty, select, shutil, signal, struct, subprocess, tempfile, termios, threading, time
from pathlib import Path

p = argparse.ArgumentParser(description=__doc__)
for name in ('package', 'utils', 'out', 'policy'):
    p.add_argument('--' + name, type=Path, required=True)
p.add_argument('--host', choices=['omp', 'pi'], required=True)
p.add_argument('--baseline', action='store_true')
a = p.parse_args()
if not a.policy.is_file():
    p.error('Supply the enclosing lifecycle policy with --policy before running this fixture')
subprocess.run(['ip', 'link', 'set', 'lo', 'up'], check=True, timeout=5)
out = a.out.resolve(); out.mkdir(parents=True, exist_ok=False)
(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch = Path(tempfile.mkdtemp(prefix='refine-host-'))
home = scratch/'home'; hostagent = home/'host-agent'; work = scratch/'work'
for d in (home, hostagent, work): d.mkdir(parents=True, exist_ok=True)
package = work/'lifecycle/vendor/refinement'
shutil.copytree(a.package, package, ignore=shutil.ignore_patterns('node_modules'))
(work/'lifecycle/references').mkdir()
shutil.copyfile(a.policy, work/'lifecycle/references/SKILL-LIFECYCLE-POLICY.md')
modules = work/'node_modules'; (modules/'@firstpick').mkdir(parents=True)
shutil.copytree(a.utils, modules/'@firstpick/pi-utils', ignore=shutil.ignore_patterns('node_modules'))
pi_package = Path(shutil.which('pi')).resolve().parents[2]
pi_modules = pi_package/'node_modules'
(modules/'typebox').symlink_to(pi_modules/'typebox', target_is_directory=True)
(modules/'@earendil-works').mkdir()
(modules/'@earendil-works/pi-coding-agent').symlink_to(pi_package, target_is_directory=True)
bank_default = home/'.pi/agent'; bank_explicit = home/'configured-bank'
source = work/'source/skills/synthetic-failure'; source.mkdir(parents=True)
source_text = '---\nname: synthetic-failure\ndescription: A synthetic code evidence skill.\n---\n\n# Synthetic skill\n\nRequire exact citations and user approval before applying changes.\n'
(source/'SKILL.md').write_text(source_text)
for bank in (bank_default, bank_explicit):
    (bank/'skills').mkdir(parents=True)
    (bank/'skills/synthetic-failure').symlink_to(source, target_is_directory=True)
    (bank/'settings.json').write_text(json.dumps({'skills': ['+skills/synthetic-failure/SKILL.md']}))
protected = [source/'SKILL.md', *(b/'settings.json' for b in (bank_default, bank_explicit))]
def hashes(): return {str(f): hashlib.sha256(f.read_bytes()).hexdigest() for f in protected}
before_hash = hashes()
reports = work/'proposals'; reports.mkdir()
events_path = out/'events.jsonl'
requests=[]; routing_requests=[]; errors=[]; attempts=0; raw=bytearray(); actions=[]; frames=[]; records=[]; assertions=[]
proc=None; master=None; failure=None; command=[]; queue_report=None
evidence = {
    'skill': 'synthetic-failure',
    'failure': 'Observed 0 exact citations; expected 2.',
    'evidence': ['Fixture assertion: citations.length was 0, expected 2.', 'User correction: include exact code excerpts.'],
    'rootCauseHypothesis': 'The routing instructions omit an evidence-mode requirement.',
    'patchSummary': 'Require evidence mode for exact citation requests.',
    'regressionTest': 'Assert two exact citations for the supplied fixture.',
    'verificationSteps': ['Review the two cited fixture excerpts.'],
}
def params(name, **kw): return {**evidence, 'outputPath': str(reports/(name+'.md')), **kw}
cases = {
    'DEFAULT': [('skill_refinement_plan', params('default'))],
    'EXPLICIT': [('skill_refinement_plan', params('explicit', writeMemory=True, skillPackagePath='@'+str(work/'source')))],
    'SKIP': [('skill_refinement_plan', params('skip', writeMemory=False))],
    'DRY': [('skill_refinement_plan', params('dry', dryRun=True))],
    'REFUSE': [('skill_refinement_plan', params('explicit', failure='REFUSED_FAILURE_MUST_NOT_BE_RECORDED'))],
    'OVERWRITE': [('skill_refinement_plan', params('explicit', overwrite=True, writeMemory=False))],
    'BATCH': [('skill_refinement_plan', params('concurrent', failure='CONCURRENT_'+n)) for n in ('A', 'B')],
    'INVALID': [('skill_refinement_plan', params('invalid', skill='   '))],
    'AUTO': [('skill_refinement_plan', {**evidence, 'writeMemory':False})],
}
request_budget=32
def text_of(v): return v if isinstance(v,str) else ''.join(c.get('text','') for c in v if c.get('type')=='text')
class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_): pass
    def do_POST(self):
        global attempts
        attempts+=1
        if attempts>request_budget: self.send_error(429, 'Fixed request budget exceeded'); return
        try:
            body=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            user=text_of([m['content'] for m in body['messages'] if m['role']=='user'][-1])
            if user.startswith('Compress into one routing hint'):
                routing_requests.append(body)
                assert len(routing_requests)<=8, 'routing request budget'
                self.respond({'role':'assistant','content':'Plan skill corrections from failures; require separate approval to apply.'}, True)
                return
            case=user.split('</system-reminder>')[-1].strip().removeprefix('CASE_')
            assert case in cases, case
            done=body['messages'][-1]['role']=='tool'
            requests.append({'body':body,'case':case,'done':done,'time':time.time()})
            (out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
            if done: delta={'role':'assistant','content':'REFINEMENT_DONE '+case}
            else:
                assert 'skill_refinement_plan' in [t['function']['name'] for t in body['tools']]
                delta={'role':'assistant','tool_calls':[{'index':i,'id':f'call-{len(requests)}-{i}','type':'function','function':{'name':n,'arguments':json.dumps({**v,**({'i':'Plan a synthetic skill correction; no application approval'} if a.host=='omp' else {})})}} for i,(n,v) in enumerate(cases[case])]}
            self.respond(delta, done)
        except Exception as exc: errors.append(repr(exc)); self.send_error(500)
    def respond(self, delta, done):
        self.send_response(200); self.send_header('Content-Type','text/event-stream'); self.end_headers()
        for d,f in [(delta,None),({},'stop' if done else 'tool_calls')]:
            chunk={'id':'fixture','object':'chat.completion.chunk','created':1,'model':'fixture','choices':[{'index':0,'delta':d,'finish_reason':f}]}
            self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n'); self.wfile.flush()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider)
threading.Thread(target=server.serve_forever,daemon=True).start()
model={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'synthetic','api':'openai-completions','models':[{'id':'fixture','name':'Private Refinement fixture','reasoning':False,'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':4096}]}}}
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'enabledProviders':['fixture'],'composer':{'predictions':False},'compaction':{'enabled':False},'retry':{'enabled':False,'maxRetries':0},'startup':{'checkUpdate':False},'update':{'auto':False},'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False,'telemetry':{'otlpExportEnabled':False}}
(hostagent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps(model))
if a.host=='pi': settings['packages']=[str(package)]
(hostagent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
observer=work/'observer.ts'
observer.write_text(('import { getActiveSkills as getSkills } from "@oh-my-pi/pi-coding-agent";\n' if a.host=='omp' else 'const getSkills=()=>[];\n')+'''
import fs from "node:fs";
import path from "node:path";
import {withFileMutationQueue} from "@earendil-works/pi-coding-agent";
const log=(event,data)=>fs.appendFileSync(process.env.EVENTS,JSON.stringify({event,data,at:Date.now()})+"\\n");
export default function(api){
 api.on("session_start",(_e,ctx)=>{log("start",{tools:api.getAllTools(),skills:getSkills()});api.setActiveTools(['read','skill_refinement_plan']);delete process.env.PI_CODING_AGENT_DIR;ctx.ui.notify("REFINEMENT_FIXTURE_READY","info");});
 api.registerCommand("fixture-bank",{description:"Choose private memory bank",handler:(arg,ctx)=>{if(arg==='explicit')process.env.PI_CODING_AGENT_DIR=process.env.BANK_AGENT;else delete process.env.PI_CODING_AGENT_DIR;log("bank",arg);ctx.ui.notify("BANK_"+arg,"info")}});
 api.registerCommand("fixture-queue",{description:"Probe actual host mutation queue",handler:async(_arg,ctx)=>{
  const file=path.join(ctx.cwd,'queue-target');fs.writeFileSync(file,'');const alias=file+'-alias';fs.symlinkSync(file,alias);
  const events=[];const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const first=withFileMutationQueue(file,async()=>{events.push('a-start');await delay(100);events.push('a-end');throw Error('EXPECTED_QUEUE_FAILURE')});
  const second=withFileMutationQueue(alias,async()=>{events.push('b-start');await delay(10);events.push('b-end');return 'RECOVERED'});
  const third=withFileMutationQueue(file+'-other',async()=>{events.push('c-start');await delay(10);events.push('c-end');return 'INDEPENDENT'});
  const settled=await Promise.allSettled([first,second,third]);log('queue',{events,settled:settled.map(r=>r.status==='rejected'?{status:r.status,error:String(r.reason)}:r)});ctx.ui.notify('QUEUE_PROBE_COMPLETE','info');
 }});
 api.on('tool_result',e=>log('tool_result',e));api.on('agent_end',e=>log('agent_end',e));
 api.registerCommand('fixture-exit',{description:'Exit private fixture',handler:(_a,ctx)=>ctx.shutdown()});
}
''')
env={k:v for k,v in os.environ.items() if k in ['PATH','TMPDIR','LANG','TZ','DO_NOT_TRACK','PYTHONDONTWRITEBYTECODE']}
env.update(HOME=str(home),XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),PI_CODING_AGENT_DIR=str(hostagent),BANK_AGENT=str(bank_explicit),TERM='xterm-256color',COLORTERM='truecolor',OMP_SKIP_SETUP='1',PI_SKIP_VERSION_CHECK='1',PI_AI_CODEX_CLIENT_VERSION='0.169.0',EVENTS=str(events_path),npm_config_cache=str(home/'npm-cache'),npm_config_update_notifier='false',npm_config_audit='false',npm_config_fund='false')
start=time.monotonic()
def run(cmd):
    r=subprocess.run(list(map(str,cmd)),cwd=work,env=env,capture_output=True,text=True,timeout=25)
    records.append({'command':list(map(str,cmd)),'cwd':str(work),'env':env,'status':r.returncode,'stdout':r.stdout,'stderr':r.stderr})
    assert r.returncode==0,r.stderr
    return r
def events(): return [json.loads(s) for s in events_path.read_text().splitlines()] if events_path.exists() else []
def drain(seconds=.15):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        if time.monotonic()-start>180: raise TimeoutError('180s total host deadline')
        ready,_,_=select.select([master],[],[],min(.1,max(0,deadline-time.monotonic())))
        if ready:
            try: data=os.read(master,65536)
            except OSError: return
            if not data: return
            raw.extend(data)
            if b'\x1b[6n' in data: os.write(master,b'\x1b[1;1R')
def wait(predicate,label,seconds=25):
    deadline=time.monotonic()+seconds
    while not predicate():
        if proc.poll() is not None or time.monotonic()>deadline: raise TimeoutError(label)
        drain()
    drain(.4)
def send(text): actions.append({'seconds':time.monotonic()-start,'send':text}); os.write(master,text.encode()); drain(.2)
def frame(name): (out/(name+'.ansi')).write_bytes(raw); frames.append({'raw':name+'.ansi','png':name+'.png'})
def result(): return [e['data'] for e in events() if e['event']=='tool_result' and e['data']['toolName']=='skill_refinement_plan'][-1]
def turn(case):
    before=len([e for e in events() if e['event']=='agent_end']); n=len(requests)
    send('CASE_'+case+'\r'); wait(lambda:len([e for e in events() if e['event']=='agent_end'])>before,case)
    batch=requests[n:]; assert len(batch)==2,(case,len(batch))
    return [m for m in batch[-1]['body']['messages'] if m['role']=='tool'][-len(cases[case]):]
def snapshot_memory(): return {str(f):f.read_bytes().hex() for b in (bank_default,bank_explicit) for f in b.glob('memory/skills/*')}
def check_text(proposal, memory):
    for value in [evidence['failure'],evidence['rootCauseHypothesis'],evidence['patchSummary'],evidence['regressionTest'],*evidence['evidence']]:
        assert value in proposal,value
        if memory is not None: assert value in memory,value
    assert 'Do not apply source changes automatically.' in proposal
    assert 'user approval' in proposal and evidence['verificationSteps'][0] in proposal
try:
    run([shutil.which(a.host),'--version'])
    if a.host=='omp': run([shutil.which('omp'),'plugin','link',package]); run([shutil.which('omp'),'plugin','list'])
    command=[shutil.which(a.host),'--no-context-files','--model','fixture/fixture','--thinking','off','--tools','read,skill_refinement_plan','-e',str(observer)]
    if a.host=='omp': command+=['--offline','--no-lsp','--no-title','--no-rules','--motion','none']
    master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',48,140,0,0))
    proc=subprocess.Popen(command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
    if a.host=='pi':
        wait(lambda:b'Trust project folder?' in raw or any(e['event']=='start' for e in events()),'private fixture trust prompt')
        if not any(e['event']=='start' for e in events()): send('\r')
    wait(lambda:any(e['event']=='start' for e in events()),'startup')
    send('/fixture-queue\r'); wait(lambda:any(e['event']=='queue' for e in events()),'actual queue callbacks')
    queue_report=[e['data'] for e in events() if e['event']=='queue'][-1]
    order=queue_report['events']; assert order.index('a-end')<order.index('b-start'),order
    assert order.index('c-start')<order.index('a-end'),order
    assert [r['status'] for r in queue_report['settled']]==['rejected','fulfilled','fulfilled'],queue_report
    assertions.append('Actual imported host queue serializes existing-file aliases, permits independent files, releases after rejection')
    turn('DEFAULT');d=result()['details'];assert d['memoryFile']==str(bank_default/'memory/skills/synthetic-failure.md');assert d['skillPath']==str(source/'SKILL.md')
    default_memory=(bank_default/'memory/skills/synthetic-failure.md').read_text();check_text((reports/'default.md').read_text(),default_memory);frame('01-default-proposal')
    send('/fixture-bank explicit\r');wait(lambda:any(e['event']=='bank' and e['data']=='explicit' for e in events()),'explicit memory bank')
    turn('EXPLICIT');d=result()['details'];assert d['memoryFile']==str(bank_explicit/'memory/skills/synthetic-failure.md');assert d['skillPath']==str(source/'SKILL.md')
    explicit_memory=bank_explicit/'memory/skills/synthetic-failure.md';check_text((reports/'explicit.md').read_text(),explicit_memory.read_text())
    assert (bank_default/'memory/skills/synthetic-failure.md').read_text()==default_memory
    memory_before=snapshot_memory()
    turn('SKIP');assert result()['details']['memoryUpdated'] is False;assert snapshot_memory()==memory_before;check_text((reports/'skip.md').read_text(),None)
    dry=turn('DRY');assert not (reports/'dry.md').exists();assert snapshot_memory()==memory_before;assert result()['details']['dryRun'] is True;check_text(text_of(dry[0]['content']),None);frame('02-dry-run')
    proposal_before=(reports/'explicit.md').read_bytes()
    refusal=turn('REFUSE');assert 'Refusing to overwrite existing proposal' in text_of(refusal[0]['content']);assert (reports/'explicit.md').read_bytes()==proposal_before
    assert snapshot_memory()==memory_before,'Overwrite refusal appended a misleading memory entry'
    frame('03-overwrite-refusal')
    if a.baseline: raise AssertionError('Baseline unexpectedly passed overwrite-memory regression')
    turn('OVERWRITE');assert result()['details']['memoryUpdated'] is False;assert snapshot_memory()==memory_before
    batch=turn('BATCH');texts=[text_of(m['content']) for m in batch]
    assert sum('Refusing to overwrite existing proposal' in t for t in texts)==1,texts
    assert sum('Skill refinement proposal for' in t for t in texts)==1,texts
    final=(reports/'concurrent.md').read_text();winners=[n for n in ('A','B') if 'Failure/correction: CONCURRENT_'+n in final];assert len(winners)==1
    memory=explicit_memory.read_text();assert memory.startswith(bytes.fromhex(memory_before[str(explicit_memory)]).decode())
    assert memory.count('- Failure/correction: CONCURRENT_')==1;assert 'Failure/correction: CONCURRENT_'+winners[0] in memory
    assert memory.count('\n## ')==2;assert 'REFUSED_FAILURE' not in memory;frame('04-concurrent-protection')
    invalid=turn('INVALID');assert 'skill must be a non-empty string' in text_of(invalid[0]['content']);assert not (reports/'invalid.md').exists()
    memory_before=snapshot_memory();turn('AUTO');d=result()['details'];assert Path(d['outputPath']).parent==Path(env['TMPDIR']);assert Path(d['outputPath']).is_file();assert snapshot_memory()==memory_before
    shutil.copyfile(d['outputPath'],out/'automatic-proposal.md')
    assertions.append('Independent supplied-evidence text checks: default/explicit memory, no-memory, dry run, unchanged refusal, explicit overwrite, batch one-winner proposal/memory, invalid input, TMPDIR output')
    reported=package/'skills/skill-refinement-loop/SKILL.md'
    if a.host=='omp':
        catalog=[e['data']['skills'] for e in events() if e['event']=='start'][0];(out/'catalog.json').write_text(json.dumps(catalog,indent=2)+'\n')
        target=[s for s in catalog if s['name']=='skill-refinement-loop'];assert len(target)==1,target;reported=Path(target[0]['filePath'])
        assert reported.read_bytes()==(package/'skills/skill-refinement-loop/SKILL.md').read_bytes()
    cases['READ_SKILL']=[('read',{'path':str(reported)})]
    delivered=text_of(turn('READ_SKILL')[0]['content']);assert reported.read_text().strip() in delivered
    (out/'delivered-skill.md').write_bytes(reported.read_bytes())
    reference=reported.parent/'../../../../references/SKILL-LIFECYCLE-POLICY.md';assert reference.read_bytes()==a.policy.read_bytes()
    cases['READ_POLICY']=[('read',{'path':str(reference)})]
    delivered=text_of(turn('READ_POLICY')[0]['content']);assert a.policy.read_text().strip() in delivered
    (out/'delivered-policy.md').write_bytes(reference.read_bytes());frame('05-policy-delivery')
    assert hashes()==before_hash
    for bank in (bank_default,bank_explicit): assert (bank/'skills/synthetic-failure').is_symlink() and (bank/'skills/synthetic-failure').resolve()==source
    assertions.append('Complete protected skill and separately staged parent policy delivered through OMP-reported plugin symlink paths; source bytes/settings/enablement unchanged; planning grants no edit approval')
    shutil.copytree(reports,out/'persisted-proposals')
    shutil.copytree(bank_default/'memory',out/'default-memory');shutil.copytree(bank_explicit/'memory',out/'explicit-memory')
    send('/fixture-exit\r');proc.wait(timeout=12);drain();assert proc.returncode==0;assert not errors,errors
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
    cleaned=[]
    for f in Path('/proc').iterdir():
        if not f.name.isdigit() or int(f.name)==os.getpid(): continue
        try:
            if ('HOME='+str(home)).encode() in (f/'environ').read_bytes().split(b'\0'): os.kill(int(f.name),signal.SIGTERM);cleaned.append(int(f.name))
        except (PermissionError,ProcessLookupError,FileNotFoundError): pass
    time.sleep(.15);survivors=[]
    for f in Path('/proc').iterdir():
        if not f.name.isdigit() or int(f.name)==os.getpid(): continue
        try:
            if ('HOME='+str(home)).encode() in (f/'environ').read_bytes().split(b'\0'): survivors.append(int(f.name))
        except (PermissionError,ProcessLookupError,FileNotFoundError): pass
    (out/'terminal.ansi').write_bytes(raw);(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
    (out/'provenance.json').write_text(json.dumps({'package':'pi-package-skill-lifecycle/vendor/pi-skill-skill-refinement-loop','host':a.host,'baseline':a.baseline,'command':command,'cwd':str(work),'env':env,'scratch':str(scratch),'status':proc.returncode if proc else None,'error':failure,'records':records,'actions':actions,'assertions':assertions,'requestCount':len(requests),'providerAttempts':attempts,'requestBudget':request_budget,'timeBudget':180,'providerErrors':errors,'queueReport':queue_report,'routingRequests':routing_requests,'parentPolicySource':str(a.policy),'parentPolicySha256':hashlib.sha256(a.policy.read_bytes()).hexdigest(),'columns':140,'rows':48,'frames':frames,'ownedProcessesTerminated':cleaned,'ownedProcessSurvivors':survivors,'pluginSymlinks':{str(f):str(f.resolve()) for f in home.rglob('*') if f.is_symlink()},'protectedBefore':before_hash,'protectedAfter':hashes(),'sourceSha256':{str(f.relative_to(package)):hashlib.sha256(f.read_bytes()).hexdigest() for f in package.rglob('*') if f.is_file()}},indent=2)+'\n')
print(json.dumps({'ok':True,'out':str(out),'assertions':assertions}))
