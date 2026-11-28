"""Actual Pi RPC card protocol and persistent side-thread regression."""
# The shared verifier owns the loopback provider and explicit isolated dependency graph.
from pathlib import Path
import runpy
namespace = runpy.run_path(str(Path(__file__).with_name("host-check.py")), run_name="btw_support")
globals().update(namespace)
env,work,target=setup('pi','pi-rpc')
observer=work/'fixture.ts'
observer.write_text(FIXTURE.replace('HOST_ENTRY','index.ts').replace('PREFIX',''))
command=['pi','--mode','rpc','--no-extensions','--no-skills','--no-context-files','--no-session','--model','btw-fixture/fixture','-e',str(observer)]
process=subprocess.Popen(command,cwd=work,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
raw=bytearray()
frames=[]
pending=bytearray()
def send(message):
    process.stdin.write((json.dumps(message)+'\n').encode());process.stdin.flush()
def drain_until(predicate):
    deadline=time.monotonic()+15
    while not predicate():
        if time.monotonic()>deadline:raise TimeoutError('Pi RPC fixture timed out')
        if select.select([process.stdout],[],[],.1)[0]:
            chunk=os.read(process.stdout.fileno(),65536)
            if not chunk:raise RuntimeError('Pi RPC exited unexpectedly')
            raw.extend(chunk);pending.extend(chunk)
            while b'\n' in pending:
                line,_,rest=pending.partition(b'\n');pending[:]=rest
                try:frames.append(json.loads(line))
                except json.JSONDecodeError:pass

def payloads():
    results=[]
    for frame in frames:
        if frame.get('type')=='extension_ui_request' and frame.get('method')=='setWidget':
            for line in frame.get('widgetLines',[]):
                if line.startswith('BTW_WEBUI_PAYLOAD '):results.append(json.loads(line.removeprefix('BTW_WEBUI_PAYLOAD ')))
    return results
error=None
try:
    send({'id':'initial','type':'get_state'})
    drain_until(lambda:any(f.get('id')=='initial' for f in frames))
    send({'id':'one','type':'prompt','message':'/btw RPC_FIRST'})
    drain_until(lambda:any(p.get('status')=='done' for p in payloads()))
    first=payloads()[-1]
    assert first['type']=='firstpick.pi-extension-btw.output' and first['version']==2
    assert first['question']=='RPC_FIRST' and first['open'] is True
    assert 'SYNTHETIC_ANSWER' in first['answer']
    send({'id':'two','type':'prompt','message':'/btw RPC_FOLLOW'})
    drain_until(lambda:any(p.get('question')=='RPC_FOLLOW' and p.get('status')=='done' for p in payloads()))
    assert len(REQUESTS)==2
    assert 'RPC_FIRST' in json.dumps(REQUESTS[1]['body']) and 'SYNTHETIC_ANSWER' in json.dumps(REQUESTS[1]['body'])
    send({'id':'status','type':'prompt','message':'/btw-status'})
    drain_until(lambda:any(p.get('question')=='Current session, goal, and todo status' and p.get('status')=='done' for p in payloads()))
    assert 'RPC_FIRST' not in json.dumps(REQUESTS[2]['body'])
    assert all(not r['body'].get('tools') for r in REQUESTS)
    send({'id':'messages','type':'get_messages'})
    drain_until(lambda:any(f.get('id')=='messages' for f in frames))
    response=next(f for f in frames if f.get('id')=='messages')
    assert 'RPC_FIRST' not in json.dumps(response) and 'RPC_FOLLOW' not in json.dumps(response)
    send({'id':'exit','type':'prompt','message':'/fixture-exit'})
    process.wait(timeout=10)
    assert process.returncode==0
    print(json.dumps({'ok':True,'checks':['Pi RPC payload names/version/widgets','persistent follow-up','fresh labeled status','no side messages in main transcript','no tools']}))
except Exception as exc:
    error=str(exc)
    raise
finally:
    if process.poll() is None:process.terminate();process.wait(timeout=5)
    SERVER.shutdown()
    (OUT/'pi-rpc.frames.json').write_text(json.dumps(frames,indent=2)+'\n')
    (OUT/'pi-rpc.stdout').write_bytes(raw)
    (OUT/'pi-rpc.stderr').write_bytes(process.stderr.read())
    (OUT/'pi-rpc.requests.json').write_text(json.dumps(REQUESTS,indent=2)+'\n')
    (OUT/'pi-rpc.command.json').write_text(json.dumps({'argv':command,'cwd':str(work),'env':env,'exitCode':process.returncode,'error':error},indent=2)+'\n')
