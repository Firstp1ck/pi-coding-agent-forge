import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import fsPromises from 'node:fs/promises';
import {syncBuiltinESMExports} from 'node:module';
import ompExecutor from '../omp.ts';

async function fixture(t){
 const cwd=await mkdtemp(join(tmpdir(),'executor-native-'));t.after(()=>rm(cwd,{recursive:true,force:true}));
 await writeFile(join(cwd,'PLAN.md'),'- [ ] Native fixture\n');
 const handlers=new Map(),commands=new Map(),tools=new Map(),timers=new Set(),sends=[];
 let pending=false,idle=true,custom;
 const ctx={cwd,hasUI:true,mode:'tui',isIdle:()=>idle,hasPendingMessages:()=>pending,
  setTimeout(cb){timers.add(cb);return cb;},clearTimer(id){timers.delete(id);},
  ui:{theme:{fg:(_,t)=>t},notify(){},setStatus(){},onTerminalInput(){return ()=>{};},custom:(factory,opts)=>custom(factory,opts)}};
 const api={on(n,h){handlers.set(n,[...(handlers.get(n)??[]),h]);},registerCommand(n,c){commands.set(n,c);},registerTool(t){tools.set(t.name,t);},sendUserMessage(...args){sends.push(args);}};
 ompExecutor(api);
 return {ctx,commands,tools,timers,sends,
  emit:async(n,e={})=>{for(const h of handlers.get(n)??[])await h(e,ctx);},
  flush:async()=>{for(const cb of [...timers]){timers.delete(cb);await cb();}},
  custom:set=>{custom=set;},pending:set=>{pending=set;},idle:set=>{idle=set;}};
}
test('native final event defers once, intermediate loops do not continue',async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 for(const tool of f.tools.values())assert.equal(tool.concurrency,'exclusive');
 await f.emit('agent_end',{willContinue:true});assert.equal(f.timers.size,0);
 await f.emit('agent_end');await f.emit('agent_end');assert.equal(f.timers.size,1);assert.equal(f.sends.length,1);
 await f.flush();assert.equal(f.sends.length,2);
});
test('native tree, clear, switch, branch and shutdown cancel pending work',async t=>{
 for(const name of ['session_before_switch','session_switch','session_before_branch','session_branch','session_before_tree','session_tree','session_clear','session_shutdown']){
  const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);await f.emit('agent_end');
  await f.emit(name);await f.flush();await f.emit('agent_end');await f.flush();
  assert.equal(f.sends.length,1,name);assert.equal((await f.tools.get('plan_executor_status').execute()).details.active,false,name);
 }
});
test('native pending input and busy agent prevent automatic dispatch',async t=>{
 for(const state of ['pending','idle']){const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 f[state](state==='pending');await f.emit('agent_end');await f.flush();assert.equal(f.sends.length,1,state);}
});
for(const mode of ['pending input','new agent start'])test(`native ${mode} during checklist read yields without spending idle budget`,async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 const original=fsPromises.readFile;let release,entered;
 const ready=new Promise(resolve=>{entered=resolve;});
 fsPromises.readFile=async(...args)=>{
  if(args[0]===join(f.ctx.cwd,'PLAN.md')){entered();await new Promise(resolve=>{release=resolve;});}
  return original(...args);
 };syncBuiltinESMExports();
 try{
  await f.emit('agent_end');const reading=f.flush();await ready;
  if(mode==='pending input')f.pending(true);
  else{f.idle(false);await f.emit('agent_start');f.idle(true);}
  release();await reading;
  assert.equal(f.sends.length,1);
  assert.equal((await f.tools.get('plan_executor_status').execute()).details.idleTurns,0);
 }finally{fsPromises.readFile=original;syncBuiltinESMExports();}
 f.pending(false);await f.emit('agent_end');await f.flush();
 assert.equal(f.sends.length,2);
 assert.equal((await f.tools.get('plan_executor_status').execute()).details.idleTurns,1);
});
test('native picker signal aborts on lifecycle transition and stale response is ignored',async t=>{
 const f=await fixture(t);let settle,signal;
 f.custom((_factory,options)=>{signal=options.signal;return new Promise(resolve=>{settle=resolve;});});
 const command=f.commands.get('execute-plan').handler('',f.ctx);
 await f.emit('session_tree');assert.equal(signal.aborted,true);
 settle({displayPath:'PLAN.md',readPath:join(f.ctx.cwd,'PLAN.md')});await command;assert.equal(f.sends.length,0);
});
test('native stop cancels settlement and restart has a fresh idle budget',async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);await f.emit('agent_end');
 await f.commands.get('stop-plan').handler('',f.ctx);await f.flush();assert.equal(f.sends.length,1);
 await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);assert.equal(f.sends.length,2);
 assert.equal((await f.tools.get('plan_executor_status').execute()).details.idleTurns,0);
});

test('native stop tool closes a pending picker without an active loop',async t=>{
 const f=await fixture(t);let settle,signal;
 f.custom((_factory,options)=>{signal=options.signal;return new Promise(resolve=>{settle=resolve;});});
 const pending=f.commands.get('execute-plan').handler('',f.ctx);
 await f.tools.get('stop_plan_executor').execute('stop',{},undefined,()=>{},f.ctx);
 assert.equal(signal.aborted,true);settle(undefined);await pending;assert.equal(f.sends.length,0);
});
