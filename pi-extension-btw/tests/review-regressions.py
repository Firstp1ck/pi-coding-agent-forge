"""Real-host regressions for initial failures and answering-model transfers.

Run through a resource limiter with disposable HOME/XDG and NVMe TMPDIR.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--out', type=Path, required=True)
parser.add_argument('--pi-node-modules', type=Path, required=True)
parser.add_argument('--package', type=Path, default=ROOT / 'pi-extension-btw')
args = parser.parse_args()
sys.argv = [str(ROOT / 'pi-extension-btw/tests/host-check.py'), '--out', str(args.out),
            '--pi-node-modules', str(args.pi_node_modules), '--skip-collision']
spec = importlib.util.spec_from_file_location('btw_host_check', ROOT / 'pi-extension-btw/tests/host-check.py')
host = importlib.util.module_from_spec(spec)
spec.loader.exec_module(host)
host.FIXTURE = host.FIXTURE.replace('  pi.registerCommand("fixture-exit",', r'''

  pi.registerCommand("fixture-answer-a", {handler:async (_args,ctx)=> {
    const fixture=Object.create(ctx);
    Object.defineProperty(fixture,"mode",{value:"fixture"});
    await handlers.get(prefix+"btw")("ANSWER_WITH_MODEL_A",fixture);
    assert.equal(await pi.setModel({...ctx.model,id:"fixture-b",name:"Synthetic fixture B"}),true);
    ctx.ui.notify("MODEL_SWITCHED", "info");
  }});
  pi.registerCommand("fixture-transfer-b", {handler:async (_args,ctx)=> {
    assert.equal(ctx.model.id,"fixture-b");
    await handlers.get(prefix+"btw-transfer")("",ctx);
    for (const mode of ["full", "summary"]) await handlers.get(prefix+"btw-transfer")(mode,ctx);
    const deadline=Date.now()+5000;
    let transfers;
    do {
      transfers=ctx.sessionManager.getEntries().map(e=>e.type==="custom_message"?e:e.message).filter(m=>m?.customType==="btw-transfer");
      if(transfers.length===2) break;
      if(Date.now()>deadline) throw new Error("Transfer persistence timed out");
      await new Promise(resolve=>setTimeout(resolve,20));
    } while(true);
    writeFileSync(process.env.BTW_RESULT,JSON.stringify({selectedModel:ctx.model.id,transfers},null,2));
    ctx.ui.notify("MODEL_TRANSFER_RECORDED","info");
  }});

  pi.registerCommand("fixture-first-failure", {handler:async (_args,ctx)=> {
    const fixture=Object.create(ctx);
    Object.defineProperty(fixture,"mode",{value:"fixture"});
    const waitFor = async text => {
      const deadline=Date.now()+5000;
      while(!JSON.stringify(ctx.sessionManager.getEntries()).includes(text)) {
        if(Date.now()>deadline) throw new Error("Main fixture message did not persist");
        await new Promise(resolve=>setTimeout(resolve,20));
      }
    };
    await waitFor("MAIN_SNAPSHOT_A");
    await handlers.get(prefix+"btw")("FAIL_PROVIDER",fixture);
    pi.sendMessage({customType:"fixture",content:"AFTER_FIRST_FAILURE_MARKER",display:true});
    await waitFor("AFTER_FIRST_FAILURE_MARKER");
    await handlers.get(prefix+"btw")("FIRST_SUCCESS_AFTER_FAILURE",fixture);
    ctx.ui.notify("FIRST_FAILURE_CHECK_DONE","info");
  }});
  pi.registerCommand("fixture-exit",''')
results = []

def run_case(native_host, name, commands, check):
    env, work, target = host.setup(native_host, name, args.package.resolve())
    terminal = host.Terminal(native_host, name, env, work, target)
    error = None
    start = len(host.REQUESTS)
    try:
        terminal.until('BTW_FIXTURE_READY')
        for command, completion in commands:
            position = len(terminal.raw)
            terminal.submit(command)
            terminal.until(completion, position)
        terminal.frame('result')
        check(host.REQUESTS[start:], env)
        terminal.submit('/fixture-exit')
        terminal.process.wait(timeout=10)
        assert terminal.process.returncode == 0
        results.append({'case': name, 'ok': True})
    except BaseException as exc:
        error = exc
        raise
    finally:
        terminal.close(error)

def check_fresh(requests, _env):
    assert len(requests) == 2, requests
    assert 'AFTER_FIRST_FAILURE_MARKER' not in json.dumps(requests[0]['body']['messages'])
    assert 'AFTER_FIRST_FAILURE_MARKER' in json.dumps(requests[1]['body']['messages'])

def check_model(requests, env):
    result = json.loads(Path(env['BTW_RESULT']).read_text())
    assert result['selectedModel'] == 'fixture-b'
    assert [request['body']['model'] for request in requests] == ['fixture', 'fixture-b']
    assert [entry['details']['transferMode'] for entry in result['transfers']] == ['full', 'summary']
    for transfer in result['transfers']:
        assert transfer['details']['model'] == 'btw-fixture/fixture', transfer
        assert 'Model: btw-fixture/fixture\n' in transfer['content'], transfer

try:
    for native_host in ['omp', 'pi']:
        run_case(native_host, native_host + '-first-failure',
                 [('/fixture-first-failure', 'FIRST_FAILURE_CHECK_DONE')], check_fresh)
    run_case('omp', 'omp-model-transfer', [('/fixture-answer-a', 'MODEL_SWITCHED'),
             ('/fixture-transfer-b', 'MODEL_TRANSFER_RECORDED')], check_model)
finally:
    host.SERVER.shutdown()
    for name, value in [('commands', host.COMMANDS), ('requests', host.REQUESTS), ('results', results)]:
        (host.OUT / (name + '.json')).write_text(json.dumps(value, indent=2) + '\n')
    (host.OUT / 'provenance.json').write_text(json.dumps({'columns': 140, 'rows': 52,
        'frames': [frame for command in host.COMMANDS for frame in command['frames']]}, indent=2) + '\n')
print(json.dumps({'ok': True, 'results': results}))
