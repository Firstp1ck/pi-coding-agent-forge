"""Private actual-host release command regression. Run via env -i unshare -Urn.

The local workflow and every operational PATH executable are denial doubles.
No PKGBUILD is sourced and no real git/package/build/SSH operation is performed.
"""
import argparse, fcntl, hashlib, http.server, json, os, pty, select, shutil, signal, struct, subprocess, tempfile, termios, threading, time
from pathlib import Path

PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--package', type=Path, required=True)
p.add_argument('--utils', type=Path, required=True)
p.add_argument('--host', choices=['omp', 'pi'], required=True)
p.add_argument('--out', type=Path, required=True)
p.add_argument('--baseline', action='store_true')
p.add_argument('--linked', action='store_true')
p.add_argument('--scenario', choices=['full','reopen','shutdown-child','shutdown-idle','shutdown-dialog','cancel-ssh','cancel-create'], default='full')
p.add_argument('--debug', action='store_true', help='Instrument a private diagnostic copy only')
a = p.parse_args()
out = a.out.resolve(); out.mkdir(parents=True, exist_ok=False)
(out/'executed-fixture.py').write_bytes(Path(__file__).read_bytes())
scratch = Path(tempfile.mkdtemp(prefix='release-aur-host-'))
home = scratch/'home'; agent = home/'agent'; agent.mkdir(parents=True)
work = scratch/'work'; work.mkdir(); package = work/'release-aur'
shutil.copytree(a.package, package, ignore=shutil.ignore_patterns('node_modules'))
if a.debug:
    q=package/'omp.ts';s=q.read_text();s='import {appendFileSync} from "node:fs";\nconst trace=(...x:any[])=>appendFileSync(process.env.TRACE!,JSON.stringify(x)+"\\n");\n'+s
    s=s.replace('const close = () => {', 'const close = () => { trace("close",Boolean(finish),Boolean(panel),owned.aborted);')
    s=s.replace('if (!active()) return;', 'trace("widget",key,content?.length,active(),Boolean(panel)); if (!active()) return;')
    s=s.replace('signal.throwIfAborted();\n              finish', 'trace("factory",signal.aborted); signal.throwIfAborted();\n              finish')
    s=s.replace('onTerminalInput: (input:', 'onTerminalInput: (input:')
    s=s.replace('owned.throwIfAborted();', 'trace("input registration",owned.aborted); owned.throwIfAborted();')
    q.write_text(s)
shutil.copytree(a.utils, work/'pi-utils', ignore=shutil.ignore_patterns('node_modules'))
(work/'node_modules/@firstpick').mkdir(parents=True)
(work/'node_modules/@firstpick/pi-utils').symlink_to(work/'pi-utils', target_is_directory=True)
repos = work/'repos'; repos.mkdir()
for name in ['alpha', 'beta']:
    (repos/name/'.git').mkdir(parents=True)
    (repos/name/'PKGBUILD').write_text(f'pkgname={name}\npkgver=1.2.3\npkgrel=1\n')
    (repos/name/'.SRCINFO').write_text(f'pkgbase = {name}\n\tpkgver = 1.2.3\n\tpkgrel = 1\n')
before = {str(q.relative_to(repos)): q.read_bytes().hex() for q in repos.rglob('*') if q.is_file()}
fixture = repos/'aur-release-workflow.sh'
fixture.write_text('''#!/usr/bin/python3
import json,os,sys,time,signal
from pathlib import Path
args=sys.argv[1:]; mode=Path(os.environ['CONTROL']).read_text().strip()
with open(os.environ['CALLS'],'a') as f:f.write(json.dumps({'argv':args,'cwd':os.getcwd(),'root':os.environ.get('PI_AUR_PACKAGES_ROOT'),'source':os.environ.get('PI_AUR_RELEASE_SOURCE'),'packageSources':os.environ.get('PI_AUR_PACKAGE_RELEASE_SOURCES'),'mode':mode,'pid':os.getpid()})+'\\n')
if '--publish' in args:
 with open(os.environ['INTENTS'],'a') as f:f.write(json.dumps({'argv':args,'cwd':os.getcwd(),'intent':'fixture only; no publication'})+'\\n')
if mode=='hang':
 signal.signal(signal.SIGINT,signal.SIG_IGN);signal.signal(signal.SIGTERM,signal.SIG_IGN)
 print('FIXTURE_HANG_READY',flush=True)
 while True:time.sleep(.1)
for i in range(85):print(f'fixture output line {i:03}',flush=True)
print('FIXTURE_OUTPUT_READY',flush=True);time.sleep(4 if mode=='preview' else 1.5)
print('AUR release summary:',flush=True)
print('alpha 1.2.3-1: '+('FAIL independent fixture' if mode=='fail' else 'PASS fixture checks only'),flush=True)
sys.exit(7 if mode=='fail' else 0)
''')
# scriptCommand intentionally invokes bash SCRIPT. Intercept only that exact
# private denial script, while retaining bash semantics for safe shell builtins.
bin_dir = scratch/'bin'; bin_dir.mkdir()
bash = bin_dir/'bash'
bash.write_text('''#!/usr/bin/python3
import os,sys
args=sys.argv[1:]
if args and args[0] in ['-lc','-c']:
 args[0]='-c'
 command=args[1]
 fixture=os.environ['WORKFLOW']
 if fixture in command:args[1]=command.replace('bash '+"'"+fixture+"'",'/usr/bin/python3 '+"'"+fixture+"'")
os.execv('/usr/bin/bash',['bash',*args])
'''); bash.chmod(0o755)
deny = '''#!/usr/bin/python3
import json,os,sys
with open(os.environ['DENIALS'],'a') as f:f.write(json.dumps({'executable':os.path.basename(sys.argv[0]),'argv':sys.argv[1:],'cwd':os.getcwd()})+'\\n')
print('DENIED operational executable',file=sys.stderr);sys.exit(93)
'''
for name in ['git','ssh','ssh-keygen','sudo','pacman','makepkg','pkgctl','makerepropkg','namcap','updpkgsums','curl','wget','npm','xdg-open','wl-copy','xclip','xsel']:
    q=bin_dir/name; q.write_text(deny); q.chmod(0o755)
control=out/'control'; control.write_text('ok')
requests=[]; provider_errors=[]
class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        try:
            size=int(self.headers['Content-Length']); assert 0<size<2_000_000
            body=json.loads(self.rfile.read(size)); requests.append(body); assert len(requests)<=6
            (out/'provider-requests.json').write_text(json.dumps(requests,indent=2)+'\n')
            self.send_response(200); self.send_header('Content-Type','text/event-stream'); self.end_headers()
            for delta,finish in [({'role':'assistant','content':'FIXTURE_REVIEW_RECORDED; no operational action.'},None),({},'stop')]:
                chunk={'id':'release-fixture','object':'chat.completion.chunk','created':1,'model':body['model'],'choices':[{'index':0,'delta':delta,'finish_reason':finish}]}
                self.wfile.write(('data: '+json.dumps(chunk)+'\n\n').encode())
            self.wfile.write(b'data: [DONE]\n\n'); self.wfile.flush()
        except Exception as exc: provider_errors.append(repr(exc)); self.send_error(500)
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),Provider)
threading.Thread(target=server.serve_forever,daemon=True).start()
settings={'disabledProviders':['ollama','llama.cpp','lm-studio','apple'],'composer':{'predictions':False},'compaction':{'enabled':False},'retry':{'enabled':False},'startup':{'checkUpdate':False},'update':{'auto':False},'marketplace':{'autoUpdate':'off'},'enableInstallTelemetry':False}
models={'providers':{'fixture':{'baseUrl':f'http://127.0.0.1:{server.server_port}/v1','apiKey':'private-fixture-only','api':'openai-completions','models':[{'id':'fixture','name':'Private release denial fixture','reasoning':False,'input':['text'],'cost':{'input':0,'output':0,'cacheRead':0,'cacheWrite':0},'contextWindow':128000,'maxTokens':512}]}}}
(agent/('config.yml' if a.host=='omp' else 'settings.json')).write_text(json.dumps(settings))
(agent/('models.yml' if a.host=='omp' else 'models.json')).write_text(json.dumps(models))
observer=work/'observer.ts'
observer.write_text('''import {appendFileSync,writeFileSync} from "node:fs";
export default function(pi){
 for(const name of ["session_start","session_tree","session_clear","session_switch","session_branch","session_shutdown"])
 pi.on(name,(event,ctx)=>{appendFileSync(process.env.EVENTS,JSON.stringify({name,event})+"\\n");if(name==="session_start")ctx.ui.notify("RELEASE_FIXTURE_READY","info");});
 pi.registerCommand("fixture-arm",{description:"Schedule private session transition",handler:async(kind,ctx)=>{
 const entry=ctx.sessionManager.getBranch().find(e=>kind==="branch"?e.type==="message"&&e.message.role==="user":e.type==="model_change");
 ctx.setTimeout(async()=>{if(kind==="tree")await ctx.navigateTree(entry.id,{summarize:false});else if(kind==="switch"||kind==="switch-create")await ctx.newSession();else if(kind==="branch")await ctx.branch(entry.id);else if(kind==="shutdown"){ctx.shutdown();return;}ctx.ui.setEditorText("");ctx.ui.notify("FIXTURE_TRANSITION_"+kind,"info");},kind==="switch-create"?6000:3500);
 ctx.ui.notify("FIXTURE_ARMED","info");}});
 pi.registerCommand("fixture-state",{description:"Inspect private composer",handler:async(_,ctx)=>{writeFileSync(process.env.STATE,JSON.stringify({editor:ctx.ui.getEditorText(),branch:ctx.sessionManager.getBranch()}));ctx.ui.notify("FIXTURE_STATE_SAVED","info");}});
 pi.registerCommand("fixture-exit",{description:"Exit private fixture",handler:async(_,ctx)=>ctx.shutdown()});
}
''')
env={k:v for k,v in os.environ.items() if k in ['TMPDIR','LANG','TZ','PYTHONDONTWRITEBYTECODE','DO_NOT_TRACK']}
env.update(PATH=str(bin_dir)+':/usr/bin:/bin',HOME=str(home),XDG_CONFIG_HOME=str(home/'config'),XDG_DATA_HOME=str(home/'data'),XDG_CACHE_HOME=str(home/'cache'),PI_CODING_AGENT_DIR=str(agent),TERM='xterm-256color',COLORTERM='truecolor',OMP_SKIP_SETUP='1',PI_SKIP_VERSION_CHECK='1',PI_AI_CODEX_CLIENT_VERSION='0.169.0',CONTROL=str(control),CALLS=str(out/'calls.jsonl'),INTENTS=str(out/'publish-intents.jsonl'),DENIALS=str(out/'denials.jsonl'),WORKFLOW=str(fixture),EVENTS=str(out/'events.jsonl'))
env['TRACE']=str(out/'debug.jsonl')
env['STATE']=str(out/'state.json')
host=OMP_BIN if a.host=='omp' else PI_BIN
if a.linked:
    result=subprocess.run([host,'plugin','link',str(package)],cwd=work,env=env,capture_output=True,text=True,timeout=25)
    (out/'link.json').write_text(json.dumps({'argv':[host,'plugin','link',str(package)],'cwd':str(work),'env':env,'status':result.returncode,'stdout':result.stdout,'stderr':result.stderr},indent=2))
    assert result.returncode==0,result.stderr
command=[host,'--no-skills','--no-context-files','--model','fixture/fixture','--thinking','off','--tools','read','-e',str(observer)]
if not a.linked:command+=['--no-extensions','-e',str(package/('index.ts' if a.baseline or a.host=='pi' else 'omp.ts'))]
if a.host=='omp': command+=['--offline','--no-lsp','--no-title','--no-rules','--motion','none']
raw=bytearray(); actions=[]; frames=[]; assertions=[]; master=None; proc=None; failure=None; status=None; start=time.monotonic()
def drain(seconds=.15):
    deadline=time.monotonic()+seconds
    while time.monotonic()<deadline:
        if time.monotonic()-start>170: raise TimeoutError('170s fixture deadline')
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
    drain(.3)
def send(text):
    actions.append({'seconds':round(time.monotonic()-start,3),'send':text}); os.write(master,text.encode()); drain(.25)
def frame(name):
    (out/(name+'.ansi')).write_bytes(raw);frames.append({'raw':name+'.ansi','png':name+'.png'})
def wait_exit(timeout=12):
    deadline=time.monotonic()+timeout
    # Keep draining the PTY while the host flushes its terminal restoration.
    while proc.poll() is None:
        if time.monotonic()>deadline:raise TimeoutError('Host exit deadline')
        drain(.1)
    return proc.returncode
def calls():return [json.loads(x) for x in (out/'calls.jsonl').read_text().splitlines()] if (out/'calls.jsonl').exists() else []
def intents():return [json.loads(x) for x in (out/'publish-intents.jsonl').read_text().splitlines()] if (out/'publish-intents.jsonl').exists() else []
def run(text,expected):
    offset=len(raw);send(text+'\r');until(expected,offset);return offset
try:
    master,slave=pty.openpty();fcntl.ioctl(slave,termios.TIOCSWINSZ,struct.pack('HHHH',48,140,0,0))
    proc=subprocess.Popen(command,cwd=repos,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True);os.close(slave)
    until('RELEASE_FIXTURE_READY')
    if a.scenario!='full':
        assert a.host=='omp'
        if a.scenario=='reopen':
            run('/release-aur plan alpha --no-agent-review','release-aur plan completed');drain(1);send('\x1b');drain(.5)
            control.write_text('hang');run('/release-aur plan alpha --no-agent-review','FIXTURE_HANG_READY')
            pid=calls()[-1]['pid'];send('\x1b')
            run('/release-aur logs','Select release-aur log');send('\r');drain(.5);frame('r1-saved-log-during-running');send('\x1b');drain(.3)
            offset=len(raw);send('/release-aur toggle\r');drain(.7)
            reopened=b'release-aur output / saved log' in raw[offset:]
            alive=Path('/proc/'+str(pid)).exists()
            (out/'reopen-oracle.json').write_text(json.dumps({'pid':pid,'aliveAtToggle':alive,'reopened':reopened}))
            assert alive and reopened, 'Running output must reopen after inspecting a saved log'
            frame('r1-running-reopened-after-saved-log');send('\x03');until('release-aur aborted',offset,timeout=8)
            assert not Path('/proc/'+str(pid)).exists();run('/fixture-exit','');wait_exit()
        elif a.scenario in ['cancel-ssh','cancel-create','shutdown-dialog']:
            kind='shutdown' if a.scenario=='shutdown-dialog' else 'switch-create' if a.scenario=='cancel-create' else 'switch'
            run('/fixture-arm '+kind,'FIXTURE_ARMED')
            if a.scenario=='cancel-ssh':run('/release-aur-setup ssh','Set up AUR SSH publishing access?')
            elif a.scenario=='cancel-create':
                run('/release-aur create alpha --push --no-agent-review','Create/converge AUR package repository?');send('\r');until('Publish newly created/converged AUR package?')
            else:run('/release-aur publish alpha --no-update-release','Publish to AUR?')
            frame('r1-'+a.scenario)
            if kind=='shutdown':wait_exit()
            else:
                until('FIXTURE_TRANSITION_'+kind);drain(1.5);send('\x03');drain(.5);run('/fixture-exit','');wait_exit()
            logs=list((home/'.pi/agent/release-aur-logs').glob('*.log'))
            expected=[] if a.scenario=='cancel-ssh' else ['cancelled-create-push' if a.scenario=='cancel-create' else 'cancelled-publish-preflight']
            statuses=[next(line.removeprefix('status=') for line in q.read_text().splitlines() if line.startswith('status=')) for q in logs]
            (out/'cancellation-oracle.json').write_text(json.dumps({'expected':expected,'actual':statuses}))
            assert statuses==expected,(statuses,expected)
            assert not intents();assert not (home/'.ssh').exists()
            (out/'saved-logs').mkdir()
            for q in logs:shutil.copyfile(q,out/'saved-logs'/q.name)
        else:
            pid=None
            if a.scenario=='shutdown-child':
                control.write_text('hang');run('/release-aur plan alpha --no-agent-review','FIXTURE_HANG_READY')
                pid=calls()[-1]['pid'];assert Path('/proc/'+str(pid)).exists();frame('r1-resistant-child-before-shutdown');send('\x1b')
            started=time.monotonic();send('/fixture-exit\r');wait_exit()
            elapsed=time.monotonic()-started
            alive=pid is not None and Path('/proc/'+str(pid)).exists()
            (out/'shutdown-oracle.json').write_text(json.dumps({'pid':pid,'childAliveImmediatelyAfterHostExit':alive,'exitSeconds':elapsed,'exitCode':proc.returncode}))
            assert not alive, 'Resistant owned child survived host exit before harness cleanup'
            assert elapsed<1.9, elapsed
        drain();status=proc.returncode;assert status==0,status
        for key,value in before.items():assert (repos/key).read_bytes().hex()==value
        expected_argv = (
            [['--plan','--target','alpha','--update-release']]*2 if a.scenario=='reopen' else
            [['--create','--pkgbase','alpha'],['--plan','--target','alpha','--update-release']] if a.scenario=='cancel-create' else
            [['--plan','--target','alpha','--update-release','--no-update-release']] if a.scenario=='shutdown-dialog' else
            [['--plan','--target','alpha','--update-release']] if a.scenario=='shutdown-child' else [])
        assert [call['argv'] for call in calls()]==expected_argv,(calls(),expected_argv)
        assert all(call['cwd']==str(repos) and call['root']==str(repos) for call in calls())
        assert not (home/'.pi/agent/release-aur/config.json').exists()
        assert not (out/'denials.jsonl').exists()
        (out/'independent-oracle.json').write_text(json.dumps({'argv':expected_argv,'cwd':str(repos),'configAbsent':True,'repositoryBefore':before,'denials':0}))
        assertions.append('Actual native '+a.scenario+' independent PID/log/output oracle passed before harness cleanup')
    else:
        run('/release-aur-setup','release-aur setup');frame('01-setup');send('\x1b');drain(.5)
        run('/release-aur-setup ssh','Set up AUR SSH publishing access?');send('\x1b');drain(.5)
        assert not (home/'.ssh').exists();assert not calls();assertions.append('Real setup menu and explicit SSH refusal cause no operational command or SSH bytes')
        run('/release-aur-setup dir '+str(repos),'AUR repos directory saved')
        config=home/'.pi/agent/release-aur/config.json';assert config.read_bytes()==('{\n  \"aurReposDir\": \"'+str(repos)+'\"\n}\n').encode()
        if a.baseline:
            control.write_text('hang');send('/release-aur plan alpha --no-agent-review\r')
            deadline=time.monotonic()+10
            while not calls():
                assert time.monotonic()<deadline;drain()
            drain(.7);start_leak=len(raw);send('LEAK_SENTINEL');drain(.3);frame('baseline-input-leak')
            assert b'LEAK_SENTINEL' not in raw[start_leak:],'BEFORE_FAIL native output does not isolate composer input'
        control.write_text('preview')
        offset=run('/release-aur plan --chroot --repro --no-update-release --no-agent-review','Select AUR package target')
        send('\x1b[B\r')
        if a.host=='omp':until('fixture output line 070',offset)
        else:drain(.35)
        frame('02-plan-compact')
        send('\x0f');drain(.3);frame('03-plan-expanded')
        if a.host=='omp':send('\x1b[6~');drain(.2);frame('03b-plan-scrolled')
        collapsed_offset=len(raw);send('\x0f')
        if a.host=='omp':until('compact 36/87',collapsed_offset);frame('03c-plan-collapsed')
        until('release-aur plan completed',offset);control.write_text('ok')
        expected=['--plan','--target','beta','--update-release','--chroot','--repro','--no-update-release']
        assert calls()[-1]['argv']==expected,calls();assert calls()[-1]['cwd']==str(repos);assert calls()[-1]['root']==str(repos)
        assertions.append('Actual command target picker selects beta with exact chroot/repro/update argv and cwd')
        offset=run('/release-aur publish beta --no-update-release','Publish to AUR?');frame('04-publish-refusal');send('\r');until('release-aur publish cancelled',offset);assert not intents()
        offset=run('/release-aur publish beta --chroot --repro --no-update-release','Publish to AUR?');send('\x1b[B\r');until('release-aur publish completed',offset);frame('05-fixture-publish-result')
        assert len(intents())==1;assert intents()[0]['argv']==['--publish','--target','beta','--update-release','--chroot','--repro','--no-update-release']
        assertions.append('Publish declines without intent; explicit approval records exactly one selected fixture publish intent')
        control.write_text('fail');offset=run('/release-aur plan alpha --no-agent-review','release-aur plan failed' if a.host=='omp' else 'FIXTURE_REVIEW_RECORDED');assert len(intents())==1;drain(2);control.write_text('ok')
        assertions.append('Plan failure is logged and never publishes; failure review uses finite loopback fixture only')
        control.write_text('hang');offset=run('/release-aur plan alpha --no-agent-review','FIXTURE_HANG_READY')
        if a.host=='omp':
            send('\x1b');run('/release-aur toggle','release-aur output / saved log');frame('05b-reopened-output')
            send('SHOULD_NOT_ENTER_COMPOSER');send('\x1b[200~PASTE_NOT_COMPOSER\x1b[201~')
        started_abort=time.monotonic();send('\x03');until('release-aur aborted',offset,timeout=8);assert time.monotonic()-started_abort<7
        pid=calls()[-1]['pid'];assert not Path('/proc/'+str(pid)).exists();control.write_text('ok')
        if a.host=='omp':
            run('/fixture-state','FIXTURE_STATE_SAVED');state=json.loads((out/'state.json').read_text());assert state['editor']==''
            assert 'SHOULD_NOT_ENTER_COMPOSER' not in json.dumps(state['branch']);assert 'PASTE_NOT_COMPOSER' not in json.dumps(state['branch'])
            assertions.append('Native output consumes typing/paste; independent composer and stored branch contain neither sentinel')
        assertions.append('SIGINT/SIGTERM-resistant private child is killed within bounded SIGKILL deadline')
        run('/release-aur logs','Select release-aur log');send('\r');drain(.7);frame('06-saved-log');send('\x1b');drain(.3)
        if a.host=='omp':
            for kind in ['branch','tree','switch']:
                run('/fixture-arm '+kind,'FIXTURE_ARMED');offset=run('/release-aur publish alpha --no-update-release','Publish to AUR?')
                frame('07-pending-'+kind)
                until('FIXTURE_TRANSITION_'+kind,offset);send('\x1b[B\r');drain(.5);assert len(intents())==1
                # Clear the harmless composer keystrokes after the cancelled dialog.
                send('\x03');drain(.3)
            control.write_text('hang');run('/release-aur plan alpha --no-agent-review','FIXTURE_HANG_READY');pid=calls()[-1]['pid']
            send('\x1b');send('/clear\r');drain(4);assert not Path('/proc/'+str(pid)).exists();control.write_text('ok');frame('08-clear-cleanup')
            events=(out/'events.jsonl').read_text();assert all(name in events for name in ['session_tree','session_clear','session_switch','session_branch']),events
            assertions.append('Actual branch/tree/switch cancel pending approval; actual /clear kills an active child after the output view closes')
        logs=list((home/'.pi/agent/release-aur-logs').glob('*.log'));assert len(logs)>=5
        assert any('status=completed-publish\n' in q.read_text() for q in logs)
        assert any('status=failed-plan\n' in q.read_text() for q in logs)
        assert any('status=aborted-plan\n' in q.read_text() for q in logs)
        assert not any('crashed' in q.name or 'status=crashed' in q.read_text() or 'status=setup-crashed' in q.read_text() for q in logs), 'Lifecycle cancellation must not create crash logs'
        if a.host=='omp':assert sum('status=cancelled-publish-preflight\n' in q.read_text() for q in logs)==4
        for key,value in before.items():assert (repos/key).read_bytes().hex()==value
        assert not (out/'denials.jsonl').exists(),(out/'denials.jsonl').read_text() if (out/'denials.jsonl').exists() else ''
        (out/'saved-logs').mkdir()
        for q in logs:shutil.copyfile(q,out/'saved-logs'/q.name)
        (out/'config.json').write_bytes(config.read_bytes());(out/'repository-before.json').write_text(json.dumps(before,indent=2))
        assertions.append('Independent PKGBUILD/.SRCINFO bytes unchanged; exact log headers/output persisted; no operational executable invoked')
        assert len(requests)==1,len(requests)
        assert 'AUR release step failed' in str(requests[0]['messages'])
        if a.host=='omp':
            run('/fixture-arm shutdown','FIXTURE_ARMED');run('/release-aur publish alpha --no-update-release','Publish to AUR?');frame('09-shutdown-pending-approval')
            wait_exit();assert 'session_shutdown' in (out/'events.jsonl').read_text();assert len(intents())==1
        else:run('/fixture-exit','');wait_exit()
        drain();status=proc.returncode;assert status==0,status;assert not provider_errors,provider_errors
        expected_calls=[
            ['--plan','--target','beta','--update-release','--chroot','--repro','--no-update-release'],
            ['--plan','--target','beta','--update-release','--no-update-release'],
            ['--plan','--target','beta','--update-release','--chroot','--repro','--no-update-release'],
            ['--publish','--target','beta','--update-release','--chroot','--repro','--no-update-release'],
            ['--plan','--target','alpha','--update-release'],
            ['--plan','--target','alpha','--update-release'],
        ]
        if a.host=='omp':expected_calls += [['--plan','--target','alpha','--update-release','--no-update-release']]*3 + [['--plan','--target','alpha','--update-release'],['--plan','--target','alpha','--update-release','--no-update-release']]
        assert [call['argv'] for call in calls()]==expected_calls,(calls(),expected_calls)
        assert all(call['cwd']==str(repos) and call['root']==str(repos) and call['source']=='auto' and call['packageSources'] is None for call in calls())
        logs=list((home/'.pi/agent/release-aur-logs').glob('*.log'))
        expected_statuses=['completed-plan','cancelled-publish-preflight','completed-publish','failed-plan','aborted-plan']
        if a.host=='omp':expected_statuses += ['cancelled-publish-preflight']*4+['aborted-plan']
        actual_statuses=[next(line.removeprefix('status=') for line in q.read_text().splitlines() if line.startswith('status=')) for q in logs]
        assert sorted(actual_statuses)==sorted(expected_statuses),(actual_statuses,expected_statuses)
        for q in logs:
            text=q.read_text();assert '\ncwd='+str(repos)+'\n' in text
            assert '--- output ---\n$ PI_AUR_PACKAGES_ROOT=' in text
            if 'status=completed-plan\n' in text:
                assert ''.join(f'fixture output line {i:03}\n' for i in range(85))+'FIXTURE_OUTPUT_READY\nAUR release summary:\nalpha 1.2.3-1: PASS fixture checks only\n' in text
            shutil.copyfile(q,out/'saved-logs'/q.name)
        (out/'independent-oracle.json').write_text(json.dumps({'argv':expected_calls,'cwd':str(repos),'statuses':expected_statuses,'repositoryBefore':before,'configHex':config.read_bytes().hex(),'denials':0},indent=2)+'\n')
except Exception as exc:failure=repr(exc);raise
finally:
    if proc and proc.poll() is None:
        os.killpg(proc.pid,signal.SIGTERM)
        try:proc.wait(timeout=4)
        except subprocess.TimeoutExpired:os.killpg(proc.pid,signal.SIGKILL);proc.wait(timeout=4)
    if master is not None:os.close(master)
    server.shutdown();server.server_close()
    owned=[]
    for q in Path('/proc').iterdir():
        if not q.name.isdigit():continue
        try:
            if ('HOME='+str(home)).encode() in (q/'environ').read_bytes().split(b'\0') and int(q.name)!=os.getpid():owned.append(int(q.name));os.kill(int(q.name),signal.SIGTERM)
        except (PermissionError,ProcessLookupError,FileNotFoundError):pass
    time.sleep(.2)
    for pid in owned:
        try:os.kill(pid,signal.SIGKILL)
        except ProcessLookupError:pass
    remaining=[]
    for q in Path('/proc').iterdir():
        if not q.name.isdigit():continue
        try:
            if ('HOME='+str(home)).encode() in (q/'environ').read_bytes().split(b'\0') and int(q.name)!=os.getpid():remaining.append(int(q.name))
        except (PermissionError,ProcessLookupError,FileNotFoundError):pass
    (out/'terminal.ansi').write_bytes(raw)
    (out/'provenance.json').write_text(json.dumps({'package':'pi-extension-release-aur','version':json.loads((package/'package.json').read_text())['version'],'host':a.host,'command':command,'cwd':str(repos),'env':env,'scratch':str(scratch),'exitCode':status,'processExitCode':proc.returncode if proc else None,'error':failure,'columns':140,'rows':48,'frames':frames,'actions':actions,'assertions':assertions,'providerRequestCount':len(requests),'ownedProcessesTerminated':owned,'ownedProcessesRemaining':remaining,'sourceSha256':{str(q.relative_to(package)):hashlib.sha256(q.read_bytes()).hexdigest() for q in package.rglob('*') if q.is_file()}},indent=2)+'\n')
print(json.dumps({'ok':True,'host':a.host,'out':str(out),'assertions':assertions}))
