import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { closeActionTokens, closeConfirmationSnapshot, closeSnapshotConflict, closeWarningLines } from '../public/session-sidebar-actions.mjs';
import { createSessionOrganization } from '../public/session-organization.mjs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
// The close path is run for real, including its cleanup, fallback and warning helpers.
const names = ['refreshTabs', 'newerHistoryVersion', 'closeTerminalTabs', 'applyClosedTabs', 'activateFallbackAfterClose', 'confirmCloseTerminalTabs',
  'closeTargetForTab', 'tabHasCloseWarning', 'closeVisibilityNote', 'deleteFailureClosures',
  'sessionRefForTab', 'tabSessionPath', 'sidebarBoot', 'applyAuthoritativeTabSnapshot', 'applyTabMetadata', 'syncResponseTabs'];
const functions = names.map(name => {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

function fixture({ shared = false } = {}) {
  const sessionOrganization = createSessionOrganization({ storage: memoryStorage() });
  const context = vm.createContext({ assert, AbortController, closeActionTokens, closeConfirmationSnapshot, closeSnapshotConflict, closeWarningLines, sessionOrganization });
  vm.runInContext(`
let tabs=[{id:'a',title:'A',running:true,activity:{isWorking:false}},{id:'b',title:'B',running:true,activity:{isWorking:false}}];
let activeTabId='a',tabsRefreshSerial=0,tabsAuthoritativeApplyCount=0,historyBoot=null,historyRequest=0,historyStatus='initial',savedSessions=[],historyLimit=0;
let historyVersion=null,savedHistoryVersion=null,savedWorkspacesLoaded=true,savedWorkspacesError='',closeUndo=null,startupViewReady=false;
// Explicit legacy/shared boundary controls for the extracted VM fixture.
let workspaceOrganizationContext=null,automaticWorkspaceDraft=null,serverBootIdentity='',serverRestartInProgress=false;
const retiredServerBootIdentities=new Set();
let nextOrgAdoptionAccepted=true;
const isWorkspaceOrganizationSupported=()=>${shared ? 'Boolean(workspaceOrganizationContext)' : 'false'};
const isSidebarOrganizationShared=()=>isWorkspaceOrganizationSupported();
const adoptWorkspaceOrganizationContext=(org)=>{
  if (!nextOrgAdoptionAccepted) return {accepted:false,transition:'rejected',previousContext:workspaceOrganizationContext,currentContext:workspaceOrganizationContext};
  const previousContext=workspaceOrganizationContext;
  workspaceOrganizationContext=org?{...org}:null;
  return {accepted:true,transition:previousContext?'same':'initial',previousContext,currentContext:workspaceOrganizationContext};
};
const reconcileLiveTabIdentityPromotions=()=>{},restoreScopedComposerDraftsForTabs=()=>{},handleSavedSessionsCatalogLoaded=()=>{};
const noteServerBootIdentity=(boot)=>{if(boot&&!retiredServerBootIdentities.has(boot))serverBootIdentity=boot;return false;};
const HISTORY_PAGE_SIZE=50, seeded=[], calls=[], confirms=[], requests=[], foregroundCloses=[];
let confirmAnswer=true, closeResponse=null;
const record=(name)=>(...args)=>calls.push([name,...args]);
const reconcileSessionShelves=(items, options)=>seeded.push([items.map(tab=>tab.id),options.initialBoot]);
const oldSnapshot=tabs.map(tab=>({...tab,activity:{isWorking:true}}));
const closingTerminalTabIds=new Set(), settledSessionIds=new Set(), activityIntercom={prune(){}},subagentTerminalViews=new Map();
const commandCatalogsByTab=new Map([['a',1],['b',1]]),tabMessagesCache=new Map([['a',1],['b',1]]),tabTranscriptDomCache=new Map([['a',1],['b',1]]),btwWidgetDismissedIdsByTab=new Map([['a',1],['b',1]]);
const composerStore={clearTab:record('composer')},sessionContext={invalidate:record('context')},sessionEvents={close(){foregroundCloses.push(activeTabId)}};
const projectRunners={forgetTab:record('runners')},projectFiles={forgetTab:record('files')};
const noop=()=>{},syncTabMetadata=noop,syncBlockedTabNotificationsFromTabs=noop,syncAgentDoneNotificationsFromTabs=noop,rememberServerStartCwd=noop,renderSessionSkillTags=noop,renderTabs=noop,syncTabPolling=noop,prefetchInactiveTabCommandCatalogs=noop;
const clearAttachments=record('attachments'),clearGitWorkflowForTab=record('git'),clearFeatureDecisionStateForTab=record('feature'),removeSubagentTerminalViewsForParent=record('subagents'),syncTerminalCustomGroupsWithTabs=noop,clearOpenTerminalTabGroup=noop;
const setWorkspaceDashboardCollapsed=record('dashboard'),offerUndo=record('undo'),reportSessionShelfResult=noop;
const setTabActivity=noop,updateConversationModeForTab=noop,updateSessionSummaryForTab=noop,renderConversationModeControls=noop,renderWorkflowModeControls=noop,renderSessionSummaryControls=noop;
const events=[],addEvent=(message,level)=>events.push([level,message]),tabHasActiveAgent=()=>false;
const activityForTab=tab=>tab.activity||{},tabIndicator=tab=>({state:tab.pending?'blocked':activityForTab(tab).isWorking?'working':'idle'});
const tabPendingBlockerCount=tab=>tab.pending?1:0,tabAppRunnerRunningRun=tab=>tab.runner?{}:null,workflowRunningCountForTab=id=>tabs.find(tab=>tab.id===id)?.workflow?1:0;
const threadDisplayTitle=title=>title||'',usesSessionShelves=()=>false,sessionShelfRecord=()=>({completionSerial:0}),sessionActivityAt=()=>null;
const confirmQueue=[],appConfirm=async options=>{confirms.push(options);const next=confirmQueue.shift();return next?next(options):confirmAnswer;};
const draftConversations={activeId:null,create:()=>'draft-1',select(id){this.activeId=id;},ensureBlank(){if(!this.activeId)this.activeId='draft-1';return this.activeId;}};
const setActiveTabId=(id)=>{activeTabId=id;calls.push(['active',id]);return {tabId:id};};
const initialTabId=()=>null,restoreStoredTabId=()=>null,resetActiveTabUi=noop,restoreActiveDraft=noop,focusPromptInput=record('focus'),connectEvents=noop,refreshDraftContext=async()=>{},refreshAll=async()=>{},isCurrentTabContext=()=>true,markTabOutputSeen=noop,activeTabContext=()=>({tabId:activeTabId});
const tabsSnapshotSignature=JSON.stringify,tabsRenderSnapshotSignature=JSON.stringify;
const polls=[];
// These cases control every /api/tabs poll by hand. session-sidebar-confirmation.test.mjs runs the real pre-close refresh.
const refreshTabsForClose=async()=>{};
const remoteTitleSupport={rename:null,suggest:null};
const api=(path,options)=>{
  if (path==='/api/tabs') return new Promise(resolve=>polls.push(resolve));
  requests.push({path,body:options.body,marked:[...closingTerminalTabIds]});
  if (closeResponse) return closeResponse(options.body);
  return Promise.resolve({data:{closedIds:['b'],tabs:[{id:'a',title:'A',running:true,activity:{isWorking:false}}]}});
};
${functions}
`,context);
  return code => vm.runInContext(code,context);
}

test('a changed old poll cannot resurrect a successfully closed idle tab', async () => {
  await fixture()(`(async()=>{
    const pending=refreshTabs({signal:new AbortController().signal});
    await closeTerminalTabs(['b']);
    assert.deepEqual(tabs.map(tab=>tab.id),['a']);
    polls[0]({data:{tabs:oldSnapshot}});
    await pending;
    assert.deepEqual(tabs.map(tab=>tab.id),['a']);
    assert.equal(tabs[0].activity.isWorking,false);
    assert.deepEqual(foregroundCloses,[],'inactive close must not close foreground SSE');
  })()`);
});

test('a newer single-tab mutation wins over an old changed collection', async () => {
  await fixture()(`(async()=>{
    const pending=refreshTabs();
    applyTabMetadata({id:'b',title:'Renamed B'});
    polls[0]({data:{tabs:oldSnapshot}});
    await pending;
    assert.equal(tabs.find(tab=>tab.id==='b').title,'Renamed B');
  })()`);
});

test('create or resume collection metadata cannot be erased by an older poll', async () => {
  await fixture()(`(async()=>{
    const pending=refreshTabs();
    const added={id:'c',title:'Resumed',activity:{isWorking:false}};
    syncResponseTabs({data:{tabs:[...tabs,added],tab:added}});
    polls[0]({data:{tabs:oldSnapshot}});
    await pending;
    assert.deepEqual(tabs.map(tab=>tab.id),['a','b','c']);
  })()`);
});

test('reverse refresh completion retains the newer snapshot', async () => {
  await fixture()(`(async()=>{
    const first=refreshTabs(),second=refreshTabs();
    polls[1]({data:{tabs:[{id:'a',title:'Newest'}]}});
    await second;
    polls[0]({data:{tabs:oldSnapshot}});
    await first;
    assert.equal(tabs[0].title,'Newest');
    assert.equal(tabs.length,1);
  })()`);
});

test('aborted scheduled results never mutate metadata even if transport resolves', async () => {
  await fixture()(`(async()=>{
    const controller=new AbortController();
    const pending=refreshTabs({signal:controller.signal});
    controller.abort();
    polls[0]({data:{tabs:oldSnapshot}});
    await pending;
    assert.equal(tabs[0].activity.isWorking,false);
    assert.equal(tabs.length,2);
  })()`);
});

test('a failed close request still answers stale polls with fresh tabs and clears the continuity marker', async () => {
  await fixture()(`(async()=>{
    closeResponse=()=>Promise.reject(new Error('close failed'));
    const closing=closeTerminalTabs(['b']);
    await Promise.resolve();
    assert.deepEqual(requests.map(item=>item.marked),[['b']],'the marker covers the close request');
    for (let i=0;i<50&&!polls.length;i++) await Promise.resolve();
    assert.ok(polls.length>0,'failed close must trigger a refreshTabs poll');
    polls[0]({data:{tabs:[{id:'a',title:'A'},{id:'b',title:'B'}]}});
    await closing;
    assert.deepEqual([...closingTerminalTabIds],[],'the marker is cleared after a failed close');
    assert.deepEqual(calls.filter(([name])=>name==='feature'),[],'nothing is cleaned up when nothing closed');
    assert.ok(events.some(([level,message])=>level==='error'&&message==='close failed'));
    assert.deepEqual(tabs.map(tab=>tab.id),['a','b']);
  })()`);
});

test('a confirmed close drops only the closed tab state and settles its saved conversation', async () => {
  await fixture()(`(async()=>{
    tabs[1].sessionId='sid-b'; tabs[1].sessionFile='/s/b.jsonl'; tabs[1].createdAt='t1';
    const ref={sessionId:'sid-b',path:'/s/b.jsonl',tabId:'b@t1',boot:'session'};
    sessionOrganization.pin(ref);
    await closeTerminalTabs(['b']);
    assert.deepEqual(requests.map(item=>[item.body.ids,item.marked]),[[['b'],['b']]],'every target is marked before the request');
    assert.deepEqual([...closingTerminalTabIds],[]);
    for (const name of ['attachments','composer','context','git','feature','runners','files','subagents']) {
      assert.deepEqual(calls.filter(call=>call[0]===name).map(call=>call[1]),['b'],name+' state is dropped for the closed tab only');
    }
    for (const cache of [commandCatalogsByTab,tabMessagesCache,tabTranscriptDomCache,btwWidgetDismissedIdsByTab]) assert.deepEqual([...cache.keys()],['a']);
    const entry=sessionOrganization.entry(ref);
    assert.equal(entry.place,'settled','close moves surviving history to Settled');
    assert.equal(entry.pin,undefined,'close clears the pin');
    assert.equal(calls.filter(([name])=>name==='undo').length,1,'a single idle close offers Undo');
    assert.deepEqual(confirms,[],'a single idle close does not ask first');
    assert.deepEqual(calls.filter(([name])=>name==='dashboard'),[],'the dashboard stays hidden while tabs remain');
    assert.ok(events.some(([level,message])=>level==='info'&&message==='closed 1 thread'));
    assert.ok(!events.some(([level])=>level==='warn'),'an intentional close is never a warning');
  })()`);
});

test('the last close reveals the workspace dashboard and keeps a draft composer usable', async () => {
  await fixture()(`(async()=>{
    closeResponse=body=>Promise.resolve({data:{closedIds:body.ids,tabs:[]}});
    await closeTerminalTabs(['a','b'],{label:'all threads',allowEmpty:true});
    assert.equal(confirms.length,1,'closing several threads asks first');
    assert.equal(requests[0].body.allowEmpty,true);
    assert.deepEqual(tabs,[]);
    assert.deepEqual(calls.filter(([name])=>name==='dashboard'),[['dashboard',false,{persist:false}]]);
    assert.equal(activeTabId,null);
    assert.equal(draftConversations.activeId,'draft-1','an empty composer stays available');
    assert.ok(calls.some(([name])=>name==='focus'));
    assert.deepEqual(foregroundCloses,['a'],'closing the active tab stops its foreground events');
    assert.ok(events.some(([level,message])=>level==='info'&&message==='closed 2 threads'));
  })()`);
});

test('closing the active tab prefers a remaining tab in the same folder over the server fallback', async () => {
  await fixture()(`(async()=>{
    tabs=[{id:'a',title:'A',cwd:'/x',activity:{}},{id:'b',title:'B',cwd:'/y',activity:{}},{id:'c',title:'C',cwd:'/x',activity:{}}];
    closeResponse=()=>Promise.resolve({data:{closedIds:['a'],tabs:tabs.filter(tab=>tab.id!=='a'),activeTabId:'b'}});
    await closeTerminalTabs(['a'],{allowQuickClose:true});
    assert.equal(activeTabId,'c');
    assert.deepEqual(foregroundCloses,['a']);
    assert.ok(calls.some(([name])=>name==='focus'),'closing from the top tabs focuses the composer');
  })()`);
});

test('runner-only and workflow-only work suppresses quick close and uses stop wording', async () => {
  await fixture()(`(async()=>{
    tabs[1].runner=true;
    confirmAnswer=false;
    await closeTerminalTabs(['b'],{allowQuickClose:true});
    assert.equal(requests.length,0,'a cancelled confirmation closes nothing');
    assert.equal(confirms.length,1,'an active runner requires confirmation');
    assert.equal(confirms[0].title,'Close thread?');
    assert.equal(confirms[0].confirmLabel,'Close and stop work');
    assert.match(confirms[0].summary,/B: app runner active/);
    tabs[1].runner=false; tabs[1].workflow=true;
    await closeTerminalTabs(['b'],{allowQuickClose:true});
    assert.equal(confirms.length,2,'a running workflow requires confirmation');
    assert.match(confirms[1].summary,/B: workflow running/);
    tabs[1].workflow=false;
    await closeTerminalTabs(['b'],{allowQuickClose:false});
    assert.equal(confirms[2].title,'Close thread?');
    assert.equal(confirms[2].confirmLabel,'Close thread','an idle single close uses singular wording');
    assert.match(confirms[2].summary,/its isolated Pi process/);
    assert.match(confirms[2].summary,/No agent work is currently running/);
    await closeTerminalTabs(['a','b'],{label:'Project group'});
    assert.equal(confirms[3].title,'Close 2 threads?');
    assert.equal(confirms[3].confirmLabel,'Close threads');
    assert.match(confirms[3].summary,/Close Project group\\?/);
    assert.match(confirms[3].summary,/their isolated Pi processes/);
    assert.equal(requests.length,0);
  })()`);
});

test('a group close aborts when another member became busy while confirming', async () => {
  await fixture()(`(async()=>{
    closeResponse=body=>Promise.resolve({data:{closedIds:body.ids,tabs:[]}});
    confirmQueue.push(()=>{tabs[1]={...tabs[1],pending:true};return true;},()=>{throw new Error('no second confirmation');});
    await closeTerminalTabs(['a','b'],{label:'Project group'});
    assert.equal(confirms.length,1,'changed work aborts instead of asking a second time');
    assert.equal(requests.length,0,'nothing is closed when the confirmed warning no longer matches');
    assert.ok(events.some(([level,message])=>level==='error'&&/changed while you were confirming/.test(message)),'the abort is explained');
    assert.deepEqual([...closingTerminalTabIds],[],'an aborted close never marks a terminal as closing');
    events.length=0;
    confirmQueue.length=0;
    tabs[1]={...tabs[1],pending:false};
    confirmQueue.push(()=>{tabs[0]={...tabs[0],sessionId:'replaced'};return true;});
    await closeTerminalTabs(['a','b'],{label:'Project group'});
    assert.equal(requests.length,0,'a replaced conversation is not closed');
    assert.ok(events.some(([level,message])=>level==='error'&&/changed while you were confirming/.test(message)));
  })()`);
});

test('all authoritative collection writers use the invalidating boundary', () => {
  const refresh = functions.slice(functions.indexOf('async function refreshTabs'), functions.indexOf('\n}', functions.indexOf('async function refreshTabs')) + 2);
  const apply = functions.slice(functions.indexOf('function applyAuthoritativeTabSnapshot'), functions.indexOf('\n}', functions.indexOf('function applyAuthoritativeTabSnapshot')) + 2);
  const remaining = source.replace(refresh, '').replace(apply, '');
  assert.doesNotMatch(remaining, /^\s*tabs =/m, 'new collection writers must invalidate in-flight snapshots');
});

test('only persisted sessions seed the first complete catalog for each boot', async () => {
  await fixture()(`(async()=>{
    const snapshot=[{id:'a',sessionFile:'reserved.jsonl',conversationStarted:true,hasSavedSession:false},
      {id:'b',sessionFile:'saved.jsonl',hasSavedSession:true}];
    for (const [boot,complete] of [['one',false],['one',true],['one',true],['two',true]]) {
      const pending=refreshTabs();
      polls.shift()({data:{historyBoot:boot,tabs:snapshot,complete}});
      await pending;
      if (!complete) assert.equal(seeded.length,0);
    }
    assert.deepEqual(seeded,[[['b'],'one'],[['b'],'two']]);
  })()`);
});

test('stale retired boot or rejected shared organization responses never overwrite live tabs', async () => {
  await fixture({ shared: true })(`(async()=>{
    retiredServerBootIdentities.add('boot-old');
    const applyBefore=tabsAuthoritativeApplyCount;
    const retired=refreshTabs();
    polls.shift()({data:{historyBoot:'boot-old',tabs:[{id:'stale',title:'Stale'}],organization:{boot:'boot-old',catalogId:'c1',workspaceId:'w1',activationGeneration:1,revision:1}}});
    await retired;
    assert.deepEqual(tabs.map(tab=>tab.id),['a','b'],'retired boot snapshot must be ignored');
    assert.equal(tabsAuthoritativeApplyCount,applyBefore);

    nextOrgAdoptionAccepted=false;
    const rejected=refreshTabs();
    polls.shift()({data:{historyBoot:'boot-new',tabs:[{id:'wrong-ws',title:'Wrong'}],organization:{boot:'boot-new',catalogId:'c1',workspaceId:'w-stale',activationGeneration:1,revision:1}}});
    await rejected;
    assert.deepEqual(tabs.map(tab=>tab.id),['a','b'],'rejected organization scope must not overwrite tabs');
    assert.equal(tabsAuthoritativeApplyCount,applyBefore);
  })()`);
});
