import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import fsPromises from 'node:fs/promises';
import {registerHooks,syncBuiltinESMExports} from 'node:module';

const ompKeyStub='data:text/javascript,'+encodeURIComponent(`
  export function decodeKey(data) {
    const map = { '\\x1b': 'escape', '\\x03': 'ctrl+c', '\\r': 'enter', '\\n': 'enter', '\\x1b[A': 'up', '\\x1b[B': 'down' };
    return { kind: 'press', id: map[data] ?? data };
  }
`);
const keyHook=registerHooks({
  resolve(specifier,context,next){
    if(specifier==='@oh-my-pi/pi-tui/driver/input/keys'){
      try{return next(specifier,context);}
      catch(error){if(error?.code==='ERR_MODULE_NOT_FOUND')return {shortCircuit:true,url:ompKeyStub};throw error;}
    }
    return next(specifier,context);
  },
});
const {default:ompExecutor}=await import('../omp.ts');
keyHook.deregister();

async function fixture(t){
 const cwd=await mkdtemp(join(tmpdir(),'executor-native-'));t.after(()=>rm(cwd,{recursive:true,force:true}));
 await writeFile(join(cwd,'PLAN.md'),'- [ ] Native fixture\n');
 const handlers=new Map(),commands=new Map(),tools=new Map(),timers=new Set(),sends=[];
 let pending=false,idle=true,custom;
 const notifications=[];
 const ctx={cwd,hasUI:true,mode:'tui',isIdle:()=>idle,hasPendingMessages:()=>pending,
  setTimeout(cb){timers.add(cb);return cb;},clearTimer(id){timers.delete(id);},
  ui:{theme:{fg:(_,t)=>t},notify(message){notifications.push(message);},setStatus(){},onTerminalInput(){return ()=>{};},custom:(factory,opts)=>custom(factory,opts)}};
 const api={on(n,h){handlers.set(n,[...(handlers.get(n)??[]),h]);},registerCommand(n,c){commands.set(n,c);},registerTool(t){tools.set(t.name,t);},sendUserMessage(...args){sends.push(args);}};
 ompExecutor(api);
 return {ctx,commands,tools,timers,sends,notifications,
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

// Hold delivery, not the filesystem operation: errors and bytes are genuine.
async function holdFirstRead(f, action) {
 const original=fsPromises.readFile;let release,entered,first=true;
 const ready=new Promise(resolve=>{entered=resolve;});
 const gate=new Promise(resolve=>{release=resolve;});
 fsPromises.readFile=async(...args)=>{
  if(args[0]!==join(f.ctx.cwd,'PLAN.md')||!first)return original(...args);
  first=false;
  try{const value=await original(...args);entered();await gate;return value;}
  catch(error){entered();await gate;throw error;}
 };syncBuiltinESMExports();
 try{await action(ready,release);}
 finally{release();fsPromises.readFile=original;syncBuiltinESMExports();}
}
for(const complete of [false,true])test(`newer native final during old read settles ${complete?'completed':'unfinished'} checklist once`,async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 await holdFirstRead(f,async(ready,release)=>{
  await f.emit('agent_end');const old=f.flush();await ready;
  await f.emit('agent_start');
  if(complete)await writeFile(join(f.ctx.cwd,'PLAN.md'),'- [x] Native fixture\n');
  // Several finished turns coalesce to the latest eligible check.
  await f.emit('agent_end');await f.flush();
  await f.emit('agent_start');await f.emit('agent_end');await f.flush();
  assert.equal(f.sends.length,1);
  release();await old;
 });
 const state=(await f.tools.get('plan_executor_status').execute()).details;
 assert.equal(state.active,!complete);assert.equal(state.idleTurns,complete?0:1);
 assert.equal(f.sends.length,complete?1:2);
 if(complete){
  const marker=await fsPromises.readFile(join(f.ctx.cwd,'.plan-executor-complete'),'utf8');
  assert.match(marker,new RegExp('^completedAt=\\d{4}-[^\\n]+\\nplan='+join(f.ctx.cwd,'PLAN.md')+'\\n$'));
 }else assert.match(f.sends[1][0],/Remaining checklist items: 1\/1/);
});
for(const mode of ['refused path','dismissed picker'])test(`abandoned replacement (${mode}) preserves original settlement`,async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 await holdFirstRead(f,async(ready,release)=>{
  await f.emit('agent_end');const old=f.flush();await ready;
  f.custom(async()=>undefined);
  await f.commands.get('execute-plan').handler(mode==='refused path'?'missing.md':'',f.ctx);
  release();await old;
 });
 assert.equal(f.sends.length,2);assert.match(f.sends[1][0],/Continue executing PLAN.md/);
 assert.equal((await f.tools.get('plan_executor_status').execute()).details.idleTurns,1);
});
for(const obsolete of [true,false])test(`${obsolete?'obsolete':'current'} real read failure ${obsolete?'yields to newer final':'stops and explains'}`,async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 await rm(join(f.ctx.cwd,'PLAN.md'));
 await holdFirstRead(f,async(ready,release)=>{
  await f.emit('agent_end');const old=f.flush();await ready;
  await writeFile(join(f.ctx.cwd,'PLAN.md'),'- [ ] Native fixture\n');
  if(obsolete){await f.emit('agent_start');await f.emit('agent_end');await f.flush();}
  release();await old;
 });
 const state=(await f.tools.get('plan_executor_status').execute()).details;
 assert.equal(state.active,obsolete);assert.equal(f.sends.length,obsolete?2:1);
 assert.equal(f.notifications.some(m=>m.includes('Could not read or mark')), !obsolete);
});
for(const boundary of ['stop-plan','session_tree','replacement'])test(`queued native final is invalidated by ${boundary}`,async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 await holdFirstRead(f,async(ready,release)=>{
  await f.emit('agent_end');const old=f.flush();await ready;
  await f.emit('agent_start');await f.emit('agent_end');await f.flush();
  if(boundary==='stop-plan')await f.commands.get('stop-plan').handler('',f.ctx);
  else if(boundary==='replacement'){
   await writeFile(join(f.ctx.cwd,'other.md'),'- [ ] Replacement\n');
   await f.commands.get('execute-plan').handler('other.md',f.ctx);
  }else await f.emit(boundary);
  release();await old;
 });
 assert.equal(f.sends.length,boundary==='replacement'?2:1);
 assert.equal((await f.tools.get('plan_executor_status').execute()).details.idleTurns,0);
 if(boundary==='replacement'){
  await f.emit('agent_start');await f.emit('agent_end');await f.flush();
  assert.equal(f.sends.length,3);assert.match(f.sends[2][0],/Continue executing other.md/);
 }
});

test('completed replacement settles before the superseded read returns',async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 const directory=join(f.ctx.cwd,'replacement'),plan=join(directory,'PLAN.md'),marker=join(directory,'.plan-executor-complete');
 await fsPromises.mkdir(directory);await writeFile(plan,'- [ ] Replacement\r\n');
 await holdFirstRead(f,async(ready,release)=>{
  await f.emit('agent_end');const old=f.flush();await ready;
  try{
   await f.commands.get('execute-plan').handler(plan,f.ctx);await f.emit('agent_start');
   await writeFile(plan,'- [x] Replacement\r\n');await f.emit('agent_end');await f.flush();
   assert.equal((await f.tools.get('plan_executor_status').execute()).details.active,false);
   const completed=await fsPromises.readFile(marker,'utf8');assert.match(completed,/^completedAt=/);
   assert.equal(f.sends.length,2);
   release();await old;
   assert.equal(await fsPromises.readFile(marker,'utf8'),completed);assert.equal(f.sends.length,2);
  }finally{release();await old;}
 });
});

test('late superseded read cannot release the replacement read or lose its queued final',async t=>{
 const f=await fixture(t);await f.commands.get('execute-plan').handler('PLAN.md',f.ctx);
 const plan=join(f.ctx.cwd,'replacement.md');await writeFile(plan,'- [ ] Replacement\n');
 const original=fsPromises.readFile;let replacementReads=0;
 const held=new Map([join(f.ctx.cwd,'PLAN.md'),plan].map(path=>{
  let enter,release;const ready=new Promise(resolve=>{enter=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  return [path,{ready,gate,enter,release,first:true}];
 }));
 fsPromises.readFile=async(...args)=>{
  if(args[0]===plan)replacementReads++;
  const value=await original(...args),entry=held.get(args[0]);
  if(entry?.first){entry.first=false;entry.enter();await entry.gate;}
  return value;
 };syncBuiltinESMExports();
 let old,replacement;
 try{
  await f.emit('agent_end');old=f.flush();await held.get(join(f.ctx.cwd,'PLAN.md')).ready;
  await f.commands.get('execute-plan').handler(plan,f.ctx);await f.emit('agent_start');await f.emit('agent_end');
  replacement=f.flush();assert.equal(replacementReads,1,'replacement starts its own read while the superseded read is held');await held.get(plan).ready;
  await f.emit('agent_start');await f.emit('agent_end');await f.flush();
  held.get(join(f.ctx.cwd,'PLAN.md')).release();await old;
  assert.equal(replacementReads,1);assert.equal(f.sends.length,2);
  held.get(plan).release();await replacement;
  assert.equal(replacementReads,2);assert.equal(f.sends.length,3);assert.match(f.sends[2][0],/Remaining checklist items: 1\/1/);
  assert.equal((await f.tools.get('plan_executor_status').execute()).details.idleTurns,1);
 }finally{
  for(const entry of held.values())entry.release();await Promise.allSettled([old,replacement]);fsPromises.readFile=original;syncBuiltinESMExports();
 }
});
