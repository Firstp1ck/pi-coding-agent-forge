#!/usr/bin/env python3
"""Run through a resource limiter inside unshare -Urn; real host/HTTP/PTY evidence."""
import argparse,base64,fcntl,http.server,json,os,pathlib,pty,select,signal,socket,struct,subprocess,threading,time,traceback,urllib.request
p=argparse.ArgumentParser();p.add_argument('--runtime',required=True);p.add_argument('--package',required=True);p.add_argument('--out',required=True);p.add_argument('--host',choices=['omp','pi'],default='omp');p.add_argument('--agent-dir',help='Short disposable agent directory inside the private runtime');a=p.parse_args()
r=pathlib.Path(a.runtime).resolve();pkg=pathlib.Path(a.package).resolve();out=pathlib.Path(a.out).resolve();out.mkdir(parents=True,exist_ok=True)
assert socket.if_nameindex()==[(1,'lo')], 'LAN-binding verification requires loopback-only namespace'
(out/'network-boundary.json').write_text(json.dumps({'namespace':os.readlink('/proc/self/ns/net'),'interfaces':subprocess.check_output(['ip','-j','address']).decode(),'routes':subprocess.check_output(['ip','-j','route','show','table','all']).decode(),'dummy':'unavailable without module loading: CONFIG_DUMMY=m and /sys/module/dummy absent'},indent=2))
home=out/'private';work=out/'workspace';work.mkdir(exist_ok=True);home.mkdir(exist_ok=True)
env=json.loads((r/'env.json').read_text());env.update(HOME=str(home),XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),XDG_STATE_HOME=str(home/'state'),TMPDIR=str(r/'tmp'),TERM='xterm-256color',LANG='C.UTF-8',PI_WEBUI_SETTINGS_FILE=str(home/'webui-settings.json'),PI_WEBUI_UPDATE_TEST_HOME=str(r/'tmp'/out.name/'updates'),PI_WEBUI_STARTUP_PROBE='1',PI_SKIP_VERSION_CHECK='1',OMP_SKIP_UPDATE_CHECK='1',OMP_SKIP_SETUP='1')
pathlib.Path(env['TMPDIR']).mkdir(exist_ok=True)
agent=pathlib.Path(a.agent_dir).resolve() if a.agent_dir else home/('.omp' if a.host=='omp' else '.pi')/'agent'
assert agent.is_relative_to(r) or agent.is_relative_to(out), 'agent directory must be inside this disposable runtime or output'
assert len(str(agent/'webui-rpc-supervisor'/('x'*24+'.sock')).encode())<108, 'Use --agent-dir with a shorter private runtime path for Unix sockets'
agent.mkdir(parents=True,exist_ok=True);env['PI_CODING_AGENT_DIR']=str(agent)
commands=[];http_records=[];requests=[];frames=[];raw=bytearray();host=None;master=None;serverpid=None
class Provider(http.server.BaseHTTPRequestHandler):
 def log_message(self,*args):pass
 def do_POST(self):
  assert len(requests)<1 and 0<int(self.headers['content-length'])<=2_000_000
  body=json.loads(self.rfile.read(int(self.headers['content-length'])));requests.append({'path':self.path,'body':body});self.send_response(200);self.send_header('content-type','text/event-stream');self.end_headers()
  for delta,finish in [({'role':'assistant','content':'REMOTE_BROWSER_ORACLE_721'},None),({},'stop')]:
   self.wfile.write(('data: '+json.dumps({'id':'remote-fixture','object':'chat.completion.chunk','created':1,'model':'fixture-model','choices':[{'index':0,'delta':delta,'finish_reason':finish}]})+'\n\n').encode())
  self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
provider=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider);threading.Thread(target=provider.serve_forever,daemon=True).start()
model={'id':'fixture-model','name':'Remote local fixture','contextWindow':32768,'maxTokens':1024,'reasoning':False,'input':['text']}
(agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps({'providers':{'remote-fixture':{'baseUrl':f'http://127.0.0.1:{provider.server_port}/v1','api':'openai-completions','apiKey':'synthetic-not-secret','models':[model]}}}))
config={'defaultProvider':'remote-fixture','defaultModel':'fixture-model','model':'remote-fixture/fixture-model','disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'checkForUpdates':False,'skills':{'enableSkillCommands':True}}
(agent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(config))
# The opposite health-only server needs its own valid private native config.
other=home/('.pi' if a.host=='omp' else '.omp')/'agent';other.mkdir(parents=True,exist_ok=True)
(other/('settings.json' if a.host=='omp' else 'config.yml')).write_text(json.dumps(config))
(other/('models.json' if a.host=='omp' else 'models.yml')).write_text((agent/('models.yml' if a.host=='omp' else 'models.json')).read_text())
sock=socket.socket();sock.bind(('127.0.0.1',0));port=sock.getsockname()[1];sock.close();base=f'http://127.0.0.1:{port}'
env['PI_WEBUI_PORT']=str(port)
def cmd(args,timeout=30):
 t=time.monotonic();s=subprocess.run(args,cwd=work,env=env,capture_output=True,timeout=timeout);commands.append({'command':args,'cwd':str(work),'environment':env,'exit':s.returncode,'stdout':s.stdout.decode(errors='replace'),'stderr':s.stderr.decode(errors='replace'),'elapsed':time.monotonic()-t});assert s.returncode==0,commands[-1];return s.stdout.decode()
def api(route,body=None):
 req=urllib.request.Request(base+route,data=None if body is None else json.dumps(body).encode(),headers={'content-type':'application/json'})
 try:
  with urllib.request.urlopen(req,timeout=4) as f:status=f.status;data=json.load(f)
 except urllib.error.HTTPError as e:status=e.code;data=json.load(e)
 assert len(http_records)<200
 http_records.append({'route':route,'request':body,'status':status,'response':data});return data

def pump(seconds=.2):
 end=time.monotonic()+seconds
 while time.monotonic()<end:
  if select.select([master],[],[],min(.1,max(0,end-time.monotonic())))[0]:
   try:
    b=os.read(master,65536)
    if not b:return
    assert len(raw)+len(b)<16_000_000
    raw.extend(b)
    if b'\x1b[6n' in b:os.write(master,b'\x1b[1;1R')
   except OSError:return

def wait(text,timeout=25,offset=0):
 end=time.monotonic()+timeout
 while time.monotonic()<end:
  pump()
  if any(value.encode() in raw[offset:] for value in (text if isinstance(text, tuple) else (text,))):return
 raise AssertionError(f'PTY missing {text!r}; tail {raw[-1600:]!r}')
def send(text):
 commands.append({'ptyInput':text,'time':time.time()});os.write(master,text.encode());pump(.4)
def command(text,expect,timeout=25):
 offset=len(raw);send(text);pump(.15);send('\r');wait(expect,timeout,offset)
def frame(name):
 pump(.5);(out/(name+'.ansi')).write_bytes(raw);frames.append({'raw':name+'.ansi','png':name+'.png'})
try:
 assert '19.2.1' in cmd(['omp','--version']) if a.host=='omp' else '1.6.0' in cmd(['pi','--version'])
 cmd([a.host,'plugin','link',str(pkg)] if a.host=='omp' else ['pi','install',str(pkg)])
 observer=out/'observer.ts';observer.write_text('import {writeFileSync} from "node:fs"; export default function(api){api.on("session_start",(_e,ctx)=>writeFileSync('+json.dumps(str(out/'context.json'))+',JSON.stringify({keys:Object.keys(ctx),mode:ctx.mode,hasUI:ctx.hasUI})));api.registerCommand("remote-fixture-exit",{handler:async(_a,ctx)=>ctx.shutdown()});}')
 args=[a.host,'--no-context-files','--model','remote-fixture/fixture-model','--extension',str(observer)]
 if a.host=='omp':args+=['--offline','--no-lsp','--no-title']
 master,slave=pty.openpty();fcntl.ioctl(slave,0x5414,struct.pack('HHHH',50,140,0,0));host=subprocess.Popen(args,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave);commands.append({'command':args,'cwd':str(work),'environment':env,'pid':host.pid})
 pump(4)
 if a.host=='omp':wait('to change thinking effort',timeout=20)
 command('/remote --port bad','must be a TCP port');frame('invalid')
 # Confirm refusal reaches the actual native dialog, rather than dispatching inference.
 send('/remote --port '+str(port));send('\r');wait('Open Pi Web UI to LAN?');frame('confirmation');send('\x1b');wait('cancelled');assert not requests
 # Separate terminal dispatch from startup: the first health request marks
 # dispatch; the process-level probe checks the unchanged 12-second deadline.
 conflict_requests=[]
 class Occupied(http.server.BaseHTTPRequestHandler):
  def log_message(self,*args):pass
  def do_GET(self):
   assert len(conflict_requests)<200
   conflict_requests.append({'method':'GET','path':self.path,'time':time.monotonic()})
   self.send_response(404);self.send_header('content-type','application/json');self.end_headers();self.wfile.write(b'{"ok":false}')
  def do_POST(self):
   conflict_requests.append({'method':'POST','path':self.path,'time':time.monotonic()})
   self.send_error(405)
 conflict=http.server.ThreadingHTTPServer(('127.0.0.1',0),Occupied)
 threading.Thread(target=conflict.serve_forever,daemon=True).start()
 failed_start=time.monotonic()
 try:
  command('/remote --yes --port '+str(conflict.server_port),('exited before startup','Timed out waiting for Pi Web UI startup'),timeout=40)
  failed_end=time.monotonic()
  assert conflict_requests and all(row['method']=='GET' and row['path']=='/api/health' for row in conflict_requests),conflict_requests
  dispatch=conflict_requests[0]['time']
  assert dispatch-failed_start<25
  assert failed_end-dispatch<18
  assert not requests
  (out/'occupied-port.json').write_text(json.dumps({'inputToDispatchSeconds':dispatch-failed_start,'dispatchToFailureSeconds':failed_end-dispatch,'requests':conflict_requests,'readyResponses':0},indent=2))
  frame('startup-failure')
 finally:
  conflict.shutdown();conflict.server_close()
 command('/remote --yes --port '+str(port),'no LAN URL was reported',timeout=40);frame('startup-loopback-no-lan')
 health=api('/api/health');assert health['agent']==a.host,health
 status=api('/api/webui-status?detailed=1')['data'];serverpid=status['webuiPid'];assert status['agent']==a.host;assert status['network']['open'] is True;assert status['network']['networkUrls']==[];assert status['network']['auth']['enabled'] is True
 command('/remote status --port '+str(port),'Online:');frame('status')
 command('/remote refresh --port '+str(port),'QR refreshed:');frame('refresh-loopback');assert b'QR generator unavailable' not in raw;assert b'widget truncated' not in raw
 command('/remote close --port '+str(port),'LAN access closed');frame('close')
 for _ in range(30):
  net=api('/api/network')['data']
  if not net['open']:break
  pump(.1)
 assert not net['open'];assert api('/api/health')['agent']==a.host
 command('/remote auth off --yes --port '+str(port),'Remote PIN auth: off');assert api('/api/network')['data']['auth']['enabled'] is False
 command('/remote auth on --yes --port '+str(port),'Remote PIN auth: on');assert api('/api/network')['data']['auth']['enabled'] is True
 # Exercise actual browser/RPC path and independent provider/output/state assertions.
 cmd(['node',str(pkg/'tests/verify-browser.mjs'),base,str(out),str(r/'webui/node_modules/playwright/index.mjs'),a.host],timeout=55)
 assert len(requests)==1,requests
 assert any(m.get('role')=='user' and 'REMOTE_BROWSER_INPUT_721' in str(m.get('content')) for m in requests[0]['body']['messages'])
 browser_state=api('/api/webui-status?detailed=1')['data'];sessions=list(agent.rglob('*.jsonl'));assert sessions
 assert any('REMOTE_BROWSER_ORACLE_721' in x.read_text() for x in sessions)
 # Opposite real backend identity must be refused by every native operation.
 opposite='pi' if a.host=='omp' else 'omp';peer_port=port+1
 peer_args=['node',str(r/'webui/bin/pi-webui.mjs'),'--agent',opposite,'--pi',str(r/'bin'/opposite),'--no-session','--port',str(peer_port),'--cwd',str(work)]
 peer_log=open(out/'opposite-server.log','wb');peer=subprocess.Popen(peer_args,cwd=work,env=env,stdout=peer_log,stderr=peer_log);commands.append({'command':peer_args,'cwd':str(work),'environment':env,'pid':peer.pid})
 original_base=base;base=f'http://127.0.0.1:{peer_port}'
 try:
  for _ in range(60):
   try:
    peer_health=api('/api/health')
    if peer_health.get('agent')==opposite and peer_health.get('ok') is True:break
   except Exception:pass
   pump(.1)
  else:raise AssertionError('opposite backend unavailable')
  before=api('/api/network')
  for action in ['--yes','status','refresh','close','auth on --yes','auth off --yes']:
   command('/remote '+action+' --port '+str(peer_port),'backend mismatch');assert api('/api/network')==before
  frame('backend-mismatch')
 finally:
  try:api('/api/shutdown',{})
  except Exception:pass
  peer.wait(timeout=8);peer_log.close();base=original_base
 # Terminal shutdown must leave the successfully detached localhost server alive.
 send('/remote-fixture-exit');send('\r');host.wait(timeout=8);commands.append({'hostExit':host.returncode});assert api('/api/health')['agent']==a.host
 stopped=api('/api/shutdown',{});time.sleep(.5)
 for _ in range(30):
  try:os.kill(serverpid,0)
  except ProcessLookupError:break
  time.sleep(.1)
 else:raise AssertionError('server survived explicit shutdown')
 (out/'result.json').write_text(json.dumps({'passed':True,'agent':a.host,'networkBoundary':'loopback-only namespace; real wildcard open/close; no LAN URL exists','browser':browser_state,'sessionFiles':[str(x) for x in sessions]},indent=2))
except BaseException:
 (out/'failure.txt').write_text(traceback.format_exc());raise
finally:
 if master is not None:
  pump(.2);(out/'complete.ansi').write_bytes(raw)
 if host is not None and host.poll() is None:
  os.killpg(host.pid,signal.SIGTERM)
  try:host.wait(timeout=5)
  except subprocess.TimeoutExpired:os.killpg(host.pid,signal.SIGKILL)
 if serverpid:
  try:api('/api/shutdown',{})
  except Exception:pass
 provider.shutdown();provider.server_close()
 for name,value in [('commands',commands),('http',http_records),('provider',requests),('provenance',{'columns':140,'rows':50,'frames':frames,'environment':env})]:
  (out/(name+'.json')).write_text(json.dumps(value,indent=2))
