"""Verify CD through a real host PTY and a loopback-only scripted provider."""
import argparse,fcntl,hashlib,http.server,json,os,pty,select,signal,struct,subprocess,tempfile,termios,threading,time
from pathlib import Path
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--package',type=Path,required=True)
p.add_argument('--out',type=Path,required=True)
p.add_argument('--host',choices=['omp','pi'],default='omp')
p.add_argument('--executable',required=True)
p.add_argument('--stock-control',action='store_true')
a=p.parse_args()
OUT=a.out.resolve();OUT.mkdir(parents=True,exist_ok=True)
SCRATCH=Path(tempfile.mkdtemp(prefix='cd-host-'))
REQUESTS=[];COMMANDS=[];CHECKS=[];FRAMES=[]
class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        REQUESTS.append({'path': self.path, 'body': body})
        messages = body['messages']
        last = messages[-1]
        content = last.get('content', '')
        if isinstance(content, list):
            content = '\n'.join(p.get('text', '') for p in content)
        if last['role'] == 'tool':
            delta = {'role': 'assistant', 'content': 'FIXTURE_READ_RESULT: ' + str(content)}
            finish = 'stop'
        elif 'FIXTURE_READ' in str(content):
            delta = {'role': 'assistant', 'tool_calls': [{'index': 0, 'id': 'fixture-read', 'type': 'function',
                'function': {'name': 'read', 'arguments': json.dumps({'path': 'marker.txt'})}}]}
            finish = 'tool_calls'
        else:
            delta = {'role': 'assistant', 'content': 'SCRIPTED_ACK ' + str(content).split('\n')[-1]}
            finish = 'stop'
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for change, reason in [(delta, None), ({}, finish)]:
            frame = {'id': 'chatcmpl-cd-fixture', 'object': 'chat.completion.chunk', 'created': int(time.time()),
                     'model': 'local-model', 'choices': [{'index': 0, 'delta': change, 'finish_reason': reason}]}
            self.wfile.write(('data: ' + json.dumps(frame) + '\n\n').encode())
        self.wfile.write(b'data: [DONE]\n\n')
        self.wfile.flush()

FIXTURE = Path(__file__).with_name('host-observer.ts').read_text()

class Terminal:
    def __init__(self, label, env, cwd, argv):
        self.label, self.raw, self.actions = label, bytearray(), []
        self.env, self.cwd, self.argv = env, cwd, argv
        self.master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
        self.process = subprocess.Popen(argv, cwd=cwd, env=env, stdin=slave, stdout=slave, stderr=slave, start_new_session=True)
        os.close(slave)

    def drain(self, seconds=0.1):
        until = time.monotonic() + seconds
        while time.monotonic() < until:
            if select.select([self.master], [], [], min(0.1, max(0, until - time.monotonic())))[0]:
                try:
                    data = os.read(self.master, 65536)
                except OSError:
                    return
                if not data:
                    return
                self.raw.extend(data)
                if b'\x1b[6n' in data:
                    os.write(self.master, b'\x1b[1;1R')

    def until(self, text, start=0):
        deadline = time.monotonic() + (60 if text == "CD_PACKAGE_FIXTURE_READY" else 25)
        while text.encode() not in self.raw[start:]:
            if self.process.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError(self.label + ' did not display ' + text)
            self.drain()
        # The fixture event can precede the host's final startup paint.
        self.drain(1.5 if text == "CD_PACKAGE_FIXTURE_READY" else 0.3)

    def send(self, text):
        start = len(self.raw)
        self.actions.append({'input': text})
        os.write(self.master, (text + '\r').encode())
        self.drain(0.2)
        return start

    def frame(self, name):
        (OUT / (name + '.ansi')).write_bytes(self.raw)
        FRAMES.append({'raw': name + '.ansi', 'png': name + '.png'})

    def finish(self):
        error = None
        try:
            self.send('/fixture-exit')
            deadline = time.monotonic() + 10
            while self.process.poll() is None and time.monotonic() < deadline:
                self.drain(0.1)
            self.process.wait(timeout=1)
            self.drain(0.2)
            if self.process.returncode != 0:
                raise RuntimeError('OMP exited ' + str(self.process.returncode))
        except Exception as exc:
            error = str(exc)
            raise
        finally:
            if self.process.poll() is None:
                os.killpg(self.process.pid, signal.SIGKILL)
                self.process.wait(timeout=5)
            os.close(self.master)
            (OUT / (self.label + '.ansi')).write_bytes(self.raw)
            COMMANDS.append({'argv': self.argv, 'cwd': str(self.cwd), 'environment': self.env,
                             'exitCode': self.process.returncode, 'actions': self.actions, 'error': error})


def setup(label,server,home=None,session_path=None,launch_cwd=None):
 base=SCRATCH/label;base.mkdir()
 home=home or base/'home';home.mkdir(exist_ok=True)
 source,target=base/'source',base/'target parent/deep/target directory'
 source.mkdir();target.mkdir(parents=True)
 (source/'only-source').mkdir();(target/'only-target').mkdir()
 for name in ["O'Brien", "team's docs", 'dir\\back', 'literal"quote']:(source/name).mkdir()
 (source/'marker.txt').write_text('SOURCE_DIRECTORY_MARKER\n')
 (target/'marker.txt').write_text('TARGET_DIRECTORY_MARKER\n')
 agent=home/('.omp/agent' if a.host=='omp' else '.pi/agent');agent.mkdir(parents=True,exist_ok=True)
 settings={'offline':True,'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'composer':{'predictions':False}}
 (agent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
 provider={'api':'openai-completions','baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'fixture-not-a-secret','models':[{'id':'local-model','name':'CD loopback fixture','contextWindow':32768,'maxTokens':1024,'reasoning':False,'input':['text']}]}
 (agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps({'providers':{'fixture':provider}}))
 extension=base/'fixture.ts'
 entry=a.package.resolve()/('omp.ts' if a.host=='omp' else 'index.ts')
 extension.write_text(FIXTURE.replace('HOST_SDK','@oh-my-pi/pi-coding-agent' if a.host=='omp' else '@earendil-works/pi-coding-agent'))
 env={'HOME':str(home),'XDG_CONFIG_HOME':str(home/'.config'),'XDG_CACHE_HOME':str(home/'.cache'),'XDG_DATA_HOME':str(home/'.local/share'),'PATH':'/usr/bin:/bin','TMPDIR':os.environ['TMPDIR'],'TERM':'xterm-256color','COLORTERM':'truecolor','LANG':'C.UTF-8','OMP_SKIP_SETUP':'1','PI_SKIP_VERSION_CHECK':'1','PI_CD_HISTORY_STORE_PATH':str(home/'history.json'),'EVIDENCE':str(OUT),'PYTHONDONTWRITEBYTECODE':'1','RUN_LABEL':label,'FIXTURE_HOST':a.host,'PI_CODING_AGENT_DIR':str(agent)}
 flags=['--no-extensions','--no-skills','--no-context-files','--model','fixture/local-model','-e',str(entry),'-e',str(extension)]
 if a.host=='omp':flags+=['--offline','--no-rules','--no-lsp','--no-title','--motion','none']
 if session_path:flags+=['--session',session_path]
 return Terminal(label,env,launch_cwd or source,[a.executable]+flags),source,target,home

def command(t,text,expected=None):
 start=len(t.raw)
 # Escape dismisses fuzzy autocomplete before submitting the exact command.
 t.actions.append({'input':text,'dismissCompletions':True})
 os.write(t.master,text.encode());t.drain(.8);os.write(t.master,b'\x1b');t.drain(1.2);os.write(t.master,b'\r')
 if expected:
  if expected.startswith('evidence:'):
   deadline=time.monotonic()+25
   while True:
    try:
     json.loads((OUT/(expected.split(':',1)[1]+'.json')).read_text());break
    except (FileNotFoundError,json.JSONDecodeError):
     if time.monotonic()>deadline:raise RuntimeError('Missing complete fixture evidence '+expected)
     t.drain(.1)
   t.drain(.3)
  elif a.host=='pi' and expected=='cd →':
   t.until('\x1b]0;π - ',start)
   t.drain(.5)
  else:t.until(expected,start)
 else:t.drain(.6)
 return start

def completion(t,text,expected,frame):
 start=len(t.raw)
 t.actions.append({'typeWithoutDispatch':text,'expectCompletion':expected})
 os.write(t.master,text.encode());t.until(expected,start)
 t.frame(frame)
 os.write(t.master,b'\x1b');t.drain(1.2);os.write(t.master,b'\x15');t.drain(.3)

def read_json(name):return json.loads((OUT/(name+'.json')).read_text())

server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider)
threading.Thread(target=server.serve_forever,daemon=True).start()
error=None
try:
 t,source,target,home=setup('main',server)
 try:
  t.until('CD_PACKAGE_FIXTURE_READY')
  command(t,'/cd '+str(target),'cd cancelled:' if a.stock_control else 'cd →')
  command(t,'/fixture-state empty','SAVED empty')
  empty=read_json('empty')
  assert empty['cwd']==str(source if a.stock_control else target)
  if not a.stock_control:
   assert empty['header']['cwd']==str(target) and empty['messages']==[]
   CHECKS.append({'case':'public persisted empty target','ok':True})
   command(t,'/cd '+os.path.relpath(source,target),'cd →')
  command(t,'ORIGINAL_MAIN_TRANSCRIPT_MARKER','SCRIPTED_ACK ORIGINAL_MAIN_TRANSCRIPT_MARKER')
  if not a.stock_control:
   command(t,'/fixture-branch','evidence:branch')
   branch=read_json('branch');ids=read_json('branch-ids')
   assert branch['liveLeaf']==ids['active'] and branch['leaf']==ids['abandoned']
   assert 'ACTIVE_BRANCH_MARKER' in json.dumps(branch['liveBranch'])
   assert 'DISCARDED_BRANCH_MARKER' not in json.dumps(branch['liveBranch'])
  command(t,'/cd --add project "'+str(target)+'"','Added /cd project')
  command(t,'/cd-refresh','Reloaded /cd store')
  history_before=json.loads((home/'history.json').read_text())
  command(t,'/fixture-state before-cancel','SAVED before-cancel')
  command(t,'/fixture-veto','VETO true')
  command(t,'/cd project','cd cancelled:')
  command(t,'/fixture-state cancelled','SAVED cancelled')
  cancelled=read_json('cancelled');before_cancel=read_json('before-cancel')
  assert cancelled==before_cancel
  assert json.loads((home/'history.json').read_text())==history_before
  CHECKS.append({'case':'native veto preserves source and history without success','ok':True})
  command(t,'/fixture-veto','VETO false')
  command(t,'/fixture-state before-fork','SAVED before-fork')
  before_fork=read_json('before-fork')
  (OUT/'source-before-fork.jsonl').write_bytes(Path(before_fork['file']).read_bytes())
  command(t,'/cd project','cd cancelled:' if a.stock_control else 'cd →')
  assert hashlib.sha256(Path(before_fork['file']).read_bytes()).hexdigest()==before_fork['sha256']
  (OUT/'source-after-fork.jsonl').write_bytes(Path(before_fork['file']).read_bytes())
  if not a.stock_control:
   completion(t,'/cd only-','only-target','04-immediate-target-completion')
   completion(t,'/cd --add child only-','only-target','05-add-target-completion')
   completion(t,'/cd ','..','06-target-parent-completion')
  command(t,'/fixture-state fork','SAVED fork')
  active=read_json('fork')
  assert active['cwd']==str(source if a.stock_control else target)
  assert 'ORIGINAL_MAIN_TRANSCRIPT_MARKER' in json.dumps(active['messages'])
  if not a.stock_control:
   assert active['messages']==[entry['message'] for entry in before_fork['liveBranch'] if entry['type']=='message']
   assert 'ACTIVE_BRANCH_MARKER' in json.dumps(active['messages'])
   assert 'ACTIVE_ASSISTANT_BRANCH_MARKER' in json.dumps(active['messages'])
   assert 'ABANDONED_ASSISTANT_BRANCH_MARKER' not in json.dumps(active['messages'])
   assert 'DISCARDED_BRANCH_MARKER' not in json.dumps(active['messages'])
   if a.host=='omp':assert Path(active['artifacts'],'cd-fixture.txt').read_text()=='SESSION_RESOURCE_MARKER'
  t.frame('01-fork-and-cwd')
  first=len(REQUESTS)
  command(t,'FIXTURE_READ','FIXTURE_READ_RESULT:')
  delivered=json.dumps(REQUESTS[first:])
  assert 'ORIGINAL_MAIN_TRANSCRIPT_MARKER' in delivered
  if not a.stock_control:
   assert 'ACTIVE_BRANCH_MARKER' in delivered and 'ACTIVE_ASSISTANT_BRANCH_MARKER' in delivered
   assert 'DISCARDED_BRANCH_MARKER' not in delivered and 'ABANDONED_ASSISTANT_BRANCH_MARKER' not in delivered
  assert ('SOURCE_DIRECTORY_MARKER' if a.stock_control else 'TARGET_DIRECTORY_MARKER') in delivered
  assert ('TARGET_DIRECTORY_MARKER' if a.stock_control else 'SOURCE_DIRECTORY_MARKER') not in delivered
  t.frame('02-real-relative-read')
  command(t,'/fixture-state appended','SAVED appended')
  after=read_json('appended')
  assert 'FIXTURE_READ' in json.dumps(after['messages'])
  CHECKS.append({'case':'stock rejection control' if a.stock_control else 'fork, target built-in read, retained context, append and disk reopen','ok':True})
  if not a.stock_control:
   command(t,'/fixture-external '+before_fork['file'],'evidence:external-'+hashlib.sha256(before_fork['file'].encode()).hexdigest()[:12])
   completion(t,'/cd only-','only-source','07-external-source-completion')
   command(t,'/fixture-external '+after['file'],'evidence:external-'+hashlib.sha256(after['file'].encode()).hexdigest()[:12])
   completion(t,'/cd only-','only-target','08-external-target-completion')
   CHECKS.append({'case':'earlier assistant branch via navigateTree; immediate and native external completion/status sync','ok':True})
   command(t,'/cd .','Already in')
   command(t,'/cd zzz-no-such-directory','no directory or alias matched')
   command(t,'/cd '+os.path.relpath(source,target),'cd →')
   before=json.loads((home/'history.json').read_text())
   command(t,'/cd')
   t.frame('03-ranked-picker')
   os.write(t.master,b'\x1b');t.drain(.4)
   assert json.loads((home/'history.json').read_text())==before
   command(t,'/cd')
   selection_start=len(t.raw)
   os.write(t.master,b'\r');t.until('\x1b]0;π - target directory' if a.host=='pi' else 'cd →',selection_start)
   command(t,'/fixture-state picker','SAVED picker')
   assert read_json('picker')['cwd']==str(target)
   CHECKS.append({'case':'already-current, nonexistent, picker cancel and ranked alias selection','ok':True})
 finally:t.finish()
 if not a.stock_control:
  t2,_,_,_=setup('restart',server,home)
  try:
   t2.until('CD_PACKAGE_FIXTURE_READY')
   command(t2,'/cd --status','1 aliases')
   command(t2,'/cd project','cd →')
   command(t2,'/fixture-state restarted','SAVED restarted')
   assert read_json('restarted')['cwd']==str(target)
   CHECKS.append({'case':'history and alias across process restart','ok':True})
  finally:t2.finish()
  literal,lit_source,lit_target,_=setup('literal',server)
  try:
   literal.until('CD_PACKAGE_FIXTURE_READY')
   for index,name in enumerate(["O'Brien", "team's docs", 'dir\\back', 'literal"quote']):
    command(literal,'/cd '+name,'cd →')
    command(literal,'/fixture-state literal-'+str(index),'SAVED literal-'+str(index))
    assert read_json('literal-'+str(index))['cwd']==str(lit_source/name)
    command(literal,'/cd '+str(lit_source),'cd →')
   command(literal,'/cd "'+str(lit_source/"team's docs")+'"','cd →')
   command(literal,'/fixture-state literal-quoted','SAVED literal-quoted')
   assert read_json('literal-quoted')['cwd']==str(lit_source/"team's docs")
   CHECKS.append({'case':'literal apostrophe, spaces, backslash, quote and quoted fallback','ok':True})
  finally:literal.finish()
  root,root_source,root_target,_=setup('root',server)
  try:
   root.until('CD_PACKAGE_FIXTURE_READY')
   command(root,'ORIGINAL_MAIN_TRANSCRIPT_MARKER','SCRIPTED_ACK ORIGINAL_MAIN_TRANSCRIPT_MARKER')
   command(root,'/fixture-root','evidence:root-live')
   state=read_json('root-live');assert state['liveLeaf'] is None and state['liveBranch']==[]
   source_hash=state['sha256']
   command(root,'/cd '+str(root_target),'cd →')
   command(root,'/fixture-state root-fork','SAVED root-fork')
   state=read_json('root-fork');assert state['messages']==[] and state['cwd']==str(root_target)
   assert hashlib.sha256(Path(read_json('root-live')['file']).read_bytes()).hexdigest()==source_hash
   if a.host=='omp':assert Path(state['artifacts'],'cd-fixture.txt').read_text()=='SESSION_RESOURCE_MARKER'
   first=len(REQUESTS)
   command(root,'ROOT_BRANCH_NEXT_REQUEST','SCRIPTED_ACK ROOT_BRANCH_NEXT_REQUEST')
   assert 'ORIGINAL_MAIN_TRANSCRIPT_MARKER' not in json.dumps(REQUESTS[first:])
   assert 'ROOT_NAVIGATION_USER' not in json.dumps(REQUESTS[first:]) and 'ROOT_NAVIGATION_ASSISTANT' not in json.dumps(REQUESTS[first:])
   root.frame('09-root-fork-no-resurrection')
   CHECKS.append({'case':'null root selection durable empty context, resources and source bytes; next real provider request','ok':True})
  finally:root.finish()
  reopened,_,_,_=setup('reopen',server,home,after['file'],target)
  try:
   reopened.until('CD_PACKAGE_FIXTURE_READY')
   command(reopened,'/fixture-state reopened','SAVED reopened')
   state=read_json('reopened')
   assert state['file']==after['file'] and state['cwd']==str(target)
   assert 'ORIGINAL_MAIN_TRANSCRIPT_MARKER' in json.dumps(state['messages'])
   assert state['messages']==after['messages']
   assert 'FIXTURE_READ' in json.dumps(state['messages'])
   command(reopened,'APPEND_AFTER_PROCESS_REOPEN','SCRIPTED_ACK APPEND_AFTER_PROCESS_REOPEN')
   command(reopened,'/fixture-state reopened-appended','SAVED reopened-appended')
   assert 'APPEND_AFTER_PROCESS_REOPEN' in json.dumps(read_json('reopened-appended')['messages'])
   CHECKS.append({'case':'real host process reopen and subsequent append','ok':True})
  finally:reopened.finish()
except Exception as exc:
 error=str(exc);raise
finally:
 server.shutdown();server.server_close()
 (OUT/'requests.json').write_text(json.dumps(REQUESTS,indent=2))
 (OUT/'commands.json').write_text(json.dumps(COMMANDS,indent=2))
 (OUT/'checks.json').write_text(json.dumps(CHECKS,indent=2))
 (OUT/'provenance.json').write_text(json.dumps({'host':a.host,'executable':a.executable,'executableSha256':hashlib.sha256(Path(a.executable).resolve().read_bytes()).hexdigest(),'columns':140,'rows':52,'frames':FRAMES,'error':error,'scratch':str(SCRATCH),'stockControl':a.stock_control,'package':str(a.package.resolve()),'sourceSha256':{str(p.relative_to(a.package)):hashlib.sha256(p.read_bytes()).hexdigest() for p in a.package.rglob('*') if p.is_file() and 'node_modules' not in p.parts},'checks':CHECKS},indent=2))
print(json.dumps({'ok':True,'checks':len(CHECKS),'out':str(OUT)}))
