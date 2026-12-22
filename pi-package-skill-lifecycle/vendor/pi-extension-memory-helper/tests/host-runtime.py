"""Actual synthetic Pi/OMP workflow. Invoke through a resource limiter, env -i and unshare -Urn."""
import argparse, fcntl, hashlib, http.server, json, os, pty, select, shutil, signal, struct, subprocess, tempfile, termios, threading, time
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
for name in ('package','utils','out'): p.add_argument('--'+name,type=Path,required=True)
p.add_argument('--host',choices=['omp','pi'],required=True)
p.add_argument('--baseline',action='store_true')
a=p.parse_args();subprocess.run(['ip','link','set','lo','up'],check=True,timeout=5);out=a.out.resolve();out.mkdir(parents=True,exist_ok=False)
(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch=Path(tempfile.mkdtemp(prefix='memory-helper-host-'));home=scratch/'home';agent=home/'agent';work=scratch/'work'
for d in (home,agent,work): d.mkdir(parents=True,exist_ok=True)
package=work/'memory-helper';shutil.copytree(a.package,package,ignore=shutil.ignore_patterns('node_modules'))
shutil.copytree(a.utils,work/'pi-utils',ignore=shutil.ignore_patterns('node_modules'))
modules=work/'node_modules';(modules/'@firstpick').mkdir(parents=True);(modules/'@firstpick/pi-utils').symlink_to(work/'pi-utils',target_is_directory=True)
attempts=0;requests=[];errors=[];actions=[];frames=[];assertions=[];raw=bytearray();proc=None;master=None;failure=None;command=[];records=[]
names=['remember_note','memory_search','skill_memory_add','skill_memory_read','skill_memory_search','skill_memory_list']
cases={'DAILY':[('remember_note',{'note':'daily amber fixture'})], 'DAILY_SEARCH':[('memory_search',{'query':'amber','limit':1})],
 'PAIR':[('skill_memory_add',{'skill':'/skill:Repo_Explorer','note':'first amber','kind':'Observation'}),('skill_memory_add',{'skill':'repo-explorer','note':'second amber'})],
 'READ':[('skill_memory_read',{'skill':'@Repo_Explorer'})], 'SEARCH':[('skill_memory_search',{'query':'amber','limit':1})],
 'LIST':[('skill_memory_list',{'limit':1})], 'SENSITIVE':[('skill_memory_add',{'skill':'repo-explorer','note':'password=fixture123456'})],
 'OVERRIDE':[('skill_memory_add',{'skill':'repo-explorer','note':'password=fixture123456','allowSensitive':True})],
 'PATH':[('skill_memory_read',{'skill':'../escape'})], 'EMPTY':[('skill_memory_search',{'query':' '})],
 'INVALID':[('skill_memory_read',{})], 'BOUND':[('skill_memory_read',{'skill':'long','maxChars':1000})]}
if a.host=='pi':
 cases['SECOND']=[cases['PAIR'].pop()]
request_budget=26 if a.host=='pi' else 24
def text_of(v): return v if isinstance(v,str) else ''.join(p.get('text','') for p in v if p.get('type')=='text')
class Provider(http.server.BaseHTTPRequestHandler):
 def log_message(self,*_): pass
 def do_POST(self):
  global attempts
  attempts+=1
  if attempts>request_budget: self.send_error(429,'Fixed request budget exceeded');return
  try:
   size=int(self.headers['Content-Length']);assert 0<size<2_000_000
   body=json.loads(self.rfile.read(size));user=text_of([m['content'] for m in body['messages'] if m['role']=='user'][-1]);case=user.split('</system-reminder>')[-1].strip().removeprefix('CASE_')
   assert case in cases,case
   done=body['messages'][-1]['role']=='tool';requests.append({'body':body,'case':case,'done':done,'time':time.time()});(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
   assert len(requests)<=request_budget,'fixed request budget'
   assert all(n in [t['function']['name'] for t in body['tools']] for n in names)
   if done: delta={'role':'assistant','content':'MEMORY_DONE '+case}
   else: delta={'role':'assistant','tool_calls':[{'index':i,'id':f'call-{len(requests)}-{i}','type':'function','function':{'name':name,'arguments':json.dumps({**params,**({'i':'Verify synthetic local memory'} if a.host=='omp' else {})})}} for i,(name,params) in enumerate(cases[case])]}
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
   for d,f in [(delta,None),({},'stop' if done else 'tool_calls')]:
    chunk={'id':'fixture','object':'chat.completion.chunk','created':1,'model':'fixture','choices':[{'index':0,'delta':d,'finish_reason':f}]};self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
   self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
  except Exception as exc: errors.append(repr(exc));self.send_error(500)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider);threading.Thread(target=server.serve_forever,daemon=True).start()
model={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'synthetic','api':'openai-completions','models':[{'id':'fixture','name':'Private memory fixture','reasoning':False,'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':4096}]}}}
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'enabledProviders':['fixture'],'composer':{'predictions':False},'compaction':{'enabled':False},'retry':{'enabled':False,'maxRetries':0},'startup':{'checkUpdate':False},'update':{'auto':False},'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False,'telemetry':{'otlpExportEnabled':False}}
(agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps(model))
if a.host=='pi': settings['packages']=[str(package)]
(agent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
observer=work/'observer.ts';observer.write_text('''import fs from "node:fs/promises";
import {appendFileSync} from "node:fs";
const log=(event,data)=>appendFileSync(process.env.EVENTS,JSON.stringify({event,data,at:Date.now()})+"\\n");
const original=fs.appendFile.bind(fs);
fs.appendFile=async(file,data,...rest)=>{
 if(String(file).startsWith(process.env.PI_CODING_AGENT_DIR+"/memory/")) {
  log("write_start",{file:String(file),data:String(data)});
  await new Promise(r=>setTimeout(r,100));
  await original(file,data,...rest);log("write_end",{file:String(file)});return;
 }
 return original(file,data,...rest);
};
export default function(api){
 api.on("session_start",(_e,ctx)=>{
  log("start",{tools:api.getAllTools(),commands:api.getCommands()});api.setActiveTools(['remember_note','memory_search','skill_memory_add','skill_memory_read','skill_memory_search','skill_memory_list']);
  const notify=ctx.ui.notify.bind(ctx.ui);ctx.ui.notify=(text,level)=>{log("notice",{text,level});notify(text,level)};
  ctx.ui.notify("MEMORY_FIXTURE_READY","info");
 });
 api.registerCommand("fixture-state",{description:"Inspect synthetic branch",handler:(_a,ctx)=>{log("state",ctx.sessionManager.getBranch());ctx.ui.notify("MEMORY_STATE_READY","info")}});
 api.on("tool_result",e=>log("tool_result",e));api.on("agent_end",e=>log("agent_end",e));
 api.registerCommand("fixture-exit",{description:"Exit private memory fixture",handler:(_a,ctx)=>ctx.shutdown()});
}
''')
env={k:v for k,v in os.environ.items() if k in ['PATH','TMPDIR','PYTHONDONTWRITEBYTECODE','LANG','TZ','DO_NOT_TRACK']};env.update(HOME=str(home),XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),PI_CODING_AGENT_DIR=str(agent),PI_MEMORY_HELPER_TIMEZONE='UTC',TERM='xterm-256color',COLORTERM='truecolor',OMP_SKIP_SETUP='1',PI_SKIP_VERSION_CHECK='1',PI_AI_CODEX_CLIENT_VERSION='0.169.0',EVENTS=str(out/'events.jsonl'))
start=time.monotonic()
def run(cmd):
 r=subprocess.run(list(map(str,cmd)),cwd=work,env=env,capture_output=True,text=True,timeout=25);records.append({'command':list(map(str,cmd)),'cwd':str(work),'env':env,'status':r.returncode,'stdout':r.stdout,'stderr':r.stderr});assert r.returncode==0,r.stderr;return r

def events(): return [json.loads(l) for l in (out/'events.jsonl').read_text().splitlines()] if (out/'events.jsonl').exists() else []
def drain(seconds=.15):
 deadline=time.monotonic()+seconds
 while time.monotonic()<deadline:
  if time.monotonic()-start>160: raise TimeoutError('160s total host deadline')
  ready,_,_=select.select([master],[],[],min(.1,max(0,deadline-time.monotonic())))
  if ready:
   try: data=os.read(master,65536)
   except OSError: return
   if not data:return
   raw.extend(data)
   if b'\x1b[6n' in data: os.write(master,b'\x1b[1;1R')
def wait(predicate,label):
 deadline=time.monotonic()+20
 while not predicate():
  if proc.poll() is not None or time.monotonic()>deadline:raise TimeoutError(label)
  drain()
 drain(.3)
def send(text): actions.append({'seconds':time.monotonic()-start,'send':text});os.write(master,text.encode());drain(.2)
def cmd(text,notice):
 before=len(events());send(text+'\r');wait(lambda:any(e['event']=='notice' and notice in e['data']['text'] for e in events()[before:]),text)
def frame(name): (out/(name+'.ansi')).write_bytes(raw);frames.append({'raw':name+'.ansi','png':name+'.png'})
def details(name): return [e['data'].get('details',{}) for e in events() if e['event']=='tool_result' and e['data']['toolName']==name][-1]
def turn(case):
 before=len([e for e in events() if e['event']=='agent_end']);n=len(requests);send('CASE_'+case+'\r');wait(lambda:len([e for e in events() if e['event']=='agent_end'])>before,case)
 batch=requests[n:];assert len(batch)==2,(case,len(batch));return [m for m in batch[-1]['body']['messages'] if m['role']=='tool'][-len(cases[case]):]
try:
 run([shutil.which(a.host),'--version'])
 if a.host=='omp':
  run([shutil.which('omp'),'plugin','link',package]);run([shutil.which('omp'),'plugin','list'])
 command=[shutil.which(a.host),'--no-skills','--no-context-files','--model','fixture/fixture','--thinking','off','--tools',','.join(names),'-e',str(observer)]
 if a.host=='omp': command+=['--offline','--no-lsp','--no-title','--no-rules','--motion','none']
 master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',48,140,0,0));proc=subprocess.Popen(command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
 wait(lambda:any(e['event']=='start' for e in events()),'startup')
 registered=[e['data'] for e in events() if e['event']=='start'][0];assert all(n in [t['name'] for t in registered['tools']] for n in names)
 for name in ['remember','memory-search','skill-memory-add','skill-memory-read','skill-memory-search','skill-memory-list','memory-helper-status']:assert name in [c['name'] for c in registered['commands']],name
 cmd('/memory-helper-status','timezone=UTC')
 pair=turn('PAIR');
 if a.host=='pi': pair+=turn('SECOND')
 file=agent/'memory/skills/repo-explorer.md';actual=file.read_text()
  # Timestamp comes from the persisted record, never from formatting helpers.
 stamps=__import__('re').findall(r'^## (.+)$',actual,__import__('re').M);assert len(stamps)==2,actual
 header='# Skill Memory: repo-explorer\n\nPersonal, local-only memory for this Pi skill.\nDo not store secrets, credentials, API keys, or portable package instructions here.\n'
 expected=header+f'\n## {stamps[0]}\n- Observation: first amber\n\n## {stamps[1]}\n- Note: second amber\n'
 assert actual==expected,{'expected':expected,'actual':actual};assertions.append('Repeated tool appends have one header, exact ordered entries and preserve earlier bytes')
 if a.host=='omp':
  balance=0
  for e in events():
   if e['event']=='write_start':balance+=1;assert balance==1,'overlapping native writes'
   if e['event']=='write_end':balance-=1
  assert balance==0;assertions.append('Actual provider-dispatched two-call native batch has non-overlapping delayed append intervals')
 if a.baseline: raise AssertionError('Baseline unexpectedly passed changed scheduling regression')
 assert expected in text_of(turn('READ')[0]['content']);assert details('skill_memory_read')['content']==expected
 (agent/'memory/skills/zeta.md').write_text('# Zeta fixture\n- amber spare\n')
 assert 'first amber' in text_of(turn('SEARCH')[0]['content']);assert details('skill_memory_search')['count']==len(details('skill_memory_search')['results'])==1
 assert 'repo-explorer' in text_of(turn('LIST')[0]['content']);listing=details('skill_memory_list');assert listing['count']==len(listing['entries'])==1;assert listing['entries'][0]['entries']==2;assert listing['entries'][0]['bytes']==len(expected.encode())
 frame('01-skill-roundtrip');send('\x0f');drain(.3)
 denied=turn('SENSITIVE');assert 'Refusing to store likely sensitive content' in text_of(denied[0]['content']);assert file.read_text()==expected;frame('02-sensitive-refusal')
 assert 'Saved skill memory' in text_of(turn('OVERRIDE')[0]['content']);after=file.read_text();assert after.startswith(expected);stamp=__import__('re').findall(r'^## (.+)$',after,__import__('re').M)[-1];expected+=f'\n## {stamp}\n- Note: password=fixture123456\n';assert after==expected
 for case,needle in [('PATH','not a path'),('EMPTY','non-empty'),('INVALID','skill')]:
  invalid=text_of(turn(case)[0]['content']);assert needle in invalid
  if case=='INVALID':assert invalid.startswith('Validation failed for tool') and 'missing' in invalid.lower(),invalid
 frame('03-invalid-path')
 long=agent/'memory/skills/long.md';long.write_text('START\n'+'amber needle\n'*200+'END\n');bounded=text_of(turn('BOUND')[0]['content']);assert '[Truncated to last 1000 characters]\n'+long.read_text()[-1000:] in bounded;assert details('skill_memory_read')['content']=='[Truncated to last 1000 characters]\n'+long.read_text()[-1000:];assert details('skill_memory_read')['truncated'] is True
 assert 'Saved note' in text_of(turn('DAILY')[0]['content']);assert 'daily amber fixture' in text_of(turn('DAILY_SEARCH')[0]['content'])
 daily=list((agent/'memory').glob('*.md'));assert len(daily)==1;daily_before=daily[0].read_text();assert __import__('re').fullmatch(r'\n## \d\d:\d\d — Note\n- daily amber fixture\n',daily_before)
 cmd('/remember command amber','Saved note');assert daily[0].read_text().startswith(daily_before);assert __import__('re').fullmatch(r'\n## \d\d:\d\d — Note\n- command amber\n',daily[0].read_text()[len(daily_before):])
 cmd('/skill-memory-add command-skill :: command amber','Saved skill memory')
 for text,kind in [('/memory-search amber','memory-search-result'),('/skill-memory-read repo-explorer','skill-memory-read-result'),('/skill-memory-search amber','skill-memory-search-result'),('/skill-memory-list','skill-memory-list-result')]:
  send(text+'\r');drain(.5);cmd('/fixture-state','MEMORY_STATE_READY');state=[e['data'] for e in events() if e['event']=='state'][-1];messages=[e for e in state if e.get('type')=='custom_message'];assert messages,text;message=messages[-1];assert message['customType']==kind,message;assert 'amber' in str(message) or 'repo-explorer' in str(message),message
 cmd('/skill-memory-add ../escape :: no','not a path');cmd('/skill-memory-add command-skill :: password=fixture123456','Refusing')
 assert not (agent/'memory/escape.md').exists();command_file=agent/'memory/skills/command-skill.md';command_text=command_file.read_text();stamp=__import__('re').findall(r'^## (.+)$',command_text,__import__('re').M);assert len(stamp)==1;assert command_text==header.replace('repo-explorer','command-skill')+f'\n## {stamp[0]}\n- Note: command amber\n';assert file.read_text()==expected
 assertions.append('All six actual tools and seven commands; read/search/list round trips, bounds, sensitive refusal/explicit override, schema and path errors')
 shutil.copytree(agent/'memory',out/'persisted-memory');(out/'expected-repo-explorer.md').write_text(expected)
 send('/fixture-exit\r')
 proc.wait(timeout=12);drain();assert proc.returncode==0,proc.returncode;assert len(requests)==request_budget;assert not errors,errors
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
 if (agent/'memory').exists() and not (out/'persisted-memory').exists():shutil.copytree(agent/'memory',out/'persisted-memory')
 time.sleep(.15)
 survivors=[]
 for path in Path('/proc').iterdir():
  if not path.name.isdigit() or int(path.name)==os.getpid():continue
  try:
   if ('HOME='+str(home)).encode() in (path/'environ').read_bytes().split(b'\0'):survivors.append(int(path.name))
  except (PermissionError,ProcessLookupError,FileNotFoundError):pass
 (out/'terminal.ansi').write_bytes(raw);(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
 (out/'provenance.json').write_text(json.dumps({'package':'pi-package-skill-lifecycle/vendor/pi-extension-memory-helper','host':a.host,'baseline':a.baseline,'command':command,'cwd':str(work),'env':env,'scratch':str(scratch),'status':proc.returncode if proc else None,'error':failure,'records':records,'actions':actions,'assertions':assertions,'requestCount':len(requests),'providerAttempts':attempts,'ownedProcessSurvivors':survivors,'pluginSymlinks':{str(p):str(p.resolve()) for p in home.rglob('*') if p.is_symlink()},'requestBudget':request_budget,'timeBudget':160,'providerErrors':errors,'columns':140,'rows':48,'frames':frames,'ownedProcessesTerminated':cleaned,'sourceSha256':{str(p.relative_to(package)):hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file()}},indent=2)+'\n')
print(json.dumps({'ok':True,'out':str(out),'assertions':assertions}))
