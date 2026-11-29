import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import piReview from '../index.ts';
import ompReview from '../omp.ts';
import { startReview, refreshReview, currentReview } from '../src/review.ts';

async function fixture(t, host = 'omp') {
  const root = await mkdtemp(path.join(os.tmpdir(), 'aur-native-'));
  const prior = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = path.join(root, 'agent');
  const repo = path.join(root, 'repo');
  await (await import('node:fs/promises')).mkdir(repo);
  const git = (...args) => { const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  git('init','-q');git('config','user.email','fixture@example.invalid');git('config','user.name','Fixture');
  await writeFile(path.join(repo,'file.txt'),'base\n');git('add','.');git('commit','-qm','base');
  await writeFile(path.join(repo,'file.txt'),'reviewed\n');
  const commands = new Map(), events = new Map(), tools = new Map(), notices = [], decisions = [], prompts = [];
  (host === 'omp' ? ompReview : piReview)({
    registerCommand: (n,c) => commands.set(n,c), registerTool: t => tools.set(t.name,t),
    on: (n,h) => events.set(n,[...(events.get(n)??[]),h]),
    events: { emit: (n,e) => decisions.push(e) }, sendUserMessage: (...a) => prompts.push(a),
  });
  const ctx = { cwd: repo, mode: 'tui', hasUI: true, isIdle:()=>true,
    ui: { notify: (message)=>notices.push(message), setWidget(){}, select: async()=> 'Done', confirm: async()=>true, editor:async()=> 'Fix one line.\nVerify it.' } };
  t.after(async()=>{ if(prior===undefined) delete process.env.PI_CODING_AGENT_DIR;else process.env.PI_CODING_AGENT_DIR=prior;await rm(root,{recursive:true,force:true}); });
  const command = args => commands.get('aur-review').handler(args,ctx);
  const emit = async n => { for(const h of events.get(n)??[]) await h({},ctx); };
  return {repo,git,ctx,command,emit,notices,decisions,prompts,tools};
}

test('native menu decline refuses a record refreshed before choosing decline', async t => {
 const f=await fixture(t);let replacement;
 f.ctx.ui.select=async()=>{replacement=await refreshReview(f.repo);return 'Decline with comments';};
 await f.command('start');
 const current=await currentReview(f.repo);
 assert.equal(current.updatedAt,replacement.updatedAt);
 assert.equal(current.decision.state,'pending');
 assert.equal(f.decisions.length,0);assert.equal(f.prompts.length,0);
 assert.ok(f.notices.some(n=>/record.*changed|changed.*record/i.test(n)),f.notices.join('\n'));
});

test('native menu decline preserves ordinary comments and sends only its own decision', async t => {
 const f=await fixture(t);f.ctx.ui.select=async()=> 'Decline with comments';
 await f.command('start');
 assert.equal((await currentReview(f.repo)).decision.comments,'Fix one line.\nVerify it.');
 assert.equal(f.decisions.length,1);assert.equal(f.prompts.length,1);
 assert.equal(f.decisions[0].decision,'declined');
});

for(const scope of ['staged','working-tree'])test(`native ${scope} summary identifies the reviewed Git content`,async t=>{
 const f=await fixture(t);f.git('add','file.txt');
 await writeFile(path.join(f.repo,'file.txt'),'unrelated unstaged bytes\n');
 await writeFile(path.join(f.repo,'new.txt'),'untracked bytes\n');
 assert.match(f.git('diff','--cached','--'),/\+reviewed/);
 assert.doesNotMatch(f.git('diff','--'),/\+reviewed/);
 f.ctx.ui.select=async()=> 'Review changes summary';
 await f.command(`start --scope ${scope}${scope==='staged'?' --origin guided-git':''}`);
 const summary=f.notices.at(-1);assert.match(summary,/git diff --cached --/);
 if(scope==='working-tree'){
  assert.match(summary,/git diff --,/);
  assert.match(summary,/git ls-files --others --exclude-standard --/);
 }
 assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.equal(f.decisions.length,0);
});

for (const host of ['pi','omp']) for (const action of ['approve','decline']) {
  test(`${host} ${action} refuses a replacement displayed record even with identical Git bytes`, async t => {
    const f=await fixture(t,host);await startReview(f.repo);
    const replace=async()=>{await refreshReview(f.repo);return action==='approve'?true:'Fix this.\nCheck again.';};
    f.ctx.ui.confirm=replace;f.ctx.ui.editor=replace;
    await f.command(action);
    assert.equal((await currentReview(f.repo)).decision.state,'pending');
    assert.equal(f.decisions.length,0);assert.equal(f.prompts.length,0);
    assert.match(f.notices.at(-1),/record changed/);
  });
}

test('native approval refuses changed Git bytes without approving',async t=>{
 const f=await fixture(t);await startReview(f.repo);
 f.ctx.ui.confirm=async()=>{await writeFile(path.join(f.repo,'file.txt'),'changed during confirmation\n');return true;};
 await f.command('approve');assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.match(f.notices.at(-1),/stale/);assert.equal(f.decisions.length,0);
});

for (const event of ['session_before_switch','session_before_branch','session_before_tree','session_switch','session_branch','session_tree','session_clear','session_shutdown']) {
 test(`native ${event} aborts the real dialog signal and refuses its late Yes`,async t=>{
  const f=await fixture(t);await startReview(f.repo);let shown;
  const ready=new Promise(r=>shown=r);
  f.ctx.ui.confirm=async(_t,_m,options)=>{assert.ok(options.signal instanceof AbortSignal);shown();await new Promise(r=>options.signal.addEventListener('abort',r,{once:true}));return true;};
  const pending=f.command('approve');await ready;await f.emit(event);await pending;
  assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.equal(f.decisions.length,0);assert.ok(f.notices.some(n=>/cancelled/.test(n)));
 });
}

test('native two minute deadline refuses a late Yes',async t=>{
 const f=await fixture(t);await startReview(f.repo);let shown;
 const ready=new Promise(r=>shown=r);
 f.ctx.ui.confirm=async(_t,_m,{signal})=>{shown();await new Promise(r=>signal.addEventListener('abort',r,{once:true}));return true;};
 t.mock.timers.enable({apis:['setTimeout']});
 const pending=f.command('approve');await ready;t.mock.timers.tick(120000);await pending;
 assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.equal(f.decisions.length,0);
});

test('native duplicate action is refused while one confirmation owns the decision',async t=>{
 const f=await fixture(t);await startReview(f.repo);let shown,answer;
 const ready=new Promise(r=>shown=r);
 f.ctx.ui.confirm=async()=>{shown();return new Promise(r=>answer=r);};
 const first=f.command('approve');await ready;await f.command('close');
 assert.match(f.notices.at(-1),/already in progress/);answer(false);await first;
 assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.equal(f.decisions.length,0);
});

for(const response of [false,undefined])test(`native No or Escape (${response}) leaves pending`,async t=>{
 const f=await fixture(t);await startReview(f.repo);f.ctx.ui.confirm=async()=>response;await f.command('approve');
 assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.equal(f.decisions.length,0);
});

test('native non-TUI decisions refuse even if the host exposes UI methods',async t=>{
 const f=await fixture(t);await startReview(f.repo);f.ctx.mode='rpc';f.ctx.ui.confirm=()=>assert.fail('must not open a dialog');
 for(const a of ['approve','decline']){await f.command(a);assert.match(f.notices.at(-1),/interactive OMP TUI/);}
 assert.equal((await currentReview(f.repo)).decision.state,'pending');
});

test('native staged decision matches independent index bytes and emits the preserved event',async t=>{
 const f=await fixture(t);f.git('add','file.txt');const index=f.git('show',':file.txt');assert.equal(index,'reviewed\n');
 await writeFile(path.join(f.repo,'file.txt'),'unrelated unstaged bytes\n');
 await f.command('start --scope staged --origin guided-git');await f.command('approve');
 const approved=await currentReview(f.repo);assert.equal(approved.decision.state,'approved');assert.equal(f.git('show',':file.txt'),index);
 assert.equal(approved.decision.reviewedStagedContentHash,approved.stagedContentHash);
 assert.equal(f.decisions[0].type,'firstpick.pi-extension-aur-review.decision');assert.equal(f.decisions[0].version,3);assert.equal(f.decisions[0].origin,'guided-git');
 await f.command('refresh');f.ctx.ui.editor=async()=>'';await f.command('decline');assert.equal((await currentReview(f.repo)).decision.state,'pending');
 await f.command('decline');assert.equal(f.prompts.length,0);
 f.ctx.ui.editor=async()=> 'Fix one line.\nVerify it.';await f.command('decline');
 assert.equal((await currentReview(f.repo)).decision.comments,'Fix one line.\nVerify it.');
 assert.match(f.prompts[0][0],/Do not commit, push, or run git add/);assert.match(f.prompts[0][0],/do not run comments as shell commands/);
 await f.command('close');assert.equal((await currentReview(f.repo)).decision.state,'closed');
});

test('native tool is exclusive and only requests pending review; aborted request does nothing',async t=>{
 const f=await fixture(t);const tool=f.tools.get('aur_review_request');assert.equal(tool.concurrency,'exclusive');
 await assert.rejects(tool.execute('id',{},AbortSignal.abort(),()=>{},f.ctx),/abort/i);assert.equal(await currentReview(f.repo),undefined);
 await tool.execute('id',{},new AbortController().signal,()=>{},f.ctx);assert.equal((await currentReview(f.repo)).decision.state,'pending');assert.equal(f.decisions.length,0);
});

test('Pi retains the host context guard after a session replacement during confirmation', async t => {
 const f=await fixture(t,'pi');await startReview(f.repo);let replaced=false;
 Object.defineProperty(f.ctx,'cwd',{get(){if(replaced)throw new Error('Host context is stale after session replacement');return f.repo;}});
 f.ctx.ui.confirm=async()=>{replaced=true;return true;};
 await f.command('approve');assert.equal((await currentReview(f.repo)).decision.state,'pending');
 assert.equal(f.decisions.length,0);assert.match(f.notices.at(-1),/context is stale/);
});
