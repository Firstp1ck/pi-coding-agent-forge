"""Isolated actual-host BTW checks using only a synthetic HTTP provider."""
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
import tempfile
import termios
import threading
import time

ROOT = Path(__file__).resolve().parents[2]
PI_BIN = os.environ.get('PI_BIN') or shutil.which('pi') or 'pi'
OMP_BIN = os.environ.get('OMP_BIN') or shutil.which('omp') or 'omp'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--pi-node-modules', type=Path, required=True)
parser.add_argument('--archive', type=Path)
parser.add_argument('--host', choices=['omp', 'pi', 'both'], default='both')
parser.add_argument('--skip-collision', action='store_true')
args = parser.parse_args()
OUT = args.out.resolve()
OUT.mkdir(parents=True, exist_ok=True)
SCRATCH = Path(tempfile.mkdtemp(prefix='btw-verify-'))
REQUESTS = []
COMMANDS = []
CHECKS = []
PI_MODULES = args.pi_node_modules.resolve()

class Provider(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        record = {'path': self.path, 'body': body, 'started': time.monotonic()}
        REQUESTS.append(record)
        text = json.dumps(body.get('messages', []))
        last = body['messages'][-1]['content']
        if not isinstance(last, str):
            last = '\n'.join(p.get('text', '') for p in last)
        if 'FAIL_PROVIDER' in last:
            self.send_response(400)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"error":{"message":"Synthetic provider failure","type":"invalid_request_error"}}')
            record['ended'] = time.monotonic()
            return
        if 'SLOW_CANCEL' in last or 'ACTIVE_MAIN' in last:
            delay = 2.5
        elif 'LONG_OVERLAY' in last:
            delay = 1.0
        else:
            delay = 0.08
        answer = 'SYNTHETIC_ANSWER ' + last[-100:]
        if 'LONG_OVERLAY' in last:
            answer = '\n'.join(f'Independent fixture answer line {i:02d}' for i in range(1, 37))
        if 'Create a concise steering summary' in last:
            answer = 'SYNTHETIC_SUMMARY preserve fixture constraint.'
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        try:
            for delta, finish in [({'role': 'assistant', 'content': answer[:24]}, None),
                                  ({'content': answer[24:]}, None), ({}, 'stop')]:
                chunk = {'id': 'chatcmpl-btw', 'object': 'chat.completion.chunk', 'created': int(time.time()),
                         'model': 'fixture', 'choices': [{'index': 0, 'delta': delta, 'finish_reason': finish}]}
                self.wfile.write(('data: ' + json.dumps(chunk) + '\n\n').encode())
                self.wfile.flush()
                time.sleep(delay)
            self.wfile.write(b'data: [DONE]\n\n')
            self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            record['clientDisconnected'] = True
        finally:
            record['ended'] = time.monotonic()

SERVER = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Provider)
threading.Thread(target=SERVER.serve_forever, daemon=True).start()

def setup(host, name, package=None):
    case = SCRATCH / name
    home, work = case / 'home', case / 'work'
    home.mkdir(parents=True)
    work.mkdir()
    env = {'HOME': str(home), 'PATH': os.pathsep.join([str(Path(OMP_BIN).parent), str(Path(PI_BIN).parent), '/usr/bin', '/bin']),
           'TMPDIR': os.environ['TMPDIR'], 'XDG_CONFIG_HOME': str(home / '.config'),
           'XDG_CACHE_HOME': str(home / '.cache'), 'XDG_DATA_HOME': str(home / '.local/share'),
           'LANG': 'C.UTF-8', 'TERM': 'xterm-256color', 'COLORTERM': 'truecolor', 'OMP_SKIP_SETUP': '1',
           'BTW_RESULT': str(OUT / (name + '-result.json'))}
    source = package or ROOT / 'pi-extension-btw'
    target = work / 'btw'
    shutil.copytree(source, target, ignore=shutil.ignore_patterns('node_modules'))
    utils = work / 'node_modules/@firstpick/pi-utils'
    utils.parent.mkdir(parents=True)
    shutil.copytree(ROOT / 'pi-utils', utils, ignore=shutil.ignore_patterns('node_modules'))
    if host == 'pi':
        (work / 'node_modules/@earendil-works').symlink_to(PI_MODULES / '@earendil-works', target_is_directory=True)
    agent = home / ('.omp/agent' if host == 'omp' else '.pi/agent')
    agent.mkdir(parents=True)
    provider = {'baseUrl': f'http://127.0.0.1:{SERVER.server_port}/v1', 'api': 'openai-completions',
                'apiKey': 'synthetic-fixture-key', 'models': [{'id': 'fixture', 'name': 'Synthetic fixture',
                'contextWindow': 65536, 'maxTokens': 4096, 'reasoning': False, 'input': ['text']}]}
    (agent / ('models.yml' if host == 'omp' else 'models.json')).write_text(json.dumps({'providers': {'btw-fixture': provider}}))
    (agent / ('config.yml' if host == 'omp' else 'settings.json')).write_text(
        'disabledProviders: [ollama, llama.cpp, lm-studio, apple]\ncomposer:\n  predictions: false\n' if host == 'omp' else '{}')
    return env, work, target

FIXTURE = r'''
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import extension from "./btw/HOST_ENTRY";
const handlers = new Map();
export default function(pi) {
  const proxy = new Proxy(pi, { get(target, key) {
    if (key === "registerCommand") return (name, command) => {
      handlers.set(name, command.handler);
      return target.registerCommand(name, {...command, handler: async (args,ctx) => {
        if (args === "SLOW_CANCEL") {
          const queuedCtx=Object.create(ctx);
          Object.defineProperty(queuedCtx,"mode",{value:"fixture"});
          setTimeout(()=>void command.handler("QUEUED_OVERLAY_MUST_NOT_START",queuedCtx),100);
        }
        return command.handler(args,ctx);
      }});
    };
    return target[key];
  }});
  extension(proxy);
  const prefix = "PREFIX";
  const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const payload = {question:"TRANSFER_QUESTION",answer:"TRANSFER_ANSWER",status:"done"};
  pi.on("session_start", (_event, ctx) => {
    pi.sendMessage({customType:"fixture",content:"MAIN_SNAPSHOT_A",display:true});
    ctx.ui.notify("BTW_FIXTURE_READY", "info");
  });
  pi.registerCommand("fixture-check", {description:"Synthetic runtime checks",handler: async (_args, original) => {
    const notices = [];
    const ctx = Object.create(original);
    Object.defineProperty(ctx, "mode", {value:"fixture"});
    Object.defineProperty(ctx, "ui", {value:{...original.ui, notify:(text,type)=>notices.push({text,type})}});
    if (prefix) Object.defineProperty(ctx, "getSystemPrompt", {value:()=>[...original.getSystemPrompt(), "HOST_BLOCK_ALPHA", "HOST_BLOCK_BETA"]});
    const invoke = (name,args="",context=ctx) => handlers.get(prefix+name)(args,context);
    try {
      const waitFor = async test => {
        const deadline=Date.now()+3000;
        while(!test()) { if(Date.now()>deadline) throw new Error("Fixture message delivery timed out"); await new Promise(r=>setTimeout(r,10)); }
      };
      await waitFor(()=>JSON.stringify(original.sessionManager.getEntries()).includes("MAIN_SNAPSHOT_A"));
      const initial = original.sessionManager.getEntries().length;
      await invoke("btw", "FIRST_SIDE");
      assert.match(notices.at(-1).text, /SYNTHETIC_ANSWER/);
      pi.sendMessage({customType:"fixture",content:"MAIN_SNAPSHOT_B",display:true});
      await waitFor(()=>JSON.stringify(original.sessionManager.getEntries()).includes("MAIN_SNAPSHOT_B"));
      await Promise.all([invoke("btw", "FOLLOW_SECOND"), invoke("btw", "FOLLOW_THIRD")]);
      assert.equal(original.sessionManager.getEntries().length, initial+1, "side requests changed main transcript");
      await invoke("btw-status");
      pi.sendMessage({customType:"fixture",content:"MAIN_SNAPSHOT_C",display:true});
      await waitFor(()=>JSON.stringify(original.sessionManager.getEntries()).includes("MAIN_SNAPSHOT_C"));
      await invoke("btw-status");
      await invoke("btw", "FAIL_PROVIDER");
      assert.equal(notices.at(-1).type, "error");
      await invoke("btw", "AFTER_FAILURE");
      const missing = Object.create(ctx);
      Object.defineProperty(missing, "model", {value:undefined});
      await invoke("btw", "MISSING_MODEL", missing);
      assert.match(notices.at(-1).text, /needs a selected model/);
      const before = original.sessionManager.getEntries().length;
      await invoke("btw-transfer", encode(payload));
      await waitFor(()=>original.sessionManager.getEntries().length === before+1);
      await invoke("btw-transfer", encode({...payload,transferMode:"summary"}));
      await waitFor(()=>original.sessionManager.getEntries().length === before+2);
      const transfers = original.sessionManager.getEntries().map(e=>e.type==="custom_message"?e:e.message).filter(m=>m?.customType==="btw-transfer");
      assert.equal(transfers.length, 2);
      assert.match(transfers[0].content, /TRANSFER_ANSWER/);
      assert.match(transfers[1].content, /SYNTHETIC_SUMMARY/);
      writeFileSync(process.env.BTW_RESULT, JSON.stringify({ok:true,notices,entries:original.sessionManager.getEntries()},null,2));
      original.ui.notify("BTW_CHECK_OK", "info");
    } catch(error) {
      writeFileSync(process.env.BTW_RESULT, JSON.stringify({ok:false,error:String(error),stack:error.stack,notices,entries:original.sessionManager.getEntries()},null,2));
      original.ui.notify(String(error), "error");
    }
  }});
  pi.registerCommand("fixture-active-transfer", {description:"Transfer during actual main stream",handler:async (_args,ctx)=> {
    assert.equal(ctx.isIdle(),false);
    await handlers.get(prefix+"btw-transfer")(encode({...payload,answer:"ACTIVE_TRANSFER_MARKER"}),ctx);
    ctx.ui.notify("ACTIVE_TRANSFER_SENT", "info");
  }});
  pi.registerCommand("fixture-shutdown", {description:"Cancel active and queued work on real shutdown",handler: async (_args,original)=> {
    const ctx=Object.create(original);
    Object.defineProperty(ctx,"mode",{value:"fixture"});
    const pending=[handlers.get(prefix+"btw")("SLOW_CANCEL_SHUTDOWN",ctx),handlers.get(prefix+"btw")("QUEUED_MUST_NOT_START",ctx)];
    void Promise.allSettled(pending).then(results=>writeFileSync(process.env.BTW_RESULT+".shutdown",JSON.stringify(results)));
    setTimeout(()=>original.shutdown(),250);
  }});
  pi.registerCommand("fixture-inspect", {description:"Inspect transcript",handler:async (args,ctx)=> {
    const ready = () => {
      const entries=ctx.sessionManager.getEntries();
      if(args==="active") return JSON.stringify(entries).includes("ACTIVE_TRANSFER_MARKER");
      if(args==="transfers=4") return entries.map(e=>e.type==="custom_message"?e:e.message).filter(m=>m?.customType==="btw-transfer").length===4;
      return true;
    };
    const deadline=Date.now()+5000;
    while(!ready()) {
      if(Date.now()>deadline) throw new Error("Expected transfer did not reach transcript");
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    writeFileSync(process.env.BTW_RESULT+".entries",JSON.stringify(ctx.sessionManager.getEntries(),null,2));
    ctx.ui.notify("ENTRIES_SAVED", "info");
  }});
  pi.registerCommand("fixture-exit", {description:"Exit fixture",handler:async (_args,ctx)=>ctx.shutdown()});
}
'''

class Terminal:
    def __init__(self, host, name, env, work, target, baseline=False):
        self.name, self.env, self.work = name, env, work
        self.raw = bytearray()
        self.frames, self.actions = [], []
        observer = work / 'fixture.ts'
        entry = 'omp.ts' if host == 'omp' else 'index.ts'
        observer.write_text(FIXTURE.replace('HOST_ENTRY', entry).replace('PREFIX', 'firstpick-' if host=='omp' else ''))
        if baseline:
            observer.write_text('export default function(pi) { pi.registerCommand("btw", {handler:async (_args,ctx)=>ctx.ui.notify("PACKAGE_COLLISION_HANDLER", "info")});pi.on("session_start",(_e,ctx)=>ctx.ui.notify("BTW_FIXTURE_READY","info"));pi.registerCommand("fixture-exit",{handler:async(_a,ctx)=>ctx.shutdown()}); }')
        flags = ['--no-extensions', '--no-skills', '--no-context-files', '--no-session', '--model', 'btw-fixture/fixture', '-e', str(observer)]
        if host == 'omp':
            flags += ['--no-rules', '--no-lsp', '--no-title', '--motion', 'none']
        self.command = [OMP_BIN if host == 'omp' else PI_BIN] + flags
        self.master, slave = pty.openpty()
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack('HHHH', 52, 140, 0, 0))
        self.process = subprocess.Popen(self.command,cwd=work,env=env,stdin=slave,stdout=slave,stderr=slave,start_new_session=True)
        os.close(slave)
        self.started = time.monotonic()
        self.error = None
        self.source_hashes={str(p.relative_to(target)):hashlib.sha256(p.read_bytes()).hexdigest() for p in target.rglob('*') if p.is_file()}
        self.source_tree=hashlib.sha256(json.dumps(self.source_hashes,sort_keys=True).encode()).hexdigest()

    def drain(self, seconds=0.2):
        until=time.monotonic()+seconds
        while time.monotonic()<until:
            if select.select([self.master],[],[],min(.1,max(0,until-time.monotonic())))[0]:
                try: data=os.read(self.master,65536)
                except OSError: return
                if not data: return
                self.raw.extend(data)
                if b'\x1b[6n' in data: os.write(self.master,b'\x1b[1;1R')
            elif self.process.poll() is not None: return

    def until(self,text,start=0,timeout=30):
        deadline=time.monotonic()+timeout
        while text.encode() not in self.raw[start:]:
            if self.process.poll() is not None or time.monotonic()>deadline: raise RuntimeError(f'{self.name}: missing {text}')
            self.drain(.1)
            result_path=Path(self.env["BTW_RESULT"])
            if text=="BTW_CHECK_OK" and result_path.exists() and not json.loads(result_path.read_text())["ok"]: raise RuntimeError(result_path.read_text())
        self.drain(.2)

    def send(self,data,label):
        self.actions.append({'seconds':time.monotonic()-self.started,'action':label,'bytes':data.decode()})
        os.write(self.master,data)
        self.drain(.2)

    def submit(self,text):
        self.send(text.encode(),'Type '+text)
        self.send(b'\r','Submit composer')

    def frame(self,name):
        name=self.name+'-'+name
        (OUT/(name+'.ansi')).write_bytes(self.raw)
        self.frames.append({'raw':name+'.ansi','png':name+'.png'})

    def close(self,error=None):
        self.error=str(error) if error else None
        if self.process.poll() is None:
            os.killpg(self.process.pid,signal.SIGTERM)
            try:self.process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(self.process.pid,signal.SIGKILL);self.process.wait(timeout=5)
        self.drain(.1)
        os.close(self.master)
        (OUT/(self.name+'.ansi')).write_bytes(self.raw)
        record={'name':self.name,'argv':self.command,'cwd':str(self.work),'env':self.env,'exitCode':self.process.returncode,
                'error':self.error,'actions':self.actions,'frames':self.frames,'sourceFilesSha256':self.source_hashes,'sourceTreeSha256':self.source_tree}
        COMMANDS.append(record)
        return record

def run_host(host, name, package=None):
    env,work,target=setup(host,name,package)
    t=Terminal(host,name,env,work,target)
    start_requests=len(REQUESTS)
    error=None
    try:
        t.until('BTW_FIXTURE_READY')
        t.submit('/fixture-check')
        t.until('BTW_CHECK_OK',timeout=55)
        result=json.loads(Path(env['BTW_RESULT']).read_text())
        assert result['ok'],result
        requests=REQUESTS[start_requests:]
        assert len(requests)==8,(host,len(requests))
        bodies=[r['body'] for r in requests]
        texts=[json.dumps(b['messages']) for b in bodies]
        assert 'MAIN_SNAPSHOT_A' in texts[0] and 'MAIN_SNAPSHOT_B' not in texts[0]
        assert 'FIRST_SIDE' in texts[1] and 'SYNTHETIC_ANSWER' in texts[1] and 'MAIN_SNAPSHOT_B' not in texts[1]
        assert 'FOLLOW_SECOND' in texts[2] and 'FOLLOW_THIRD' in texts[2]
        assert requests[2]['started']>=requests[1]['started']+.1
        assert 'MAIN_SNAPSHOT_B' in texts[3] and 'FIRST_SIDE' not in texts[3]
        assert 'MAIN_SNAPSHOT_C' in texts[4] and 'MAIN_SNAPSHOT_C' not in texts[3]
        assert 'FAIL_PROVIDER' not in texts[6]
        assert all(not b.get('tools') for b in bodies)
        if host=='omp':
            assert 'HOST_BLOCK_ALPHA\\n\\nHOST_BLOCK_BETA' in texts[0], texts[0]
            assert 'HOST_BLOCK_ALPHA,HOST_BLOCK_BETA' not in texts[0]
        assert 'SYNTHETIC_SUMMARY' not in texts[-1] and 'TRANSFER_ANSWER' in texts[-1]
        assert not any('ACTIVE_MAIN' in text for text in texts)
        CHECKS.append({'host':host,'case':name,'ok':True,'requests':len(bodies),'checks':['persistent initial snapshot','completed follow-up history','serialization','fresh status','provider failure excluded from history','missing model','tool absence','idle full and summary transfer','side requests do not add main turns']})
        t.frame('runtime-checks')
        prefix='firstpick-' if host=='omp' else ''
        t.submit('/'+prefix+'btw LONG_OVERLAY')
        t.until('Independent fixture answer line 01')
        t.frame('overlay-stream')
        t.drain(1)
        t.send(b'\x1b[6~','Page down in answer')
        t.send(b'\x1b[H','Return to first answer row')
        t.send(b'\x1b[F','Scroll answer to end')
        t.until('Independent fixture answer line 36')
        t.frame('overlay-scrolled')
        t.send(b'\r','Dismiss completed overlay')
        count=len(REQUESTS)
        t.submit('/'+prefix+'btw SLOW_CANCEL')
        deadline=time.monotonic()+10
        while len(REQUESTS)==count and time.monotonic()<deadline:t.drain(.1)
        assert len(REQUESTS)==count+1
        t.send(b'\x1b','Cancel streaming overlay')
        t.drain(.7)
        count=len(REQUESTS)
        t.submit('/'+prefix+'btw AFTER_CANCEL')
        deadline=time.monotonic()+15
        while True:
            completed=[r for r in REQUESTS[count:] if 'AFTER_CANCEL' in json.dumps(r['body']['messages'][-1]) and 'ended' in r]
            if completed:break
            if time.monotonic()>deadline:raise TimeoutError('Follow-up did not complete after cancellation')
            t.drain(.1)
        t.drain(.5)
        assert 'SLOW_CANCEL' not in json.dumps(REQUESTS[-1]['body']['messages'])
        assert not any('QUEUED_OVERLAY_MUST_NOT_START' in json.dumps(r['body']) for r in REQUESTS)
        assert b'failed: Side question aborted.' not in t.raw
        t.frame('after-cancel')
        t.send(b'\r','Dismiss after-cancel overlay')
        if host=='omp':
            start=len(t.raw)
            t.submit('/firstpick-btw-transfer full')
            t.until('[/btw transferred context]',start)
            start=len(t.raw)
            t.submit('/firstpick-btw-transfer summary')
            t.drain(.8)
            t.submit('/fixture-inspect transfers=4')
            t.until('ENTRIES_SAVED',start)
            transfers=json.loads(Path(env['BTW_RESULT']+'.entries').read_text())
            transfers=[e if e['type']=='custom_message' else e.get('message',{}) for e in transfers]
            transfers=[m for m in transfers if m.get('customType')=='btw-transfer']
            assert len(transfers)==4
            assert transfers[-2]['details']['question']=='AFTER_CANCEL'
            assert transfers[-1]['details']['transferMode']=='summary'
            assert 'SYNTHETIC_SUMMARY' in transfers[-1]['content']
            t.frame('latest-transfer')
        start=len(t.raw)
        t.submit('/'+prefix+'btw-status')
        t.until('Current session, goal, and todo status',start)
        t.drain(.6)
        t.frame('fresh-status')
        t.send(b'\r','Dismiss fresh status overlay')
        # Actual native main request and explicit package transfer while it is streaming.
        count=len(REQUESTS)
        t.submit('ACTIVE_MAIN')
        deadline=time.monotonic()+10
        while len(REQUESTS)==count and time.monotonic()<deadline:t.drain(.1)
        assert len(REQUESTS)>count
        t.submit('/fixture-active-transfer')
        t.until('ACTIVE_TRANSFER_SENT')
        t.drain(9)
        start=len(t.raw)
        Path(env['BTW_RESULT']+'.entries').unlink(missing_ok=True)
        t.submit('/fixture-inspect active')
        t.until('ENTRIES_SAVED',start)
        entries=json.loads(Path(env['BTW_RESULT']+'.entries').read_text())
        assert 'ACTIVE_TRANSFER_MARKER' in json.dumps(entries)
        t.frame('active-transfer')
        count=len(REQUESTS)
        t.submit('/fixture-shutdown')
        deadline=time.monotonic()+10
        while t.process.poll() is None and time.monotonic()<deadline:t.drain(.1)
        t.process.wait(timeout=2)
        assert t.process.returncode==0
        assert len(REQUESTS)==count+1
        assert 'SLOW_CANCEL_SHUTDOWN' in json.dumps(REQUESTS[-1]['body'])
        assert not any('QUEUED_MUST_NOT_START' in json.dumps(r['body']) for r in REQUESTS)
        CHECKS.append({'host':host,'case':name+'-shutdown','ok':True,'checks':['real session shutdown aborts active request','queued side request never reaches provider']})
        CHECKS.append({'host':host,'case':name+'-tui','ok':True,'checks':['actual streaming overlay','scroll to final line','dismiss','cancel request excluded from follow-up','explicit transfer during actual main request']})
    except Exception as exc:
        error=exc
        raise
    finally:
        t.close(error)

def baseline():
    env,work,target=setup('omp','native-collision')
    t=Terminal('omp','native-collision',env,work,target,True)
    error=None
    try:
        t.until('BTW_FIXTURE_READY')
        start=len(t.raw)
        t.submit('/btw NATIVE_COLLISION_PROBE')
        t.drain(2)
        assert b'PACKAGE_COLLISION_HANDLER' not in t.raw[start:]
        assert REQUESTS and 'NATIVE_COLLISION_PROBE' in json.dumps(REQUESTS[-1]['body'])
        t.frame('native-btw')
        t.send(b'\x1b','Close native BTW')
        t.submit('/fixture-exit')
        t.process.wait(timeout=10)
        assert t.process.returncode==0
        CHECKS.append({'case':'native /btw wins over registered extension','ok':True})
    except Exception as exc:
        error=exc
        raise
    finally:t.close(error)

if __name__ == "__main__":
    try:
        if not args.skip_collision: baseline()
        for host in ['omp', 'pi'] if args.host=='both' else [args.host]:
            run_host(host,host+('-archive' if args.archive else '-source'),args.archive)
    finally:
        SERVER.shutdown()
        (OUT/'requests.json').write_text(json.dumps(REQUESTS,indent=2)+'\n')
        (OUT/'commands.json').write_text(json.dumps(COMMANDS,indent=2)+'\n')
        (OUT/'checks.json').write_text(json.dumps(CHECKS,indent=2)+'\n')
        frames=[f for c in COMMANDS for f in c['frames']]
        (OUT/'provenance.json').write_text(json.dumps({'package':'pi-extension-btw','version':json.loads((ROOT/'pi-extension-btw/package.json').read_text())['version'],'scratch':str(SCRATCH),'columns':140,'rows':52,'frames':frames,
            'sourceSha256':{str(p.relative_to(ROOT/'pi-extension-btw')):hashlib.sha256(p.read_bytes()).hexdigest() for p in (ROOT/'pi-extension-btw').rglob('*') if p.is_file() and 'node_modules' not in p.parts},
            'commands':'commands.json','checks':'checks.json','requests':'requests.json'},indent=2)+'\n')
    print(json.dumps({'ok':True,'scratch':str(SCRATCH),'checks':CHECKS}))
