import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { createExtensionRequestStore } from '../public/session-extension-requests.mjs';
import { createSessionContext } from '../public/session-context.mjs';
import { createSessionComposerStore } from '../public/session-composer-store.mjs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const names = ['isWorkspaceOrganizationSupported', 'activeTabContext', 'isCurrentTabContext', 'reconcileReplacedSession',
  'observeSessionState', 'invalidateActiveSession', 'retireSessionDialogs', 'api', 'refreshState'];
const functions = names.map(name => {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');

function fixture({ workspaceOrganizationContext: initialWorkspaceOrganizationContext = null, tabs: initialTabs = [{ id: 'tab-a' }] } = {}) {
  const context = vm.createContext({
    assert,
    createSessionContext,
    createSessionComposerStore,
    createExtensionRequestStore,
    initialWorkspaceOrganizationContext,
    initialTabs,
  });
  vm.runInContext(`
const sessionContext = createSessionContext();
const composerStore = createSessionComposerStore();
const extensionRequests = createExtensionRequestStore(), promptRoutingTabs = new Set();
const guidedGitLaunchPermits = {clearTab(){}};
let workspaceOrganizationContext = initialWorkspaceOrganizationContext;
const supersededTargets = [];
const sessionOrganizationSync = { noteSupersededTarget: target => supersededTargets.push(target) };
let activeDialogCancel=null;
const elements={dialog:{open:false}};
let activeTabId = 'tab-a';
sessionContext.activate(activeTabId);
let activeTabGeneration = sessionContext.generation;
let currentState = {sessionId:'session-a',model:{id:'model-a'}};
sessionContext.observeSession(activeTabId,currentState.sessionId);
let latestMessages = [{role:'user',content:'old session'}];
let latestMessagesSessionKey='tab-a|session-a', transientMessages=[], latestStats={tokens:10};
const tabMessagesCache=new Map([[activeTabId,{messages:latestMessages}]]);
const tabStatsCache=new Map([[activeTabId,latestStats]]), tabStateCache=new Map();
const liveToolRuns=new Map(), inFlightGetRequests=new Map();
const scopedModelsGetKey=()=>"";
const fileViews=new Map([[activeTabId,{dirty:true,text:'unsaved file'}]]);
const queued=[], connected=[], refreshed=[], errors=[], network=[];
const queueMicrotask=fn=>queued.push(fn);
const noop=()=>{};
const citations={dismiss:noop}, closeFeedbackMenu=noop, renderFeedbackTray=noop, actionFeedbackByTab=new Map(), feedbackSending=new Set();
let samplingParametersRequestSerial=0, samplingParametersLoading=false, samplingParametersState=null, samplingParametersStateTabId=null;
const setSamplingParametersDraft=noop, renderSamplingParameters=noop, renderAppRunnerInfoDialog=noop;
const restoredShelves=[], sessionShelfState={restore:id=>restoredShelves.push(id)}, scheduleTabsRender=noop;
const activityQueue={activate(){}}, latestQueuedMessagesByTab=new Map();
const activityIntercom={prune:noop,activate:noop}, projectTargetFromContext=ctx=>ctx,renderIntercomActivityLinks=noop,tabs=initialTabs.map(tab=>({...tab}));
const clearRefreshTimers=noop, cancelNormalStreamRenders=noop, resetStreamBubble=noop, resetChatOutput=noop;
const connectEvents=ctx=>connected.push(ctx);
const refreshAll=async ctx=>refreshed.push(ctx);
const addEvent=error=>errors.push(error);
const scopedApiPath=(path,tabId)=>path+'?tab='+tabId;
const apiUncached=(url)=>new Promise(resolve=>network.push({url,resolve}));
const gitFooterRelevantStateChanged=()=>false, modelStateKey=()=>'';
const syncActiveTabActivityFromState=noop, syncRunIndicatorFromState=noop;
const renderStatus=noop, requestGitFooterWebuiPayload=noop;
const mobilePhoneExperienceInstalled=false;
const cacheMessagesForTab=noop, resolveMessagesSessionKey=()=>'';
${functions}
`, context);
  return code => vm.runInContext(code, context);
}

test('authoritative replacement discards session projections and schedules only the current reconciliation', async () => {
  const run=fixture();
  await run(`(async()=>{
    const before=activeTabContext();
    actionFeedbackByTab.set(activeTabId,new Map());
    feedbackSending.add(activeTabId);
    observeSessionState(before,currentState);
    assert.equal(connected.length,0);
    const replaced=observeSessionState(before,{sessionId:'session-b'});
    assert.equal(isCurrentTabContext(before),false);
    assert.equal(isCurrentTabContext(replaced),true);
    assert.equal(latestMessages.length,0);
    assert.equal(actionFeedbackByTab.has(activeTabId),false);
    assert.equal(feedbackSending.has(activeTabId),false);
    assert.deepEqual(restoredShelves,[activeTabId]);
    assert.equal(tabMessagesCache.has(activeTabId),false);
    assert.equal(latestStats,null);
    assert.equal(fileViews.get(activeTabId).text,'unsaved file');
    assert.equal(connected[0],replaced);
    const newest=observeSessionState(replaced,{sessionId:'session-c'});
    for(const callback of queued)callback();
    await Promise.resolve();
    assert.equal(refreshed.length,1);
    assert.equal(refreshed[0],newest);
  })()`);
});

test('explicit replacement preserves draft and attachment references and rejects stale completion', () => {
  const run=fixture();
  run(`
    const before=activeTabContext(), attachment={file:{name:'draft.txt'}};
    composerStore.setDraft(activeTabId,'unsent prompt');
    composerStore.setAttachments(activeTabId,[attachment]);
    const replacement=invalidateActiveSession(before);
    assert.equal(currentState,null);
    assert.equal(isCurrentTabContext(replacement),true);
    assert.equal(invalidateActiveSession(before),null);
    assert.equal(connected.length,1);
    observeSessionState(replacement,{sessionId:'session-b'});
    assert.equal(connected.length,1);
    assert.equal(composerStore.getDraft(activeTabId),'unsent prompt');
    assert.equal(composerStore.getAttachments(activeTabId)[0],attachment);
  `);
});

test('scoped GET deduplication cannot reuse an old session request after replacement', async () => {
  const run=fixture();
  await run(`(async()=>{
    const old=api('/api/state'), shared=api('/api/state');
    assert.equal(network.length,1);
    invalidateActiveSession(activeTabContext());
    const fresh=api('/api/state');
    assert.equal(network.length,2);
    network[0].resolve({data:{sessionId:'old'}});
    await old;await shared;
    assert.equal(inFlightGetRequests.size,1);
    network[1].resolve({data:{sessionId:'new'}});
    assert.equal((await fresh).data.sessionId,'new');
    assert.equal(inFlightGetRequests.size,0);
  })()`);
});

test('an old state response cannot overwrite a replaced session', async () => {
  const run=fixture();
  await run(`(async()=>{
    const pending=refreshState();
    invalidateActiveSession(activeTabContext());
    network[0].resolve({data:{sessionId:'session-a',model:{id:'old-model'}}});
    await pending;
    assert.equal(currentState,null);
    assert.equal(tabStateCache.size,0);
  })()`);
});

test('authoritative replacement in shared organization mode supersedes transient target without legacy shelf restore', () => {
  const transientTarget = { kind: 'transient', token: 'tok-a', boot: 'boot-1', tabId: 'tab-a', createdAt: '2026-12-17T00:00:00Z', generation: 1 };
  const run = fixture({
    workspaceOrganizationContext: {
      boot: 'boot-1',
      catalogId: 'cat-1',
      workspaceId: 'ws-1',
      initialWorkspaceId: 'ws-1',
      activationGeneration: 1,
      revision: 1,
      status: 'ready',
      readOnly: false,
    },
    tabs: [{ id: 'tab-a', organizationTarget: transientTarget }],
  });
  run(`
    assert.equal(isWorkspaceOrganizationSupported(), true);
    const before = activeTabContext();
    const replaced = observeSessionState(before, { sessionId: 'session-b' });
    assert.equal(isCurrentTabContext(replaced), true);
    assert.deepEqual(restoredShelves, []);
    assert.equal(supersededTargets.length, 1);
    assert.equal(supersededTargets[0].token, 'tok-a');

    // A saved organizationTarget is preserved on the server and must not be superseded as transient.
    tabs[0].organizationTarget = { kind: 'saved', path: '/sessions/b.jsonl', sessionId: 'session-b' };
    observeSessionState(replaced, { sessionId: 'session-c' });
    assert.deepEqual(restoredShelves, []);
    assert.equal(supersededTargets.length, 1);
  `);
});
