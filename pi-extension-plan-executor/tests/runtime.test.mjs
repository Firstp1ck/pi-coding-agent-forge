import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import planExecutor from '../core.ts';

const keys = (data, key) => data === ({escape:'\x1b', 'ctrl+c':'\x03', enter:'\r', up:'\x1b[A', down:'\x1b[B'}[key] ?? key);
async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'executor-test-'));
  t.after(() => rm(cwd, {recursive:true, force:true}));
  const handlers = new Map(), commands = new Map(), tools = new Map(), sends = [], notices = [], status = [];
  let input;
  const ctx = {cwd, hasUI:true, ui:{theme:{fg:(_,s)=>s}, setStatus:(...s)=>status.push(s), notify:(...n)=>notices.push(n),
    onTerminalInput(fn){input=fn;return ()=>{input=undefined;};}, select:async()=>undefined}};
  const api = {on(name, handler){handlers.set(name,[...(handlers.get(name)??[]),handler]);},
    registerCommand(name,command){commands.set(name,command);}, registerTool(tool){tools.set(tool.name,tool);},
    sendUserMessage(...args){sends.push(args);}};
  planExecutor(api, keys);
  const emit = async(name,event={})=>{for(const h of handlers.get(name)??[])await h(event,ctx);};
  const cmd = (name,args='')=>commands.get(name).handler(args,ctx);
  const call = (name,args={},signal)=>tools.get(name).execute('fixture',args,signal,()=>{},ctx);
  const plan=join(cwd,'PLAN.md'), marker=join(cwd,'.plan-executor-complete');
  await writeFile(plan,'# Fixed fixture\r\n- [ ] First\r\n- [ ] Second\r\n');
  return {cwd,ctx,api,emit,cmd,call,sends,notices,status,plan,marker,input:()=>input};
}

test('refuses absent, empty, completed, marked and unconfirmed plans before prompting', async t=>{
  const f=await fixture(t);
  await f.cmd('execute-plan','missing-file.md');
  for(const bytes of ['# Empty\n','- [x] First\n']) {await writeFile(f.plan,bytes); await f.cmd('execute-plan','PLAN.md');}
  await writeFile(f.plan,'- [ ] First\n');
  await writeFile(f.marker,'existing marker bytes\n');
  await f.cmd('execute-plan','PLAN.md');
  await assert.rejects(f.call('start_plan_executor',{confirmAutonomousExecution:false}),/explicit user intent/);
  assert.equal(f.sends.length,0);
  assert.equal(await readFile(f.marker,'utf8'),'existing marker bytes\n');
  assert.equal(f.notices.filter(n=>n[1]==='error').length,4);
});

test('selector cancel leaves exact plan bytes and sends no prompt', async t=>{
  const f=await fixture(t), original=await readFile(f.plan);
  await f.cmd('execute-plan');
  assert.equal(f.sends.length,0); assert.deepEqual(await readFile(f.plan),original);
});

test('checklist progress, exact completion bytes and finite follow-ups', async t=>{
  const f=await fixture(t);
  await f.call('start_plan_executor',{confirmAutonomousExecution:true,maxIdleTurns:1});
  await f.emit('agent_end');
  assert.equal(f.sends.length,2);
  assert.deepEqual(f.sends[1],[`Continue executing PLAN.md. Remaining checklist items: 2/2. Work the next unchecked item now, update the plan checkboxes, verify, and continue until done.`,{deliverAs:'followUp'}]);
  await writeFile(f.plan,'# Fixed fixture\r\n- [x] First\r\n- [ ] Second\r\n');
  await f.emit('agent_end');
  assert.equal((await f.call('plan_executor_status')).details.idleTurns,0);
  const final='# Fixed fixture\r\n- [x] First\r\n- [x] Second\r\n';
  await writeFile(f.plan,final);
  const RealDate=globalThis.Date;
  globalThis.Date=class extends RealDate {constructor(...args){super(...(args.length?args:['2026-01-02T03:04:05.006Z']));}};
  try {await f.emit('agent_end');}finally{globalThis.Date=RealDate;}
  assert.equal(await readFile(f.plan,'utf8'),final);
  assert.equal(await readFile(f.marker,'utf8'),`completedAt=2026-01-02T03:04:05.006Z\nplan=${f.plan}\n`);
  assert.equal(f.sends.length,3); await f.emit('agent_end'); assert.equal(f.sends.length,3);
  assert.equal((await f.call('plan_executor_status')).details.active,false);
});

test('unrelated writes cannot replenish the idle budget', async t=>{
  const f=await fixture(t);
  await f.call('start_plan_executor',{confirmAutonomousExecution:true,maxIdleTurns:2});
  for(let i=0;i<8;i++){await f.emit('tool_result',{toolName:'write'}); await f.emit('agent_end');}
  assert.equal(f.sends.length,3);
  assert.equal((await f.call('plan_executor_status')).details.active,false);
  await assert.rejects(readFile(f.marker),{code:'ENOENT'});
});

test('stop and session boundaries invalidate a read already in flight', async t=>{
  for(const boundary of ['stop-plan','session_start','session_before_switch','session_before_fork','session_before_tree','session_tree','session_shutdown']) {
    const f=await fixture(t);
    await f.cmd('execute-plan','PLAN.md');
    const pending=f.emit('agent_end');
    if(boundary==='stop-plan')await f.cmd(boundary); else await f.emit(boundary);
    await pending; await f.emit('agent_end');
    assert.equal(f.sends.length,1,boundary);
    assert.equal(f.input(),undefined,boundary);
    assert.equal((await f.call('plan_executor_status')).details.active,false,boundary);
  }
});

test('old generation cannot complete or continue a replacement plan', async t=>{
  const f=await fixture(t);
  await f.cmd('execute-plan','PLAN.md');
  await writeFile(f.plan,'- [x] First\n');
  const newer=join(f.cwd,'new','PLAN.md'); await mkdir(join(f.cwd,'new'));
  await writeFile(newer,'- [ ] New item\n');
  const old=f.emit('agent_end');
  await f.cmd('execute-plan',newer);
  await old;
  assert.equal(f.sends.length,2);
  await assert.rejects(readFile(f.marker),{code:'ENOENT'});
  assert.equal((await f.call('plan_executor_status')).details.resolvedPlanPath,newer);
});

test('stale selector result cannot restart after stop or session change', async t=>{
  for(const event of ['stop-plan','session_before_switch','session_before_tree','session_shutdown']) {
    const f=await fixture(t); let settle;
    f.ctx.ui.select=async(_title,labels)=>new Promise(resolve=>{settle=()=>resolve(labels[0]);});
    const pending=f.cmd('execute-plan');
    if(event==='stop-plan')await f.cmd(event);else await f.emit(event);
    settle();await pending; assert.equal(f.sends.length,0,event);
  }
});

test('cancelled tool and terminal abort do not continue', async t=>{
  const f=await fixture(t), controller=new AbortController();controller.abort();
  await assert.rejects(f.call('start_plan_executor',{confirmAutonomousExecution:true},controller.signal),/cancelled/);
  await f.cmd('execute-plan','PLAN.md');
  f.input()('\x1b'); await f.emit('agent_end');assert.equal(f.sends.length,1);
});

test('failed dispatch stops only its own generation', async t=>{
  const f=await fixture(t);let reject;
  f.api.sendUserMessage=(...args)=>{f.sends.push(args);return new Promise((_,fail)=>{reject=fail;});};
  await f.cmd('execute-plan','PLAN.md'); const oldReject=reject;
  await f.cmd('execute-plan','PLAN.md'); oldReject(new Error('old failure'));await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await f.call('plan_executor_status')).details.active,true);
  reject(new Error('new failure')); await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await f.call('plan_executor_status')).details.active,false);
});

test('default tool resolution selects latest unmarked archive and explicit paths keep bytes', async t=>{
  const f=await fixture(t);await rm(f.plan);
  const previousAgentDir=process.env.PI_CODING_AGENT_DIR;
  const isolatedAgentDir=await mkdtemp(join(tmpdir(),'executor-agent-'));
  process.env.PI_CODING_AGENT_DIR=isolatedAgentDir;
  t.after(async()=>{
    if(previousAgentDir===undefined)delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR=previousAgentDir;
    await rm(isolatedAgentDir,{recursive:true,force:true});
  });
  const archiveRoot=join(isolatedAgentDir,'docs');
  const older=join(archiveRoot,'executor-older'),newer=join(archiveRoot,'executor-newer');
  await mkdir(older,{recursive:true});await mkdir(newer,{recursive:true});
  await writeFile(join(older,'PLAN.md'),'- [ ] Older\n');await writeFile(join(newer,'PLAN.md'),'- [ ] Newer\n');
  const {utimes}=await import('node:fs/promises');await utimes(join(older,'PLAN.md'),1,1);await utimes(join(newer,'PLAN.md'),2,2);
  const result=await f.call('start_plan_executor',{confirmAutonomousExecution:true});
  assert.equal(result.details.resolvedPlanPath,join(newer,'PLAN.md'));
  await f.cmd('stop-plan');await writeFile(join(newer,'.plan-executor-complete'),'retain existing\n');
  const next=await f.call('start_plan_executor',{confirmAutonomousExecution:true});
  assert.equal(next.details.resolvedPlanPath,join(older,'PLAN.md'));
  await f.cmd('stop-plan');await f.cmd('execute-plan','executor-older');
  assert.equal((await f.call('plan_executor_status')).details.resolvedPlanPath,join(older,'PLAN.md'));
  assert.equal(await readFile(join(older,'PLAN.md'),'utf8'),'- [ ] Older\n');
});

test('stop tool cancels a pending picker even when no loop is active', async t=>{
 const f=await fixture(t);let settle;
 f.ctx.ui.select=(_title,labels)=>new Promise(resolve=>{settle=()=>resolve(labels[0]);});
 const pending=f.cmd('execute-plan');await f.call('stop_plan_executor');settle();await pending;
 assert.equal(f.sends.length,0);
});
