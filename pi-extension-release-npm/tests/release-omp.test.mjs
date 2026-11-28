import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import { mkdtemp, mkdir, writeFile, readFile, rm, chmod } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const tui = `export const signal=value=>Object.assign(()=>value,{set:next=>{value=next}});export const jsx=(type,props)=>({type,props});`;
const keymap = `export const widgetKeyMatches=(key,action)=>key.id===({'select.up':'up','select.down':'down','select.pageUp':'pageup','select.pageDown':'pagedown'}[action]);`;
const hooks = registerHooks({ resolve(specifier,context,next) {
  const source = {'@oh-my-pi/pi-tui':tui,'@oh-my-pi/pi-tui/term/keymap':keymap}[specifier];
  return source ? {url:`data:text/javascript,${encodeURIComponent(source)}`,shortCircuit:true} : next(specifier,context);
} });
const { pickPackages, openOutput } = await import('../omp-ui.ts');
const { default: register } = await import('../omp.ts');
hooks.deregister();

function context(cwd='.') {
  const panels=[],notices=[],commands=new Map(),events=new Map();
  const ctx={cwd,mode:'tui',hasUI:true,setTimeout:callback=>setTimeout(callback,0),ui:{
    theme:{fg:(_tone,text)=>text},notify:text=>notices.push(text),setWidget(){},setStatus(){},onTerminalInput:()=>()=>{},getEditorText:()=>'',
    custom(factory,{signal}={}) {
      return new Promise((resolve,reject)=>{
        const onAbort=()=>reject(signal.reason);signal?.addEventListener('abort',onAbort,{once:true});
        const done=value=>{signal?.removeEventListener('abort',onAbort);resolve(value)};
        const node=factory({size:()=>({rows:48}),requestRender(){}},{},{},done);panels.push(node.props);
      });
    },
  }};
  return {ctx,panels,notices,commands,events,api:{registerCommand:(name,spec)=>commands.set(name,spec),on:(name,handler)=>events.set(name,handler),sendUserMessage(){}}};
}
const key=(props,id)=>props.onKey({id,kind:'press'});
async function until(check) {const end=Date.now()+5000;while(!check()){if(Date.now()>end)assert.fail('native fixture timed out');await new Promise(r=>setTimeout(r,10));}}

await test('native selection requires nonempty explicit confirmation and consumes typing/paste',async()=>{
 const f=context(),owned=new AbortController();const pending=pickPackages(f.ctx,owned.signal,{title:'Publish',targets:['a','b'],label:x=>x,summary:'independent summary'});const panel=f.panels[0];
 assert.match(panel.title(),/0\/2/);assert.equal(key(panel,'enter'),true);assert.match(panel.subtitle(),/Nothing selected/);assert.equal(key(panel,'x'),true);assert.equal(panel.onPaste('unrelated'),true);
 key(panel,'space');key(panel,'tab');assert.equal(panel.items()[0].label,'independent summary');key(panel,'tab');key(panel,'down');panel.onSelect('1');key(panel,'space');key(panel,'enter');assert.deepEqual(await pending,['a','b']);
});

await test('native check all/none preserves exact comma-containing target and never starts an empty set',async()=>{
 const f=context();const pending=pickPackages(f.ctx,new AbortController().signal,{title:'Check',targets:['a','dir,comma'],label:x=>x,checks:true});const panel=f.panels[0];key(panel,'ctrl+x');key(panel,'enter');assert.match(panel.title(),/0\/2/);panel.onSelect('1');key(panel,'space');key(panel,'enter');assert.deepEqual(await pending,['dir,comma']);
});

await test('native output owns typing/paste/Enter and keeps scroll, follow, hide/reopen and abort controls',async()=>{
 const f=context(),owned=new AbortController();let aborts=0,hidden=0;const view=openOutput(f.ctx,owned.signal,()=>({title:'Running',lines:['a','b','c']}),{onAbort:()=>aborts++,onHidden:()=>hidden++,onError:assert.fail});
 const panel=f.panels[0];assert.equal(key(panel,'z'),true);assert.equal(key(panel,'enter'),true);assert.equal(panel.onPaste('paste'),true);assert.equal(key(panel,'down'),false);assert.match(panel.subtitle(),/paused/);key(panel,'end');assert.match(panel.subtitle(),/following/);key(panel,'ctrl+c');assert.equal(aborts,1);key(panel,'ctrl+o');assert.equal(hidden,1);view.toggle();assert.equal(f.panels.length,2);view.close();owned.abort();
});

for(const boundary of ['session_tree','session_clear','session_switch','session_branch','session_shutdown']) await test(`native ${boundary} rejects a late check answer and duplicate command`,async()=>{
 const temporary=await mkdtemp(path.join(os.tmpdir(),'release-omp-boundary-'));await mkdir(path.join(temporary,'a'));await writeFile(path.join(temporary,'a/package.json'),'{"name":"@test/a","version":"1.0.0"}');
 try {
  const f=context(temporary);register(f.api);await f.commands.get('release-npm').handler('',f.ctx);await until(()=>f.panels.length===1);await f.commands.get('release-npm').handler('',f.ctx);assert.equal(f.panels.length,1);assert.match(f.notices.at(-1),/already open/);
  const panel=f.panels[0];await f.events.get(boundary)({},f.ctx);assert.throws(()=>key(panel,'enter'),/abort/i);await new Promise(r=>setTimeout(r,20));assert.equal(f.panels.length,1);assert.equal(f.notices.filter(x=>x.includes('failed:')).length,0);
 }finally{await rm(temporary,{recursive:true,force:true})}
});

await test('native actual child result cannot turn a stale publish answer into an upload',async()=>{
 const temporary=await mkdtemp(path.join(os.tmpdir(),'release-omp-publish-'));await mkdir(path.join(temporary,'a'));await mkdir(path.join(temporary,'dev/scripts/release'),{recursive:true});await writeFile(path.join(temporary,'a/package.json'),'{"name":"@test/a","version":"1.0.0"}');await writeFile(path.join(temporary,'dev/scripts/release/cli.mjs'),'');
 const script=path.join(temporary,'dev/scripts/release-workflow.sh');await writeFile(script,`#!/bin/sh\nif [ "$1" = --plan ]; then\n echo 'RELEASE_NPM_EVENT {"target":"a","name":"@test/a","version":"1.0.0","action":"publish-first","status":"ready"}'\nelse\n echo unsafe > upload-intent\nfi\n`);await chmod(script,0o755);
 try {
  const f=context(temporary);register(f.api);await f.commands.get('release-npm').handler('',f.ctx);await until(()=>f.panels.length===1);key(f.panels[0],'enter');await until(()=>f.panels.some(p=>p.title().startsWith('Publish npm packages')));const panel=f.panels.find(p=>p.title().startsWith('Publish npm packages'));key(panel,'space');await f.events.get('session_tree')({},f.ctx);assert.throws(()=>key(panel,'enter'),/abort/i);await assert.rejects(readFile(path.join(temporary,'upload-intent')),{code:'ENOENT'});
 }finally{await rm(temporary,{recursive:true,force:true})}
});

await test('shutdown settles a reserved command even if OMP cancels its deferred timer',async()=>{
 const f=context();let deferred;f.ctx.setTimeout=callback=>{deferred=callback};register(f.api);
 await f.commands.get('release-npm').handler('',f.ctx);
 let timeout;
 try {
  await Promise.race([f.events.get('session_shutdown')({},f.ctx),new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new Error('shutdown waited on a cancelled host timer')),100)})]);
  assert.equal(f.panels.length,0);
 }finally{clearTimeout(timeout);await deferred()}
});
