"""Private actual-host fixture. Run through t3-build env -i ... unshare -Urn."""
import argparse, fcntl, hashlib, http.server, json, os, pty, re, select, shutil, signal, struct, subprocess, tempfile, termios, threading, time
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
for n in ('package','out'): p.add_argument('--'+n,type=Path,required=True)
p.add_argument('--host',choices=['omp','pi'],required=True)
p.add_argument('--baseline',action='store_true')
p.add_argument('--policy',type=Path,help='Existing parent lifecycle policy, staged read-only for delivery verification')
a=p.parse_args()
policy=a.policy or a.package.resolve().parents[1]/'references/SKILL-LIFECYCLE-POLICY.md'
if not policy.is_file():p.error(f'Parent lifecycle policy is missing: {policy}. Supply --policy /path/to/SKILL-LIFECYCLE-POLICY.md before running this fixture.')
subprocess.run(['ip','link','set','lo','up'],check=True,timeout=5)
out=a.out.resolve();out.mkdir(parents=True,exist_ok=False);(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch=Path(tempfile.mkdtemp(prefix='skillbank-host-'));home=scratch/'home';agent=home/'agent';work=scratch/'work'
for d in (home,agent,work):d.mkdir(parents=True,exist_ok=True)
package=work/'lifecycle/vendor/skill-bank-manager';shutil.copytree(a.package,package,ignore=shutil.ignore_patterns('node_modules'))
(work/'lifecycle/references').mkdir();shutil.copyfile(policy,work/'lifecycle/references/SKILL-LIFECYCLE-POLICY.md')
modules=work/'node_modules';modules.mkdir();pi_modules=Path(shutil.which('pi')).resolve().parents[2]/'node_modules'
# Existing dependencies are read only; there are no registry or install operations.
(modules/'typebox').symlink_to(pi_modules/'typebox',target_is_directory=True)

def skill(root,name):
 d=root/name;d.mkdir(parents=True);(d/'SKILL.md').write_text(f'---\nname: {name}\ndescription: Use when reviewing TypeScript code quality, linting, formatting, maintainability, complexity, and warning cleanup.\n---\n\n# {name}\n');return d

def test_package(name,names,script):
 d=work/'banks'/name;d.mkdir(parents=True);(d/'package.json').write_text(json.dumps({'name':name,'scripts':{'test':'node fixture.mjs'},'pi':{'skills':['./skills']}}));(d/'fixture.mjs').write_text(script)
 for n in names:skill(d/'skills',n)
 return d
shared=test_package('shared',['alpha','beta'],'import fs from "node:fs"; fs.appendFileSync(process.env.EXEC_EVENTS,JSON.stringify({event:"start",at:Date.now()})+"\\n"); fs.appendFileSync("ran.txt","ran\\n"); console.log("HARMLESS_SHARED_OK"); await new Promise(r=>setTimeout(r,500)); fs.appendFileSync(process.env.EXEC_EVENTS,JSON.stringify({event:"end",at:Date.now()})+"\\n");\n')
failing=test_package('failing',['failure'],'console.error("HARMLESS_EXIT_SEVEN"); process.exit(7);\n')
slow_script='import fs from "node:fs"; fs.writeFileSync("started.txt","started\\n"); console.log("HARMLESS_WAIT_STARTED"); await new Promise(r=>setTimeout(r,60000)); fs.writeFileSync("late.txt","unexpected\\n");\n'
slow=test_package('slow',['slow'],slow_script);cancel=test_package('cancel',['cancel'],slow_script)
skill(agent/'skills','gamma');(agent/'skills'/'alpha').symlink_to(shared/'skills'/'alpha',target_is_directory=True)
skill(home/'.agents'/'skills','delta');skill(work/'.pi'/'skills','epsilon');skill(work/'.agents'/'skills','zeta')
bank_settings={'skills':['!**','+'+str(agent/'skills'/'alpha'/'SKILL.md')],'packages':[{'source':str(shared),'skills':['beta']},str(failing),str(slow),str(cancel)]}
(agent/'settings.json').write_text(json.dumps(bank_settings))
protected=[*agent.rglob('SKILL.md'),*work.glob('banks/**/SKILL.md'),*home.glob('.agents/**/SKILL.md'),*work.glob('.pi/**/SKILL.md'),*work.glob('.agents/**/SKILL.md'),*work.glob('banks/**/package.json'),*work.glob('banks/**/fixture.mjs'),agent/'settings.json']
def hashes():return {str(f):hashlib.sha256(f.read_bytes()).hexdigest() for f in protected}
before_hash=hashes();reports=work/'reports';reports.mkdir();events_path=out/'events.jsonl'
requests=[];routing_requests=[];errors=[];attempts=0;raw=bytearray();actions=[];frames=[];records=[];assertions=[];proc=None;master=None;failure=None;command=[]
common={'includeProject':False}
cases={'AUDIT':[('skillbank_audit',{'outputPath':str(reports/'audit.md')})], 'OVERLAP':[('skillbank_find_overlap',{**common,'outputPath':str(reports/'overlap.md')})], 'PRUNE':[('skillbank_prune_plan',{**common,'outputPath':str(reports/'prune.md')})], 'PLAN':[('skillbank_run_tests',{**common,'skill':'alpha'})], 'RUN':[('skillbank_run_tests',{**common,'skill':'alpha','run':True})], 'BATCH':[('skillbank_run_tests',{**common,'skill':n,'run':True}) for n in ['alpha','beta']], 'FAILURE':[('skillbank_run_tests',{**common,'skill':'failure','run':True})], 'TIMEOUT':[('skillbank_run_tests',{**common,'skill':'slow','run':True,'timeoutMs':1000})], 'CANCEL':[('skillbank_run_tests',{**common,'skill':'cancel','run':True})], 'INVALID':[('skillbank_run_tests',{'run':True,'timeoutMs':1})], 'MISSING':[('skillbank_run_tests',{**common,'skill':'not-installed','run':True})]}
request_budget=36

def text_of(v):return v if isinstance(v,str) else ''.join(p.get('text','') for p in v if p.get('type')=='text')
class Provider(http.server.BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def do_POST(self):
  global attempts
  attempts+=1
  if attempts>request_budget:self.send_error(429,'Fixed request budget exceeded');return
  try:
   body=json.loads(self.rfile.read(int(self.headers['Content-Length'])));user=text_of([m['content'] for m in body['messages'] if m['role']=='user'][-1]);case=user.split('</system-reminder>')[-1].strip().removeprefix('CASE_');
   if user.startswith('Compress into one routing hint'):
    routing_requests.append(body);assert len(routing_requests)<=8,'routing request budget';done=True;delta={'role':'assistant','content':'Audit configured Pi skills and plan maintenance'}
   else:
    assert case in cases,case
    self.respond_case(body,case);return
   self.respond(delta,done)
  except Exception as exc:errors.append(repr(exc));self.send_error(500)
 def respond_case(self,body,case):
   done=body['messages'][-1]['role']=='tool';requests.append({'body':body,'case':case,'done':done,'time':time.time()});(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
   assert all(n in [t['function']['name'] for t in body['tools']] for n in ['skillbank_audit','skillbank_find_overlap','skillbank_prune_plan','skillbank_run_tests'])
   if done:delta={'role':'assistant','content':'SKILLBANK_DONE '+case}
   else:delta={'role':'assistant','tool_calls':[{'index':i,'id':f'call-{len(requests)}-{i}','type':'function','function':{'name':n,'arguments':json.dumps({**params,**({'i':'Verify private synthetic bank'} if a.host=='omp' else {})})}} for i,(n,params) in enumerate(cases[case])]}
   self.respond(delta,done)
 def respond(self,delta,done):
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
   for d,f in [(delta,None),({},'stop' if done else 'tool_calls')]:
    chunk={'id':'fixture','object':'chat.completion.chunk','created':1,'model':'fixture','choices':[{'index':0,'delta':d,'finish_reason':f}]};self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
   self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider);threading.Thread(target=server.serve_forever,daemon=True).start()
model={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'synthetic','api':'openai-completions','models':[{'id':'fixture','name':'Private Skill Bank fixture','reasoning':False,'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':4096}]}}}
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'enabledProviders':['fixture'],'composer':{'predictions':False},'compaction':{'enabled':False},'retry':{'enabled':False,'maxRetries':0},'startup':{'checkUpdate':False},'update':{'auto':False},'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False,'telemetry':{'otlpExportEnabled':False}}
(agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps(model))
if a.host=='pi':
 # A distinct host settings directory keeps the configured bank settings independent.
 hostagent=home/'host-agent';hostagent.mkdir();(hostagent/'models.json').write_text(json.dumps(model));settings['packages']=[str(package)];(hostagent/'settings.json').write_text(json.dumps(settings))
else:(agent/'config.yml').write_text(json.dumps(settings));hostagent=agent
observer=work/'observer.ts';observer.write_text(('import { getActiveSkills as getSkills } from "@oh-my-pi/pi-coding-agent";\n' if a.host=='omp' else 'const getSkills=()=>[];\n')+'''import fs from "node:fs";
const log=(event,data)=>fs.appendFileSync(process.env.EVENTS,JSON.stringify({event,data,at:Date.now()})+"\\n");
export default function(api){
 api.on("session_start",(_e,ctx)=>{log("start",{tools:api.getAllTools(),commands:api.getCommands(),skills:[]});api.setActiveTools(['read','skillbank_audit','skillbank_find_overlap','skillbank_prune_plan','skillbank_run_tests']);
 // Pi uses PI_CODING_AGENT_DIR to load its session, then the extension deliberately audits the separately selected bank.
 process.env.PI_CODING_AGENT_DIR=process.env.BANK_AGENT;
 ctx.ui.notify("SKILLBANK_FIXTURE_READY","info");});
 api.registerCommand("fixture-state",{description:"Read private session entries",handler:(_a,ctx)=>{log("state",ctx.sessionManager.getBranch());ctx.ui.notify("STATE_READY","info")}});
 api.on("tool_result",e=>log("tool_result",e));api.on("agent_end",e=>log("agent_end",e));
 api.registerCommand("fixture-skills",{description:"Inspect admitted synthetic skill metadata",handler:(_a,ctx)=>{log("skills",getSkills());ctx.ui.notify("SKILLS_READY","info")}});
 api.registerCommand("fixture-exit",{description:"Exit private fixture",handler:(_a,ctx)=>ctx.shutdown()});
}
''')
env={k:v for k,v in os.environ.items() if k in ['PATH','TMPDIR','PYTHONDONTWRITEBYTECODE','LANG','TZ','DO_NOT_TRACK']};env.update(HOME=str(home),XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),PI_CODING_AGENT_DIR=str(hostagent),BANK_AGENT=str(agent),TERM='xterm-256color',COLORTERM='truecolor',OMP_SKIP_SETUP='1',PI_SKIP_VERSION_CHECK='1',PI_AI_CODEX_CLIENT_VERSION='0.169.0',EVENTS=str(events_path),EXEC_EVENTS=str(out/'exec-events.jsonl'),npm_config_cache=str(home/'npm-cache'),npm_config_update_notifier='false',npm_config_audit='false',npm_config_fund='false')
start=time.monotonic()
def run(cmd):
 r=subprocess.run(list(map(str,cmd)),cwd=work,env=env,capture_output=True,text=True,timeout=25);records.append({'command':list(map(str,cmd)),'cwd':str(work),'env':env,'status':r.returncode,'stdout':r.stdout,'stderr':r.stderr});assert r.returncode==0,r.stderr;return r

def intervals():return [json.loads(l) for l in (out/'exec-events.jsonl').read_text().splitlines()] if (out/'exec-events.jsonl').exists() else []
def events():return [json.loads(l) for l in events_path.read_text().splitlines()] if events_path.exists() else []
def drain(seconds=.15):
 deadline=time.monotonic()+seconds
 while time.monotonic()<deadline:
  if time.monotonic()-start>210:raise TimeoutError('210s total host deadline')
  ready,_,_=select.select([master],[],[],min(.1,max(0,deadline-time.monotonic())))
  if ready:
   try:data=os.read(master,65536)
   except OSError:return
   if not data:return
   raw.extend(data)
   if b'\x1b[6n' in data:os.write(master,b'\x1b[1;1R')
def wait(predicate,label,seconds=25):
 deadline=time.monotonic()+seconds
 while not predicate():
  if proc.poll() is not None or time.monotonic()>deadline:raise TimeoutError(label)
  drain()
 drain(.3)
def send(text):actions.append({'seconds':time.monotonic()-start,'send':text});os.write(master,text.encode());drain(.2)
def frame(name):(out/(name+'.ansi')).write_bytes(raw);frames.append({'raw':name+'.ansi','png':name+'.png'})
def result(name):return [e['data'] for e in events() if e['event']=='tool_result' and e['data']['toolName']==name][-1]
def turn(case):
 before=len([e for e in events() if e['event']=='agent_end']);n=len(requests);send('CASE_'+case+'\r');wait(lambda:len([e for e in events() if e['event']=='agent_end'])>before,case)
 batch=requests[n:];assert len(batch)==2,(case,len(batch));return [m for m in batch[-1]['body']['messages'] if m['role']=='tool'][-len(cases[case]):]
def cmd(text,kind):
 send(text+'\r');drain(.5);before=len(events());send('/fixture-state\r');wait(lambda:any(e['event']=='state' for e in events()[before:]),text)
 state=[e['data'] for e in events()[before:] if e['event']=='state'][-1];messages=[e for e in state if e.get('type')=='custom_message'];assert messages,text;m=messages[-1];assert m['customType']==kind,m;return m
try:
 run([shutil.which(a.host),'--version'])
 if a.host=='omp':run([shutil.which('omp'),'plugin','link',package]);run([shutil.which('omp'),'plugin','list'])
 command=[shutil.which(a.host),'--no-context-files','--model','fixture/fixture','--thinking','off','--tools','read,skillbank_audit,skillbank_find_overlap,skillbank_prune_plan,skillbank_run_tests','-e',str(observer)]
 if a.host=='omp':command+=['--offline','--no-lsp','--no-title','--no-rules','--motion','none']
 master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',48,140,0,0));proc=subprocess.Popen(command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
 if a.host=='pi':
  wait(lambda:b'Trust project folder?' in raw or any(e['event']=='start' for e in events()),'private fixture trust prompt')
  if not any(e['event']=='start' for e in events()):send('\r')
 wait(lambda:any(e['event']=='start' for e in events()),'startup')
 registered=[e['data'] for e in events() if e['event']=='start'][0]
 for n in ['skillbank-audit','skillbank-overlap','skillbank-prune-plan']:assert n in [c['name'] for c in registered['commands']],n
 if a.baseline:
  turn('BATCH');balance=0
  for e in intervals():
   if e['event']=='start':balance+=1;assert balance==1,'Original native tool batch overlaps package executions'
   if e['event']=='end':balance-=1
  raise AssertionError('Baseline unexpectedly passed native batch regression')
 assert 'Wrote read-only' in text_of(turn('AUDIT')[0]['content'])
 audit=result('skillbank_audit')['details'];expected={'alpha':True,'beta':True,'gamma':False,'delta':False,'epsilon':False,'zeta':False,'failure':True,'slow':True,'cancel':True}
 assert {r['name']:r['enabled'] for r in audit['records']}==expected,audit['records'];assert audit['summary']['total']==9 and audit['summary']['enabled']==5
 by_name={r['name']:r for r in audit['records']};assert by_name['alpha']['realSkillPath']==str(shared/'skills/alpha/SKILL.md');assert by_name['alpha']['isTopLevelSymlink'] is True;assert str(agent/'skills/alpha/SKILL.md') in by_name['alpha']['pathAliases'];assert by_name['gamma']['skillPath']==str(agent/'skills/gamma/SKILL.md');assert by_name['epsilon']['skillPath']==str(work/'.pi/skills/epsilon/SKILL.md')
 assert audit['outputPath']==str(reports/'audit.md');assert (reports/'audit.md').read_text().startswith('# Pi Skill Bank Audit\n')
 assert 'alpha' in text_of(turn('OVERLAP')[0]['content']);overlap=result('skillbank_find_overlap')['details'];assert any(set(['alpha','beta'])<=set(g['skills']) for g in overlap['overlapGroups'])
 turn('PRUNE');assert (reports/'prune.md').exists();assert hashes()==before_hash
 turn('PLAN');plan=result('skillbank_run_tests')['details'];assert plan['run'] is False;assert len(plan['plan'])==1;assert plan['plan'][0]['cwd']==str(shared);assert plan['plan'][0]['command']=='npm';assert plan['plan'][0]['args']==['test'];assert not (shared/'ran.txt').exists();assert not intervals();assertions.append('Independent nine-name enabled/path oracle, overlap, prune and default plan; all protected bytes unchanged; no process launched')
 frame('01-readonly-plan')
 assert 'HARMLESS_SHARED_OK' in text_of(turn('RUN')[0]['content']);r=result('skillbank_run_tests')['details']['results'][0]['result'];assert r['code']==0 and r['killed'] is False and isinstance(r['stdout'],str) and isinstance(r['stderr'],str);assert (shared/'ran.txt').read_text()=='ran\n'
 turn('BATCH');assert (shared/'ran.txt').read_text()=='ran\n'*3
 if a.host=='omp':
  balance=0
  for e in intervals():
   if e['event']=='start':balance+=1;assert balance==1,'native test calls overlap'
   if e['event']=='end':balance-=1
  assert balance==0 and len(intervals())==6;assertions.append('Provider-dispatched native batch runs actual harmless npm tests exclusively')
 assert 'Exit: 7' in text_of(turn('FAILURE')[0]['content']);r=result('skillbank_run_tests')['details']['results'][0]['result'];assert r['code']==7 and r['killed'] is False;assert 'HARMLESS_EXIT_SEVEN' in r['stderr'];frame('02-failure-result')
 t=time.monotonic();assert '(killed)' in text_of(turn('TIMEOUT')[0]['content']);elapsed=time.monotonic()-t;r=result('skillbank_run_tests')['details']['results'][0]['result'];assert r['code']!=0 and r['killed'] is True;assert elapsed<12;assert (slow/'started.txt').read_text()=='started\n';assert not (slow/'late.txt').exists();frame('03-timeout-result')
 assert 'timeoutMs' in text_of(turn('INVALID')[0]['content']);assert 'Validation failed' in text_of([m for m in requests[-1]['body']['messages'] if m['role']=='tool'][-1]['content']);frame('04-invalid-refusal')
 before_exec=len(intervals());turn('MISSING');assert result('skillbank_run_tests')['details']=={'run':True,'results':[]};assert len(intervals())==before_exec
 # Cancel an actual selected tool while the harmless subprocess is waiting, then recover.
 before_end=len([e for e in events() if e['event']=='agent_end']);send('CASE_CANCEL\r');wait(lambda:(cancel/'started.txt').exists(),'cancel subprocess start');send('\x1b');wait(lambda:len([e for e in events() if e['event']=='agent_end'])>before_end,'cancel settlement');assert not (cancel/'late.txt').exists();last=result('skillbank_run_tests');assert last['details']['results'][0]['result']['killed'] is True and last['details']['results'][0]['result']['code']!=0,last;frame('05-cancelled-test')
 turn('PLAN');assertions.append('Actual host exec success/nonzero/timeout/cancellation fields, schema refusal and empty selection; recovered plan runs nothing')
 m=cmd('/skillbank-audit '+str(reports/'command.md'),'skillbank-audit');assert m['details']['outputPath']==str(reports/'command.md');assert m['details']['summary']['total']==9
 assert 'alpha' in cmd('/skillbank-overlap','skillbank-overlap')['content'];assert 'plan' in cmd('/skillbank-prune-plan','skillbank-prune-plan')['content'].lower();frame('06-native-commands')
 # Read the linked host-reported skill and its unchanged parent reference through actual tool dispatch.
 reported=package/'skills/skill-bank-manager/SKILL.md'
 if a.host=='omp':
  n=len(events());send('/fixture-skills\r');wait(lambda:any(e['event']=='skills' for e in events()[n:]),'native skill inventory');catalog=[e['data'] for e in events() if e['event']=='skills'][-1];(out/'catalog.json').write_text(json.dumps(catalog,indent=2)+'\n');target=[s for s in catalog if s['name']=='skill-bank-manager'];assert len(target)==1,target;reported=Path(target[0]['filePath']);assert reported.read_bytes()==(package/'skills/skill-bank-manager/SKILL.md').read_bytes()
 cases['READ_SKILL']=[('read',{'path':str(reported)})]
 delivered=text_of(turn('READ_SKILL')[0]['content']);expected_skill=reported.read_text();assert expected_skill.strip() in delivered,delivered
 (out/'reported-skill.md').write_bytes(reported.read_bytes())
 reference=reported.parent/'../../../../references/SKILL-LIFECYCLE-POLICY.md'
 assert reference.read_bytes()==policy.read_bytes();cases['READ_POLICY']=[('read',{'path':str(reference)})]
 delivered=text_of(turn('READ_POLICY')[0]['content']);assert policy.read_text().strip() in delivered,delivered
 (out/'delivered-policy.md').write_bytes(policy.read_bytes());assertions.append('Complete unchanged skill and parent policy read through provider-dispatched tools using native-reported symlink paths; parent policy staged separately, not supplied by vendor archive')
 cli_path=reported.parent/'../../scripts/skillbank-audit.ts';assert cli_path.read_bytes()==(package/'scripts/skillbank-audit.ts').read_bytes()
 cli_env=env.copy();cli_env['PI_CODING_AGENT_DIR']=str(agent)
 cli_command=[shutil.which('bun'),str(cli_path),str(reports/'cli.md')]
 cli=subprocess.run(cli_command,cwd=work,env=cli_env,capture_output=True,text=True,timeout=20);records.append({'command':cli_command,'env':cli_env,'cwd':str(work),'status':cli.returncode,'stdout':cli.stdout,'stderr':cli.stderr});assert cli.returncode==0;assert '5/9 enabled' in cli.stdout
 assert hashes()==before_hash;assertions.append('Three actual slash commands and shipped CLI through reported path: expected 5/9; skill/package/settings bytes unchanged')
 shutil.copytree(reports,out/'persisted-reports');(out/'protected-before.json').write_text(json.dumps(before_hash,indent=2)+'\n');(out/'protected-after.json').write_text(json.dumps(hashes(),indent=2)+'\n')
 send('/fixture-exit\r');proc.wait(timeout=12);drain();assert proc.returncode==0;assert not errors,errors
except Exception as exc:
 failure=repr(exc)
 if master is not None:frame('failed-state')
 raise
finally:
 if proc and proc.poll() is None:
  os.killpg(proc.pid,signal.SIGTERM)
  try:proc.wait(timeout=4)
  except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=4)
 if master is not None:os.close(master)
 server.shutdown();server.server_close()
 cleaned=[]
 for path in Path('/proc').iterdir():
  if not path.name.isdigit() or int(path.name)==os.getpid():continue
  try:
   if ('HOME='+str(home)).encode() in (path/'environ').read_bytes().split(b'\0'):os.kill(int(path.name),signal.SIGTERM);cleaned.append(int(path.name))
  except (PermissionError,ProcessLookupError,FileNotFoundError):pass
 time.sleep(.15);survivors=[]
 for path in Path('/proc').iterdir():
  if not path.name.isdigit() or int(path.name)==os.getpid():continue
  try:
   if ('HOME='+str(home)).encode() in (path/'environ').read_bytes().split(b'\0'):survivors.append(int(path.name))
  except (PermissionError,ProcessLookupError,FileNotFoundError):pass
 (out/'terminal.ansi').write_bytes(raw);(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
 (out/'provenance.json').write_text(json.dumps({'package':'pi-package-skill-lifecycle/vendor/pi-skill-skill-bank-manager','host':a.host,'baseline':a.baseline,'command':command,'cwd':str(work),'env':env,'scratch':str(scratch),'status':proc.returncode if proc else None,'error':failure,'records':records,'actions':actions,'assertions':assertions,'requestCount':len(requests),'providerAttempts':attempts,'requestBudget':request_budget,'timeBudget':210,'providerErrors':errors,'routingRequests':routing_requests,'parentPolicySource':str(policy),'parentPolicySha256':hashlib.sha256(policy.read_bytes()).hexdigest() if policy.exists() else None,'columns':140,'rows':48,'frames':frames,'ownedProcessesTerminated':cleaned,'ownedProcessSurvivors':survivors,'pluginSymlinks':{str(p):str(p.resolve()) for p in home.rglob('*') if p.is_symlink()},'protectedBefore':before_hash,'protectedAfter':hashes(),'sourceSha256':{str(p.relative_to(package)):hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file()}},indent=2)+'\n')
print(json.dumps({'ok':True,'out':str(out),'assertions':assertions}))
