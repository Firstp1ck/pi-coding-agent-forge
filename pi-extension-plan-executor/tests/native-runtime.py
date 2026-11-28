"""Actual bounded Pi/OMP PTY loops. Launch through t3-build, private env, unshare -Urn."""
import argparse,fcntl,hashlib,http.server,json,os,pty,select,shutil,signal,struct,subprocess,tempfile,termios,threading,time
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--out',type=Path,required=True);p.add_argument('--package',type=Path,required=True);p.add_argument('--host',choices=['pi','omp'],required=True)
p.add_argument('--linked',action='store_true')
p.add_argument('--case',choices=['complete','limit','stop','escape','clear','tree','switch','shutdown','selection','refusal','tool','latest','topic'],required=True)
a=p.parse_args();root=Path(__file__).resolve().parents[2];out=a.out.resolve();out.mkdir(parents=True,exist_ok=False)
(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch=Path(tempfile.mkdtemp(prefix='plan-host-'));home=scratch/'home';agent=scratch/'agent';work=scratch/'work'
for d in [home,agent,work]:d.mkdir()
package=work/'plan-executor';shutil.copytree(a.package,package,ignore=shutil.ignore_patterns('node_modules','__pycache__'))
shutil.copytree(root/'pi-utils',work/'utils',ignore=shutil.ignore_patterns('node_modules'))
modules=work/'node_modules';(modules/'@firstpick').mkdir(parents=True);(modules/'@firstpick/pi-utils').symlink_to(work/'utils')
# The graph is private. Existing dependency targets are read-only inputs.
for d in Path('/home/firstpick/npm-packages/node_modules').iterdir():
 if d.name!='@firstpick':(modules/d.name).symlink_to(d)
plan=work/'PLAN.md';marker=work/'.plan-executor-complete'
initial='# Disposable checklist\r\n- [ ] Inspect synthetic counter\r\n- [ ] Verify fixed value 2\r\n'
progress='# Disposable checklist\r\n- [x] Inspect synthetic counter\r\n- [ ] Verify fixed value 2\r\n'
final='# Disposable checklist\r\n- [x] Inspect synthetic counter\r\n- [x] Verify fixed value 2\r\n'
plan.write_bytes(initial.encode());archive=agent/'docs'/'fixture-topic';archive.mkdir(parents=True);(archive/'PLAN.md').write_bytes(initial.encode())
if a.case in ['latest','topic']:
 if a.case=='latest':plan.unlink()
 plan=archive/'PLAN.md';marker=archive/'.plan-executor-complete'
requests=[];errors=[];actions=[];frames=[];raw=bytearray();gate=threading.Event();process=None;master=None
budget={'complete':4,'limit':4,'stop':1,'escape':1,'clear':1,'tree':2,'switch':2,'shutdown':1,'selection':0,'refusal':0,'tool':6,'latest':6,'topic':4}[a.case]
native_boundary=a.host=='omp' and a.case in ['clear','tree','switch']
if native_boundary:budget=1
def response(n):
 if a.case in ['tool','latest']:
  return [('start_plan_executor',{'confirmAutonomousExecution':True,'maxIdleTurns':1}),'Synthetic executor start acknowledged.',('fixture_check',{'step':1}),'Synthetic first step recorded.',('fixture_check',{'step':2}),'Synthetic checklist verified.'][n-1]
 if a.case in ['complete','topic']:
  return [('fixture_check',{'step':1}),'Synthetic first step recorded.',('fixture_check',{'step':2}),'Synthetic checklist verified.'][n-1]
 return 'Synthetic response; no plan changes.'
class Provider(http.server.BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def do_POST(self):
  try:
   length=int(self.headers['Content-Length']);assert 0<length<2000000
   body=json.loads(self.rfile.read(length));requests.append(body);(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
   n=len(requests);assert n<=budget,'FIXED REQUEST BUDGET EXCEEDED'
   if (a.case in ['complete','topic'] and n==3) or (a.case in ['tool','latest'] and n==5) or (a.case in ['stop','escape','shutdown'] and n==1) or (not native_boundary and a.case in ['tree','switch'] and n==2):
    (out/'gate-ready').write_text(str(n));assert gate.wait(timeout=45),'Provider gate timeout'
   result=response(n)
   if isinstance(result,tuple):
    name,params=result;delta={'role':'assistant','tool_calls':[{'index':0,'id':f'check-{n}','type':'function','function':{'name':name,'arguments':json.dumps(params)}}]};finish='tool_calls'
   else:delta={'role':'assistant','content':result};finish='stop'
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
   for delta,reason in [(delta,None),({},finish)]:
    chunk={'id':f'fixture-{n}','object':'chat.completion.chunk','created':1,'model':body['model'],'choices':[{'index':0,'delta':delta,'finish_reason':reason}]}
    self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
   self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
  except (BrokenPipeError,ConnectionResetError):
   if a.case not in ['clear','tree','switch','shutdown']:errors.append('Unexpected cancelled HTTP request')
  except Exception as e:
   errors.append(repr(e));(out/'provider-errors.json').write_text(json.dumps(errors))
   if process and process.poll() is None:os.killpg(process.pid,signal.SIGTERM)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider);threading.Thread(target=server.serve_forever,daemon=True).start()
models={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'synthetic-loopback-only','api':'openai-completions','models':[{'id':'fixture','name':'Private scripted fixture','reasoning':False,'compat':{'supportsMultipleSystemMessages':True},'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':1024}]}}}
(agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps(models))
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'composer':{'predictions':False},'compaction':{'enabled':False},'retry':{'enabled':False},'startup':{'checkUpdate':False},'update':{'auto':False},'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False}
(agent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
observer=work/'observer.ts'
observer.write_text('''import {appendFileSync,writeFileSync,readFileSync,existsSync} from "node:fs";
import {Type} from "typebox";
export default function observer(api){
 const record=(event,extra={})=>appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event,...extra})+"\\n");
 let held=false;
 api.on("session_start",(_e,ctx)=>{ctx.ui.notify("PLAN_FIXTURE_READY","info");record("session_start");});
 for(const event of ["session_clear","session_before_tree","session_tree","session_before_switch","session_switch","session_branch","session_shutdown","agent_start","agent_end"]){api.on(event,async(e,ctx)=>{
  record(event,{willContinue:e.willContinue,idle:ctx.isIdle(),pending:ctx.hasPendingMessages()});
  if(event==="session_before_tree"||event==="session_before_switch")writeFileSync(process.env.FIXTURE_TRANSITION_ENTERED,event);
  if(event==="agent_end"&&!e.willContinue&&!held&&process.env.FIXTURE_BOUNDARY==="1"){
   held=true;writeFileSync(process.env.FIXTURE_BOUNDARY_READY,"ready");const deadline=Date.now()+45000;
   while(!existsSync(process.env.FIXTURE_BOUNDARY_RELEASE)){if(Date.now()>deadline)throw Error("Boundary fixture timed out");await new Promise(resolve=>setTimeout(resolve,20));}
  }
 });}
 api.on("before_agent_start",(e)=>record("before-prompt",{prompt:e.systemPrompt}));
 api.registerTool({name:"fixture_check",label:"Fixture check",description:"Write only one prescribed private synthetic checklist transition",parameters:Type.Object({step:Type.Number()}),execute:async(_id,params)=>{
  if(params.step!==1&&params.step!==2)throw Error("Invalid fixture step");
  const expected=JSON.parse(process.env.FIXTURE_PLANS);const bytes=expected[params.step];writeFileSync(process.env.FIXTURE_PLAN,bytes);record("fixture-write",{step:params.step,bytes});return {content:[{type:"text",text:"Synthetic transition recorded."}],details:{step:params.step}};
 }});
 api.registerCommand("fixture-state",{description:"Save private fixture state",handler:async(_args,ctx)=>{
  const branch=ctx.sessionManager.getBranch();writeFileSync(process.env.FIXTURE_STATE,JSON.stringify({branch,idle:ctx.isIdle(),pending:ctx.hasPendingMessages(),system:ctx.getSystemPrompt()},null,2));ctx.ui.notify("PLAN_STATE_SAVED","info");}});
 api.registerCommand("fixture-tree",{description:"Navigate disposable tree",handler:async(_args,ctx)=>{const target=ctx.sessionManager.getBranch().find(e=>e.type==="model_change");await ctx.navigateTree(target.id,{summarize:false});ctx.ui.setEditorText("");ctx.ui.notify("PLAN_TREE_CHANGED","info");}});
 api.registerCommand("fixture-switch",{description:"New disposable session",handler:async(_args,ctx)=>{const ready=async fresh=>{fresh.ui.setEditorText("");fresh.ui.notify("PLAN_SESSION_CHANGED","info");};if(ctx.fork)await ctx.newSession({withSession:ready});else{await ctx.newSession();await ready(ctx);}}});
 api.registerCommand("fixture-exit",{description:"Shut down fixture",handler:async(_args,ctx)=>{if(!ctx.isIdle())ctx.abort();ctx.shutdown();}});
}
''')
tail=work/'tail.ts';tail.write_text('''import {appendFileSync} from "node:fs";export default function tail(api){api.on("before_agent_start",(e)=>appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event:"after-prompt",prompt:e.systemPrompt})+"\\n"));}''')
env={'HOME':str(home),'XDG_CONFIG_HOME':str(home/'config'),'XDG_DATA_HOME':str(home/'data'),'XDG_CACHE_HOME':str(home/'cache'),'XDG_STATE_HOME':str(home/'state'),'PI_CODING_AGENT_DIR':str(agent),'OMP_CODING_AGENT_DIR':str(agent),'PATH':os.environ['PATH'],'TMPDIR':os.environ['TMPDIR'],'PYTHONDONTWRITEBYTECODE':'1','TERM':'xterm-256color','COLORTERM':'truecolor','LANG':'C.UTF-8','OMP_SKIP_SETUP':'1','PI_SKIP_VERSION_CHECK':'1','FIXTURE_EVENTS':str(out/'events.jsonl'),'FIXTURE_STATE':str(out/'state.json'),'FIXTURE_PLAN':str(plan),'FIXTURE_PLANS':json.dumps([initial,progress,final])}
env|={'FIXTURE_BOUNDARY':'1' if native_boundary else '0','FIXTURE_BOUNDARY_READY':str(out/'boundary-ready'),'FIXTURE_BOUNDARY_RELEASE':str(out/'boundary-release')}
env['FIXTURE_TRANSITION_ENTERED']=str(out/'transition-entered')
entry=package/'omp.ts' if a.host=='omp' else package
command=[shutil.which(a.host),'--no-extensions','--no-skills','--no-context-files','--model','fixture/fixture','--thinking','off','--tools','read','-e',str(observer),'-e',str(entry),'-e',str(tail)]
if a.host=='pi':command[command.index('--tools')+1]='read,fixture_check,start_plan_executor,stop_plan_executor,plan_executor_status'
if a.host=='omp':command+=['--no-rules','--no-lsp','--no-title','--motion','none']
else:command+=['--no-prompt-templates','--no-themes','--no-session']
link_record=None
if a.linked:
 assert a.host=='omp'
 link_command=[shutil.which('omp'),'plugin','link',str(package)]
 linked=subprocess.run(link_command,cwd=work,env=env,capture_output=True,timeout=25)
 link_record={'command':link_command,'env':env,'cwd':str(work),'exit':linked.returncode,'stdout':linked.stdout.decode(),'stderr':linked.stderr.decode()}
 (out/'plugin-link.json').write_text(json.dumps(link_record,indent=2)+'\n');assert linked.returncode==0
 command.remove('--no-extensions');index=command.index(str(entry));del command[index-1:index+1]
started=time.monotonic();exit_code=None;failure=None;restarts=[]
def drain(seconds):
 until=time.monotonic()+seconds
 while time.monotonic()<until:
  ready,_,_=select.select([master],[],[],min(.05,max(0,until-time.monotonic())))
  if ready:
   try:data=os.read(master,65536)
   except OSError:return
   if not data:return
   raw.extend(data)
   if b'\x1b[6n' in data:os.write(master,b'\x1b[1;1R')
  elif process.poll() is not None:return
def wait_text(text,start=0):
 deadline=time.monotonic()+35
 while text.encode() not in raw[start:]:
  if process.poll() is not None or time.monotonic()>deadline:raise RuntimeError('Terminal did not display: '+text)
  drain(.1)
 drain(.15)
def wait_file(path):
 deadline=time.monotonic()+35
 while not path.exists():
  if process.poll() is not None or time.monotonic()>deadline:raise RuntimeError('Missing file '+str(path))
  drain(.1)
def send(text,label=None):
 actual=('\x15'+text) if text.startswith('/') else text
 data=actual.encode();actions.append({'seconds':time.monotonic()-started,'action':label or text,'bytes':actual});os.write(master,data);drain(.15)
def frame(name):
 (out/(name+'.ansi')).write_bytes(raw);frames.append({'raw':name+'.ansi','png':name+'.png'})
def spawn():
 global master,process
 master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',52,140,0,0))
 process=subprocess.Popen(command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
def wait_exit():
 deadline=time.monotonic()+30
 while process.poll() is None:
  if time.monotonic()>deadline:raise TimeoutError('Host graceful shutdown exceeded 30s')
  drain(.1)
 return process.wait(timeout=1)
def clean():
 if process and process.poll() is None:
  os.killpg(process.pid,signal.SIGTERM)
  try:process.wait(timeout=4)
  except subprocess.TimeoutExpired:
   os.killpg(process.pid,signal.SIGKILL)
   try:process.wait(timeout=4)
   except subprocess.TimeoutExpired:errors.append('Owned host remained in kernel I/O wait after SIGKILL; exit unconfirmed')
def clean_daemons():
 def owned():
  matches=[]
  for proc in Path('/proc').iterdir():
   if not proc.name.isdigit():continue
   try:
    if not (proc/'cwd').resolve().is_relative_to(scratch):continue
    command=(proc/'cmdline').read_bytes().split(b'\0');environment=(proc/'environ').read_bytes().split(b'\0')
    if command[:2]==[os.fsencode(shutil.which('omp')),b'__omp_worker_daemon'] and os.fsencode('HOME='+str(home)) in environment:matches.append(int(proc.name))
   except (OSError,PermissionError):pass
  return matches
 stopped=[]
 for sig in [signal.SIGTERM,signal.SIGKILL]:
  for pid in owned():
   try:os.kill(pid,sig);stopped.append({'pid':pid,'signal':sig.name})
   except ProcessLookupError:pass
  deadline=time.monotonic()+2
  while owned() and time.monotonic()<deadline:time.sleep(.05)
 remaining=owned();(out/'daemon-cleanup.json').write_text(json.dumps({'stopped':stopped,'remaining':remaining},indent=2)+'\n')
 assert not remaining,remaining
try:
 spawn();wait_text('PLAN_FIXTURE_READY')
 if a.case=='selection':
  send('/execute-plan\r');wait_text('Choose a plan to execute');frame('01-plan-picker')
  send('v');wait_text('Preview:');frame('02-plan-preview');send('\x1b');drain(.3);assert not requests
 elif a.case=='refusal':
  for index,argument in enumerate(['missing.md',str(plan),str(plan),str(plan)]):
   if index==1:plan.write_bytes(b'# Empty\n')
   if index==2:plan.write_bytes(b'- [x] Already done\n')
   if index==3:plan.write_bytes(initial.encode());marker.write_bytes(b'existing-marker\n')
   start=len(raw);send('/execute-plan '+argument+'\r');wait_text(['Plan file not found','No checklist items','Plan already complete','Plan already marked complete'][index],start)
  frame('01-refused-plans');assert not requests;assert marker.read_bytes()==b'existing-marker\n'
 else:
  if a.case in ['tool','latest']:
   send('Start only the disposable synthetic plan fixture.\r')
  else:send('/execute-plan fixture-topic\r' if a.case=='topic' else '/execute-plan PLAN.md\r')
  if native_boundary:wait_file(out/'boundary-ready')
  elif a.case in ['complete','tool','latest','topic','stop','escape','tree','switch','shutdown']:wait_file(out/'gate-ready')
  if a.case in ['complete','tool','latest','topic']:
   assert plan.read_bytes()==progress.encode();send('/plan-status\r');wait_text('active=true');frame('01-active-progress');gate.set();wait_file(marker);wait_text('Plan completed and marked done');frame('02-complete')
   assert plan.read_bytes()==final.encode();assert len(requests)==budget
  elif a.case=='limit':
   wait_text('Plan executor stopped after 3 follow-ups');assert len(requests)==4;frame('01-idle-limit')
  elif a.case in ['stop','escape']:
   start=len(raw);send('/stop-plan\r' if a.case=='stop' else '\x1b');wait_text('Plan executor stopped' if a.case=='stop' else 'Plan executor aborted',start);frame('01-stopped');gate.set();drain(.7);assert len(requests)==1
  elif a.case in ['clear','tree','switch']:
   if not native_boundary:
    send('/stop-plan\r');wait_text('Plan executor stopped');gate.set();drain(.5)
   start=len(raw);send({'clear':'/clear\r','tree':'/fixture-tree\r','switch':'/fixture-switch\r'}[a.case]);gate.set();drain(.7)
   if native_boundary and a.case!='clear':wait_file(out/'transition-entered')
   (out/'boundary-release').write_text('release')
   if a.case!='clear':wait_text('PLAN_TREE_CHANGED' if a.case=='tree' else 'PLAN_SESSION_CHANGED',start)
   if a.case=='clear':wait_text('Context reset',start)
   drain(.5)
   send('/plan-status\r');wait_text('active=false',start);frame('01-session-stopped');assert len(requests)==budget
  elif a.case=='shutdown':
   send('/fixture-exit\r');gate.set();wait_exit();drain(.1);restarts.append(process.returncode);os.close(master)
   start=len(raw);spawn();wait_text('PLAN_FIXTURE_READY',start);send('/plan-status\r');wait_text('active=false',start);frame('01-restarted-stopped');assert len(requests)==1
  if a.case not in ['complete','tool','latest','topic']:assert plan.read_bytes()==initial.encode();assert not marker.exists()
 send('/fixture-state\r');wait_file(out/'state.json');drain(.4);assert len(requests)<=budget
 # Confirm no latent automatic prompt once stopped/completed.
 observed=len(requests);send('/plan-status\r');drain(.5);assert len(requests)==observed
 send('/fixture-exit\r');wait_exit();drain(.1);exit_code=process.returncode;assert exit_code==0
 events=[json.loads(line) for line in (out/'events.jsonl').read_text().splitlines()]
 before=[e['prompt'] for e in events if e['event']=='before-prompt'];after=[e['prompt'] for e in events if e['event']=='after-prompt'];assert before==after,'Prompt blocks changed'
 for body in requests:
  assert body['model']=='fixture';assert body['messages'][0]['role']=='system'
  systems=[m['content'] for m in body['messages'] if m['role']=='system']
  assert any(systems==(blocks if isinstance(blocks,list) else [blocks]) for blocks in before),'Provider prompt blocks changed'
 assert not errors,errors
 result={'ok':True,'requests':len(requests),'budget':budget,'plan':plan.read_text(),'planHex':plan.read_bytes().hex(),'marker':marker.read_text() if marker.exists() else None,'markerHex':marker.read_bytes().hex() if marker.exists() else None,'promptBlocksUnchanged':True,'restarts':restarts}
 if a.case in ['complete','tool','latest','topic']:
  marker_bytes=marker.read_bytes();parts=marker_bytes.decode().splitlines();assert len(parts)==2 and parts[0].startswith('completedAt=') and parts[1]=='plan='+str(plan);assert marker_bytes==('\n'.join(parts)+'\n').encode()
  result['expectedFinalHex']=final.encode().hex()
 (out/'result.json').write_text(json.dumps(result,indent=2)+'\n')
except Exception as e:failure=repr(e);frame('failure');raise
finally:
 gate.set();clean();clean_daemons();server.shutdown();server.server_close()
 if master is not None:os.close(master)
 (out/'terminal.ansi').write_bytes(raw);(out/'requests.json').write_text(json.dumps(requests,indent=2)+'\n')
 with Path(command[0]).open('rb') as binary:host_hash=hashlib.file_digest(binary,'sha256').hexdigest()
 (out/'provenance.json').write_text(json.dumps({'package':'pi-extension-plan-executor','version':json.loads((package/'package.json').read_text())['version'],'host':a.host,'case':a.case,'command':command,'env':env,'cwd':str(work),'exitCode':exit_code,'processExit':process.returncode if process else None,'error':failure,'seconds':time.monotonic()-started,'actions':actions,'columns':140,'rows':52,'frames':frames,'sourceSha256':{str(f.relative_to(a.package)):hashlib.sha256(f.read_bytes()).hexdigest() for f in a.package.rglob('*') if f.is_file() and 'node_modules' not in f.parts},'hostSha256':host_hash},indent=2)+'\n')
print(json.dumps({'ok':True,'case':a.case,'requests':len(requests),'out':str(out)}))
