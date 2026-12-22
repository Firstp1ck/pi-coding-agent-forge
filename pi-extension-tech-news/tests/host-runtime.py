"""Actual Pi/OMP PTY workflows, with private feed interception and loopback provider.

Run through a resource limiter, allowlisted env -i, and unshare -Urn. No network except lo.
Package/utility paths must refer to retained source or extracted archives.
"""
import argparse, fcntl, hashlib, http.server, json, os, pty, select, shutil, signal, struct, subprocess, tempfile, termios, threading, time
from pathlib import Path
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--package',type=Path,required=True);parser.add_argument('--utils',type=Path,required=True);parser.add_argument('--out',type=Path,required=True);parser.add_argument('--host',choices=['omp','pi'],required=True);parser.add_argument('--linked',action='store_true');
a=parser.parse_args();out=a.out.resolve();out.mkdir(parents=True,exist_ok=False);(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch=Path(tempfile.mkdtemp(prefix='tech-news-host-'));home=scratch/'home';agent=home/'agent';agent.mkdir(parents=True);work=scratch/'work';work.mkdir();package=work/'tech-news';shutil.copytree(a.package,package,ignore=shutil.ignore_patterns('node_modules'));shutil.copytree(a.utils,work/'pi-utils',ignore=shutil.ignore_patterns('node_modules'))
modules=work/'node_modules';(modules/'@firstpick').mkdir(parents=True);(modules/'@firstpick/pi-utils').symlink_to(work/'pi-utils',target_is_directory=True)
# Pi's bundled loader aliases its own native peer modules. Nothing is linked into installed graphs.
fixture=Path(__file__).parent/'fixtures.mjs';shutil.copyfile(fixture,work/'fixtures.mjs')
requests=[];errors=[];frames=[];actions=[];raw=bytearray();proc=None;master=None
class Provider(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_POST(self):
  try:
   size=int(self.headers['Content-Length']);assert 0<size<2_000_000
   body=json.loads(self.rfile.read(size));requests.append(body);(out/'provider-requests.json').write_text(json.dumps(requests,indent=2)+'\n');assert len(requests)<=8,'fixed request budget'
   last=body['messages'][-1]; text=str(last.get('content',''))
   if last['role']=='tool':answer='TOOL_SECURITY_DONE' if 'CVE-2026-11111' in text else 'TOOL_FEED_DONE'
   elif 'TOOL_SECURITY' in text:answer=('news_sec',{'limit':2})
   elif 'TOOL_FEED' in text:answer=('news_feed',{'source':'socket','limit':1})
   else:raise AssertionError('Unexpected provider prompt')
   names=[t['function']['name'] for t in body.get('tools',[])];assert 'news_feed' in names and 'news_sec' in names,names
   if isinstance(answer,tuple):delta={'role':'assistant','tool_calls':[{'index':0,'id':f'news-{len(requests)}','type':'function','function':{'name':answer[0],'arguments':json.dumps(answer[1])}}]};finish='tool_calls'
   else:delta={'role':'assistant','content':answer};finish='stop'
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
   for d,f in [(delta,None),({},finish)]:
    chunk={'id':'news-fixture','object':'chat.completion.chunk','created':1,'model':body['model'],'choices':[{'index':0,'delta':d,'finish_reason':f}]};self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
   self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
  except Exception as e:errors.append(repr(e));(out/'provider-errors.json').write_text(json.dumps(errors));self.send_error(500)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider);threading.Thread(target=server.serve_forever,daemon=True).start()
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'composer':{'predictions':False},'compaction':{'enabled':False},'retry':{'enabled':False},'startup':{'checkUpdate':False},'update':{'auto':False},'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False}
models={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'private-fixture-only','api':'openai-completions','models':[{'id':'fixture','name':'Private Tech News fixture','reasoning':False,'compat':{'supportsMultipleSystemMessages':True},'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':1024}]}}}
(agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps(models));(agent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
observer=work/'observer.ts';observer.write_text('''import {appendFileSync,writeFileSync} from "node:fs";
import {responseFor} from "./fixtures.mjs";
const original=globalThis.fetch;
globalThis.fetch=async(url,init={})=>{
 const u=new URL(String(url));
 if(u.hostname==="127.0.0.1")return original(url,init);
 appendFileSync(process.env.FEEDS,JSON.stringify({url:String(url),method:init.method??"GET"})+"\\n");
 const value=responseFor(String(url),init);
 return new Response(typeof value==="string"?value:JSON.stringify(value),{status:200});
};
export default function(pi){
 const save=(name,event)=>appendFileSync(process.env.EVENTS,JSON.stringify({name,event})+"\\n");
 for(const name of ["session_start","session_tree","session_clear","session_switch","session_shutdown","agent_end"])pi.on(name,(event,ctx)=>{save(name,event);if(name==="session_start")ctx.ui.notify("NEWS_FIXTURE_READY","info");});
 pi.registerCommand("fixture-state",{description:"Inspect private news state",handler:async(args,ctx)=>{writeFileSync(process.env.STATE,JSON.stringify({entries:ctx.sessionManager.getBranch(),active:pi.getActiveTools()},null,2));ctx.ui.notify("NEWS_STATE_"+args,"info");}});
 pi.registerCommand("fixture-tree",{description:"Navigate private tree",handler:async(_,ctx)=>{const entry=ctx.sessionManager.getBranch().find(e=>e.type==="model_change");await ctx.navigateTree(entry.id,{summarize:false});ctx.ui.setEditorText("");ctx.ui.notify("NEWS_TREE_OK","info");}});
 pi.registerCommand("fixture-tree-later",{description:"Schedule actual private navigation",handler:async(_,ctx)=>{const entry=ctx.sessionManager.getBranch().find(e=>e.type==="model_change");ctx.setTimeout(async()=>{await ctx.navigateTree(entry.id,{summarize:false});ctx.ui.setEditorText("");ctx.ui.notify("NEWS_TREE_CANCELLED_SETUP","info");},3000);ctx.ui.notify("NEWS_TREE_ARMED","info");}});
 pi.registerCommand("fixture-exit",{description:"Stop private host",handler:async(_,ctx)=>ctx.shutdown()});
}
''')
env={k:v for k,v in os.environ.items() if k in ['PATH','TMPDIR','PYTHONDONTWRITEBYTECODE','LANG','TZ','DO_NOT_TRACK']};env.update(HOME=str(home),XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),PI_CODING_AGENT_DIR=str(agent),TERM='xterm-256color',COLORTERM='truecolor',OMP_SKIP_SETUP='1',PI_SKIP_VERSION_CHECK='1',PI_AI_CODEX_CLIENT_VERSION='0.169.0',FEEDS=str(out/'feed-requests.jsonl'),EVENTS=str(out/'events.jsonl'),STATE=str(out/'state.json'))
link=None
if a.linked:
 assert a.host=='omp';cmd=[shutil.which('omp'),'plugin','link',str(package)];p=subprocess.run(cmd,cwd=work,env=env,capture_output=True,text=True,timeout=25);link={'command':cmd,'cwd':str(work),'env':env,'exitCode':p.returncode,'stdout':p.stdout,'stderr':p.stderr};(out/'link.json').write_text(json.dumps(link,indent=2));assert p.returncode==0,p.stderr
command=[shutil.which(a.host),'--no-skills','--no-context-files','--model','fixture/fixture','--thinking','off','--tools',('read' if a.host=='omp' else 'read,news_feed,news_sec'),'-e',str(observer)]
if not a.linked:command+=['--no-extensions','-e',str(package/('omp.ts' if a.host=='omp' else 'index.ts'))]
if a.host=='omp':command+=['--offline','--no-lsp','--no-title','--no-rules','--motion','none']
start=time.monotonic();failure=None;status=None;assertions=[]
def drain(seconds=.15):
 deadline=time.monotonic()+seconds
 while time.monotonic()<deadline:
  if time.monotonic()-start>125:raise TimeoutError('125s host deadline')
  ready,_,_=select.select([master],[],[],min(.1,max(0,deadline-time.monotonic())))
  if ready:
   try:data=os.read(master,65536)
   except OSError:return
   if not data:return
   raw.extend(data)
   if b'\x1b[6n' in data:os.write(master,b'\x1b[1;1R')
def until(text,offset=0,timeout=20):
 deadline=time.monotonic()+timeout
 while text.encode() not in raw[offset:]:
  if proc.poll() is not None or time.monotonic()>deadline:raise TimeoutError('Waiting for '+text)
  drain()
 drain(.35)
def send(text):
 actions.append({'seconds':round(time.monotonic()-start,3),'send':text});os.write(master,text.encode());drain(.25)
def frame(name):
 (out/(name+'.ansi')).write_bytes(raw);frames.append({'raw':name+'.ansi','png':name+'.png'})
def state(label):
 offset=len(raw);send('/fixture-state '+label+'\r');until('NEWS_STATE_'+label,offset);value=json.loads((out/'state.json').read_text());(out/('state-'+label+'.json')).write_text(json.dumps(value,indent=2)+'\n');return value
try:
 master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',48,140,0,0));proc=subprocess.Popen(command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
 until('NEWS_FIXTURE_READY')
 offset=len(raw);send('/news socket 1\r');until('Package safety fixture',offset);frame('01-command-feed')
 offset=len(raw);send('/news all 10 subreddits=rust accounts=fixture\r');until('HN fixture',offset);frame('01b-all-sources')
 all_state=state('all-sources');general=[e for e in all_state['entries'] if e.get('type')=='custom_message' and e.get('customType')=='news-feed-result'][-1]
 assert len(general['details']['entries'])==6
 assert set(e['source'] for e in general['details']['entries'])=={'hackernews','socket','dailydev','reddit','twitter'};assertions.append('Actual combined command delivers all five sources with six independently specified entries')
 offset=len(raw);send('/news-save socket 1\r');until('News saved to',offset);first=state('first')
 count=lambda s:len([e for e in s['entries'] if e.get('type')=='custom_message' and e.get('customType')=='news-feed-result'])
 offset=len(raw);send('/news-save socket 1\r');until('News saved to',offset);second=state('second');assert count(first)==count(second)==3;assertions.append('Repeat save preserves exactly three custom_message entries: source command, combined command, first save')
 files=list((home/'.pi/NEWS/GENERAL').glob('*.md'));assert len(files)==2,len(files)
 expected=(Path(__file__).parent/'socket.md').read_bytes();assert all(p.read_bytes()==expected for p in files);assertions.append('Two explicit saves match independently specified socket.md bytes')
 offset=len(raw);send('/news-sec-save 2\r');until('Security news saved to',offset);frame('02-security-command')
 saved=list((home/'.pi/NEWS/SECURITY').glob('*.md'));assert len(saved)==1;assert saved[0].read_bytes()==(Path(__file__).parent/'security.md').read_bytes();assertions.append('Saved CVE Markdown matches independent security.md')
 offset=len(raw);send('TOOL_FEED\r');until('TOOL_FEED_DONE',offset);frame('03-tool-feed-collapsed')
 offset=len(raw);send('TOOL_SECURITY\r');until('TOOL_SECURITY_DONE',offset);frame('04-tool-security-collapsed')
 send('\x0f');drain(.5);frame('05-tools-expanded')
 offset=len(raw);send('/news-setup\r');until('News setup',offset);frame('06-setup-menu');send('\x1b');drain(.5);assert not (agent/'.env').exists();assertions.append('Native setup Escape writes no credential file')
 if a.host=='omp':
  offset=len(raw);send('/fixture-tree-later\r');until('NEWS_TREE_ARMED',offset)
  offset=len(raw);send('/news-setup\r');until('News setup',offset)
  send('\r');until('daily.dev setup',offset)
  send('\r');until('daily.dev API token',offset);frame('07-pending-secret-input')
  until('NEWS_TREE_CANCELLED_SETUP',offset);assert not (agent/'.env').exists();frame('08-tree-cancelled-setup')
  assert 'session_tree' in (out/'events.jsonl').read_text();assertions.append('Actual session_tree aborts pending native secret dialog without saving or reopening')
  offset=len(raw);send('/clear\r');drain(1);assert 'session_clear' in (out/'events.jsonl').read_text();assertions.append('Actual /clear emitted session_clear')
 for kind,golden,total in [('GENERAL','socket.md',3),('SECURITY','security.md',2)]:
  actual=list((home/'.pi/NEWS'/kind).glob('*.md'));assert len(actual)==total,(kind,len(actual));assert all(p.read_bytes()==(Path(__file__).parent/golden).read_bytes() for p in actual)
 assertions.append('Rendering/expansion creates no extra notes: exactly three general and two security saves, each byte-exact')
 offset=len(raw);send('/fixture-exit\r');proc.wait(timeout=12);drain();status=proc.returncode;assert status==0,status;assert len(requests)==4,len(requests);assert not errors,errors
 for request in requests:
  if request['messages'][-1]['role']=='tool':assert 'Saved:' in str(request['messages'][-1]['content'])
 (out/'saved-notes').mkdir()
 for kind in ['GENERAL','SECURITY']:
  (out/'saved-notes'/kind).mkdir()
  for p in (home/'.pi/NEWS'/kind).glob('*.md'):shutil.copyfile(p,out/'saved-notes'/kind/p.name)
except Exception as exc:failure=repr(exc);raise
finally:
 if proc and proc.poll() is None:
  os.killpg(proc.pid,signal.SIGTERM)
  try:proc.wait(timeout=4)
  except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=4)
 if master is not None:os.close(master)
 server.shutdown();server.server_close()
 # OMP can detach its owned local LSP daemon. Limit cleanup to this private home.
 owned=[]
 for p in Path('/proc').iterdir():
  if not p.name.isdigit():continue
  try:
   vals=(p/'environ').read_bytes().split(b'\0');is_owned=('HOME='+str(home)).encode() in vals
   if is_owned and int(p.name)!=os.getpid():owned.append(int(p.name));os.kill(int(p.name),signal.SIGTERM)
  except (PermissionError,ProcessLookupError,FileNotFoundError):pass
 (out/'terminal.ansi').write_bytes(raw)
 (out/'provenance.json').write_text(json.dumps({'package':'pi-extension-tech-news','version':json.loads((package/'package.json').read_text())['version'],'host':a.host,'command':command,'cwd':str(work),'env':env,'scratch':str(scratch),'exitCode':status,'processExitCode':proc.returncode if proc else None,'error':failure,'columns':140,'rows':48,'frames':frames,'actions':actions,'assertions':assertions,'providerRequestCount':len(requests),'feedRequestCount':len((out/'feed-requests.jsonl').read_text().splitlines()) if (out/'feed-requests.jsonl').exists() else 0,'ownedProcessesTerminated':owned,'sourceSha256':{str(p.relative_to(package)):hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file()}},indent=2)+'\n')
print(json.dumps({'ok':True,'host':a.host,'out':str(out),'assertions':assertions}))
