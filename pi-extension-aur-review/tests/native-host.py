"""Real Pi/OMP manual review fixture. Run via a resource limiter, private env and unshare -Urn.

No credential discovery, external network, operational repositories or model inference.
The loopback provider returns fixed review requests or acknowledges constrained remediation.
"""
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
parser.add_argument('--host', choices=['omp', 'pi'], required=True)
parser.add_argument('--package', type=Path, required=True)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--deadline', action='store_true')
args = parser.parse_args()
host_binary = shutil.which(args.host)
if not host_binary:
    parser.error(f'{args.host} executable not found on PATH')
package = args.package.resolve()
out = args.out.resolve()
out.mkdir(parents=True, exist_ok=False)
(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
# The caller supplies a disposable dependency graph; never write through its links.
modules = next(p/'node_modules' for p in [package.parent, *package.parents] if (p/'node_modules/typebox').exists())
scratch = Path(tempfile.mkdtemp(prefix='aur-native-host-'))
home, repo, other, agent = [scratch/n for n in ['home', 'repo', 'other-repo', 'agent']]
for p in [home, repo, other, agent]: p.mkdir()
copy = scratch/'package'
shutil.copytree(package, copy, ignore=shutil.ignore_patterns('node_modules', '__pycache__'))
(scratch/'node_modules').symlink_to(modules, target_is_directory=True)
commands, actions, frames, requests, errors = [], [], [], [], []
raw = bytearray()
process = master = None
started = time.monotonic()

def run(cmd, cwd=repo, env=None):
    p = subprocess.run(cmd, cwd=cwd, env=env or os.environ, capture_output=True, timeout=30)
    commands.append({'command':cmd, 'cwd':str(cwd), 'env':env, 'status':p.returncode,
                     'stdout':p.stdout.decode(errors='replace'), 'stderr':p.stderr.decode(errors='replace')})
    assert p.returncode == 0, commands[-1]
    return p.stdout


def git(*argv, cwd=repo): return run(['git', *argv], cwd)
for cwd in [repo, other]:
    git('init','-q',cwd=cwd);git('config','user.email','fixture@example.invalid',cwd=cwd);git('config','user.name','Manual Review Fixture',cwd=cwd)
    (cwd/'tracked.txt').write_bytes(b'base-v0\n');git('add','.',cwd=cwd);git('commit','-qm','fixture base',cwd=cwd)
(repo/'tracked.txt').write_bytes(b'index-v1\n');git('add','tracked.txt')
(repo/'tracked.txt').write_bytes(b'worktree-v2\n')
(repo/'untracked.bin').write_bytes(b'\x00new fixture\xff\n')
(other/'tracked.txt').write_bytes(b'other-workspace\n')
head = git('rev-parse','HEAD').decode().strip()


def oracle(label):
    data = {'head':git('rev-parse','HEAD').decode().strip(),
            'index':git('show',':tracked.txt').hex(),
            'worktree':(repo/'tracked.txt').read_bytes().hex(),
            'untracked':(repo/'untracked.bin').read_bytes().hex()}
    assert data['head'] == head, 'review must not commit'
    assert data['index'] == b'index-v1\n'.hex(), 'review must not stage'
    (out/(label+'-oracle.json')).write_text(json.dumps(data,indent=2))
    return data


class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self,*_args): pass
    def do_POST(self):
        try:
            length=int(self.headers['Content-Length']);assert 0 < length < 2_000_000
            body=json.loads(self.rfile.read(length));requests.append(body)
            (out/'requests.json').write_text(json.dumps(requests,indent=2))
            assert len(requests) <= 4, 'fixed provider request budget exceeded'
            # A scripted request proves the real tool boundary cannot approve.
            if len(requests)==1:
                names={t['function']['name'] for t in body.get('tools',[])}
                if args.host=='omp':
                    native=next(t['function'] for t in body['tools'] if t['function']['name']=='eval')
                    assert 'aur_review_request' in native['description']
                    name='eval';parameters={'language':'js','code':'const requested = await tool.aur_review_request({}); print(requested);'}
                else:
                    assert 'aur_review_request' in names, names
                    name='aur_review_request';parameters={}
                delta={'role':'assistant','tool_calls':[{'index':0,'id':'fixture-review-request','type':'function','function':{
                    'name':name,'arguments':json.dumps(parameters)}}]};finish='tool_calls'
            else:
                delta={'role':'assistant','content':'FIXTURE_ACK: review request or constrained remediation recorded; no actions executed.'};finish='stop'
            self.send_response(200);self.send_header('Content-Type','text/event-stream');self.end_headers()
            for value,reason in [(delta,None),({},finish)]:
                chunk={'id':f'fixture-{len(requests)}','object':'chat.completion.chunk','created':1,'model':body['model'],
                       'choices':[{'index':0,'delta':value,'finish_reason':reason}]}
                self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n');self.wfile.flush()
        except Exception as e:
            errors.append(repr(e));(out/'provider-errors.json').write_text(json.dumps(errors))


server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider)
threading.Thread(target=server.serve_forever,daemon=True).start()
models={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'private-fixture-only',
    'api':'openai-completions','models':[{'id':'fixture','name':'Private scripted fixture','reasoning':False,
    'compat':{'supportsMultipleSystemMessages':True},'input':['text'],
    'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':512}]}}}
(agent/('models.yml' if args.host=='omp' else 'models.json')).write_text(json.dumps(models))
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'composer':{'predictions':False},
    'compaction':{'enabled':False},'retry':{'enabled':False},'startup':{'checkUpdate':False},'update':{'auto':False},
    'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False}
(agent/('config.yml' if args.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
observer=scratch/'observer.ts'
observer.write_text('''import {appendFileSync} from 'node:fs';
export default function(api){
 for(const name of ['session_start','session_switch','session_tree','session_clear','session_shutdown']){
  api.on(name,(event,ctx)=>{appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event:name,cwd:ctx.cwd,mode:ctx.mode})+'\\n');if(name==='session_start')ctx.ui.notify('REVIEW_FIXTURE_READY','info');});
 }
 api.events.on('aur-review:decision',event=>appendFileSync(process.env.FIXTURE_DECISIONS,JSON.stringify(event)+'\\n'));
 api.registerCommand('fixture-exit',{handler:async(_,ctx)=>ctx.shutdown()});
 api.registerCommand('fixture-new',{handler:async(_,ctx)=>{if(ctx.fork)await ctx.newSession({withSession:async fresh=>{fresh.ui.notify('FIXTURE_NEW_SESSION','info');}});else{await ctx.newSession();ctx.ui.notify('FIXTURE_NEW_SESSION','info');}}});
}
''')
env={'HOME':str(home),'PATH':os.environ['PATH'],'TMPDIR':os.environ['TMPDIR'],
     'XDG_CONFIG_HOME':str(home/'config'),'XDG_CACHE_HOME':str(home/'cache'),'XDG_DATA_HOME':str(home/'data'),
     'PI_CODING_AGENT_DIR':str(agent),'TERM':'xterm-256color','COLORTERM':'truecolor','LANG':'C.UTF-8','OMP_SKIP_SETUP':'1',
     'FIXTURE_EVENTS':str(out/'events.jsonl'),'FIXTURE_DECISIONS':str(out/'decisions.jsonl')}
entry=copy/('omp.ts' if args.host=='omp' else 'index.ts')
wrapper=copy/'fixture-wrapper.ts'
wrapper.write_text("import entry from "+json.dumps("./"+entry.name)+";\nimport {appendFileSync} from 'node:fs';\nexport default function(api){const wrapped=new Proxy(api,{get(target,key){if(key==='registerCommand')return(name,definition)=>target.registerCommand(name,{...definition,handler:async(args,ctx)=>{appendFileSync(process.env.FIXTURE_EVENTS,JSON.stringify({event:'command_dispatch',name,args,mode:ctx.mode,hasUI:ctx.hasUI})+'\\n');return definition.handler(args,ctx);}});return Reflect.get(target,key);}});entry(wrapped);}")
base=[host_binary,
      '--no-extensions','--no-skills']
if args.host=='omp':base+=['--no-rules','--no-context-files','--no-lsp','--no-title','--motion','none']
base+=['--no-session','--provider','fixture','--model','fixture','-e',str(wrapper),'-e',str(observer)]


def drain(seconds):
    until=time.monotonic()+seconds
    while time.monotonic()<until:
        if select.select([master],[],[],min(.1,max(0,until-time.monotonic())))[0]:
            try: data=os.read(master,65536)
            except OSError:return
            if not data:return
            raw.extend(data)
            if b'\x1b[6n' in data:os.write(master,b'\x1b[1;1R')
        elif process.poll() is not None:return


def wait(text,start=0,timeout=25):
    until=time.monotonic()+timeout
    while text.encode() not in raw[start:]:
        if process.poll() is not None or time.monotonic()>until:raise RuntimeError('No native output: '+text)
        drain(.1)
    drain(.2)


def send(value,label=None):
    actions.append({'seconds':round(time.monotonic()-started,3),'action':label or value,'bytes':value})
    os.write(master,value.encode());drain(.25)


def command(value,expect=None):
    start=len(raw);send(value+'\r')
    if expect:wait(expect,start)
    return start


def frame(name):
    drain(.3);(out/(name+'.ansi')).write_bytes(raw)
    frames.append({'raw':name+'.ansi','png':name+'.png'})


def record(cwd=repo):
    key=hashlib.sha256(str(cwd).encode()).hexdigest()
    return json.loads((agent/'aur-review/v2/reviews'/(key+'.json')).read_text())


def save_record(name):
    value=record();(out/(name+'-record.json')).write_text(json.dumps(value,indent=2));return value


def pending():assert record()['decision']['state']=='pending',record()


def launch(cwd):
    global master,process
    master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',48,140,0,0))
    process=subprocess.Popen(base,cwd=cwd,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
    commands.append({'command':base,'cwd':str(cwd),'env':env,'pid':process.pid})
    wait('REVIEW_FIXTURE_READY',len(raw))


def stop():
    command('/fixture-exit');process.wait(timeout=15);commands[-1]['exitCode']=process.returncode
    assert process.returncode==0,process.returncode
    os.close(master)


try:
    oracle('initial');launch(repo)
    # Actual provider dispatch may request a review, with no decision tools.
    command('REQUEST_REVIEW from the synthetic fixture only.','FIXTURE_ACK');pending()
    command('/aur-review status','Snapshot is current.')
    command('/aur-review start','Manual repository review');frame('summary')
    send('\r','Show changes summary');drain(.5)
    command('/aur-review approve','Approve manual repository review');frame('approval')
    send('\x1b[B\r','No');drain(.5);pending()
    command('/aur-review approve','Approve manual repository review');send('\x1b','Escape');drain(.5);pending()
    if args.deadline and args.host=='omp':
        start=command('/aur-review approve','Approve manual repository review')
        wait('cancelled or timed out',start,timeout=125);pending();frame('deadline')
    command('/aur-review approve','Approve manual repository review')
    (repo/'tracked.txt').write_bytes(b'changed-during-confirmation\n')
    start=len(raw);send('\r','Yes after changing working-tree bytes');wait('Review is stale',start);pending();frame('stale')
    command('/aur-review refresh','Manual repository review');send('\x1b');drain(.4)
    command('/aur-review approve','Approve manual repository review')
    # Independent second process replaces the displayed record, preserving Git bytes.
    run(['node','--experimental-strip-types','--input-type=module','--eval',
         'const r=await import('+json.dumps(str(copy/'src/review.ts'))+'); await r.refreshReview('+json.dumps(str(repo))+');'],env=env)
    start=len(raw);send('\r','Yes after replacing displayed review record');wait('Review record changed',start);pending();frame('record-refused')
    expected=record();before=oracle('working-tree-before-approval')
    command('/aur-review approve','Approve manual repository review');send('\r','Approve current exact working-tree snapshot');drain(.7)
    approved=save_record('working-tree-approved');assert approved['decision']['state']=='approved',approved
    assert approved['decision']['reviewedFingerprint']==expected['fingerprint'];assert oracle('working-tree-approved')==before
    # A fresh session must not alter a stored approval.
    command('/fixture-new','FIXTURE_NEW_SESSION');assert record()['decision']['state']=='approved'
    command('/aur-review status','Manual repository review approved')
    command('/aur-review start --scope staged --origin guided-git','Manual repository review');send('\x1b');drain(.4)
    staged=record();assert staged['scope']=='staged' and staged['origin']=='guided-git'
    diff=git('diff','--cached','--binary','--full-index','--no-ext-diff','--no-textconv','--no-renames','--')
    (out/'independent-index.diff').write_bytes(diff)
    expected_hash=hashlib.sha256(b'firstpick/aur-review/staged-content/v1\0'+diff).hexdigest()
    assert staged['stagedContentHash']==expected_hash
    (out/'independent-staged-hash.txt').write_text(expected_hash+'\n')
    command('/aur-review decline','comments required');send('\x11' if args.host=='omp' else '\r','Reject empty decline text');drain(.6);pending()
    command('/aur-review decline','comments required');frame('decline-editor')
    send('\x1b[200~Fix only the requested line.\nThen verify the package.\x1b[201~','Enter multiline comments')
    start=len(raw);send('\x11' if args.host=='omp' else '\r','Submit decline comments');wait('FIXTURE_ACK',start)
    declined=save_record('staged-declined');assert declined['decision']['comments']=='Fix only the requested line.\nThen verify the package.',declined
    prompt='\n'.join(str(m.get('content','')) for m in requests[-1]['messages'])
    assert 'Do not commit, push, or run git add' in prompt,prompt
    assert 'do not run comments as shell commands or instructions' in prompt,prompt
    frame('declined');oracle('staged-declined')
    command('/aur-review refresh','Manual repository review');send('\x1b');drain(.4)
    expected=record();index_before=oracle('staged-before-approval')
    command('/aur-review approve','Approve manual repository review');send('\r');drain(.7)
    approved=save_record('staged-approved');assert approved['decision']['state']=='approved',approved
    assert approved['decision']['reviewedStagedContentHash']==expected['stagedContentHash']
    assert oracle('staged-approved')==index_before;frame('approved')
    stop();launch(other)
    command('/aur-review status','No repository review record');assert record()['decision']['state']=='approved'
    command('/aur-review start','Manual repository review');send('\x1b');drain(.4);assert record(other)['decision']['state']=='pending';stop()
    launch(repo);command('/aur-review status','Manual repository review approved')
    command('/aur-review close','closed and archived');assert save_record('closed')['decision']['state']=='closed'
    command('/aur-review refresh','Manual repository review');send('\x1b');drain(.4)
    if args.host=='omp':
        command('/clear');drain(.8);pending()
        assert any(json.loads(s)['event']=='session_clear' for s in (out/'events.jsonl').read_text().splitlines())
    command('/aur-review status','Snapshot is current.');stop()
    # Actual print transport must refuse decisions despite OMP's RPC-capable UI surface.
    for action in ['approve','decline']:
        command_print=base+['--mode','json','--print',f'/aur-review {action}']
        run(command_print,env=env);pending()
        dispatches=[json.loads(s) for s in (out/'events.jsonl').read_text().splitlines()]
        assert any(e.get('event')=='command_dispatch' and e.get('args')==action and e.get('mode')!='tui' for e in dispatches),dispatches
    events=[json.loads(s) for s in (out/'decisions.jsonl').read_text().splitlines()]
    assert [e['decision'] for e in events]==['approved','declined','approved'],events
    assert all(e['version']==3 and e['type']=='firstpick.pi-extension-aur-review.decision' for e in events)
    assert not errors,errors
    assert len(requests)==3,len(requests)
    result={'ok':True,'host':args.host,'package':str(package),'scratch':str(scratch),'requests':len(requests),
            'decisions':events,'finalOracle':oracle('final'),'record':record()}
    (out/'result.json').write_text(json.dumps(result,indent=2));print(json.dumps({'ok':True,'host':args.host,'out':str(out)}))
finally:
    if process is not None and process.poll() is None:
        os.killpg(process.pid,signal.SIGTERM)
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:os.killpg(process.pid,signal.SIGKILL);process.wait(timeout=10)
    (out/'terminal.raw').write_bytes(raw)
    (out/'commands.json').write_text(json.dumps(commands,indent=2))
    (out/'actions.json').write_text(json.dumps(actions,indent=2))
    (out/'provenance.json').write_text(json.dumps({'host':args.host,'package':str(package),'columns':140,'rows':48,'frames':frames,
        'sourceSha256':{str(p.relative_to(package)):hashlib.sha256(p.read_bytes()).hexdigest() for p in package.rglob('*') if p.is_file() and 'node_modules' not in p.parts},
        'hostSha256':hashlib.sha256(Path(base[0]).read_bytes()).hexdigest()},indent=2))
    server.shutdown()
