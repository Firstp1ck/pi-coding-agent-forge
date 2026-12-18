import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { createSessionContext } from '../public/session-context.mjs';
import { createSessionComposerStore } from '../public/session-composer-store.mjs';
import { checkActionTarget } from '../public/shell-actions.mjs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const names = ['threadDisplayTitle', 'activeTabContext', 'isCurrentTabContext', 'invalidateShellSessionActions', 'shellActionTarget',
  'isWorkspaceOrganizationSupported', 'isWorkspaceOrganizationDegraded', 'hasLocalWorkspaceDrafts',
  'hasSharedWorkspaceChoices', 'canSaveCurrentWorkspace',
  'commandPaletteCoreItems', 'commandPaletteTabItems', 'commandPaletteModelItems',
  'commandPaletteSlashItems', 'buildCommandPaletteItems', 'closeCommandPalette',
  'executeCommandPaletteItem', 'refreshState', 'requestManualCompaction'];
// Exercise the actual adapters while keeping unrelated rendering and transport isolated.
const functions = names.map(name => {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, name);
  const end = source.indexOf('\n}', start);
  assert.ok(end > start, name);
  return source.slice(start, end + 2);
}).join('\n');

function fixture() {
  const context = vm.createContext({ checkActionTarget, createSessionContext, createSessionComposerStore, console, assert });
  vm.runInContext(`
let activeTabId='tab_12345678', activeTabGeneration=4, shellActionSessionEpoch=0;
const sessionContext = createSessionContext();
sessionContext.activate(activeTabId);
activeTabGeneration=sessionContext.generation;
const composerStore = createSessionComposerStore();
const observeSessionState = (context,state) => {sessionContext.observeSession(context.tabId,state?.sessionId); return sessionContext.capture(context.tabId);};
let tabs=[{id:activeTabId,title:'A',cwd:'/project'}];
let currentState={sessionId:'session-A',isCompacting:false};
sessionContext.observeSession(activeTabId,currentState.sessionId);
let responseState=currentState, requests=[], errors=[], latestMessages=[];
let tabStateCache=new Map(), availableModels=[];
let workspaceDashboardCollapsed=false, thinkingOutputVisible=false;
let toolOutputGloballyExpanded=false, mobilePhoneExperienceInstalled=false;
let focusedShell={active:false}, focusedShellState={destination:'conversation',inspector:null};
let draftList=[], draftConversations={activeId:null,list(){return draftList;}}, draftCwd='', agentBackend='pi';
let workspaceOrganizationContext=null;
let workspaceDraftSignals={hasLocalDraftsHint:false};
const getWorkspaceDraftSignals=()=>workspaceDraftSignals;
let sharedWorkspacePresenceProvider=null;
let sidebarProjection={pinned:[],top:[]};
const activeDraftCwd=()=>draftCwd;
const document={body:{classList:{contains(){return false;}}}};
const elements={compactButton:{disabled:false,textContent:'Compact'},
  promptInput:{value:''},
  commandPaletteDialog:{open:true,close(){this.open=false;}}};
const noop=()=>{};
const contextUsageDetail=()=>'', footerAutoCompactionEnabled=()=>true;
const footerAutoCompactionToggleAction=()=>'', isOptionalFeatureEnabled=()=>false;
const detectedFeatures=new Set(['gitWorkflow']);
const isOptionalFeatureDetected=id=>detectedFeatures.has(id);
const optionalFeatureUnavailableMessage=id=>\`Feature \${id} unavailable\`;
const hasAvailableCommand=()=>false;
const OPTIONAL_FEATURE_BY_ID=new Map([
  ['tuiToolsCommand',{id:'tuiToolsCommand',setupAvailable:true}],
  ['tuiSkillsCommand',{id:'tuiSkillsCommand',setupAvailable:false}],
  ['gitWorkflow',{id:'gitWorkflow',setupAvailable:true}],
  ['workflows',{id:'workflows',setupAvailable:true}],
  ['safetyGuard',{id:'safetyGuard',setupAvailable:false}],
]);
const optionalFeatureSetupAvailable=feature=>feature?.setupAvailable===true;
const setupRequests=[], settingsOpenRequests=[];
const openOptionalFeatureSetup=feature=>setupRequests.push(feature.id);
const openNativeSettingsDialog=()=>settingsOpenRequests.push({tabId:activeTabId,draftId:draftConversations.activeId,cwd:draftCwd});
const tabIndicator=()=>({label:'Idle'}), normalizeDisplayPath=value=>value;
const hasLoadedRpcCommand=()=>false, commandUnavailableMessage=()=>"Unavailable in this fixture";
const visibleCommands=()=>[], gitFooterRelevantStateChanged=()=>false;
const modelStateKey=()=>'';
const syncActiveTabActivityFromState=noop, syncRunIndicatorFromState=noop;
const renderStatus=noop, requestGitFooterWebuiPayload=noop;
const setRunIndicatorActivity=noop, scrollChatToBottom=noop;
const markContextUsageUnknownAfterCompaction=noop, renderFooter=noop;
const renderContextMeter=noop, renderWorkspaceDashboard=noop;
const scheduleRefreshState=noop, scheduleRefreshMessages=noop;
const scheduleRefreshFooter=noop;
const addEvent=(message,level)=>{if(level==='error')errors.push(message);};
async function api(path,options={}) {
  requests.push({path,tabId:options.tabId,sessionId:currentState.sessionId});
  return {data:responseState};
}
${functions}
`, context);
  return code => vm.runInContext(code, context);
}

test('captured action cannot mutate a replacement session in the same tab', async () => {
  const run = fixture();
  await run(`(async () => {
    const captured = buildCommandPaletteItems().find(a => a.id === 'session:compact');
    responseState = { sessionId: 'session-B', isCompacting: false };
    await refreshState();
    requests = [];
    await executeCommandPaletteItem(captured);
    assert.equal(requests.length, 0);
    assert.match(errors[0], /session has changed/);
    assert.equal(elements.commandPaletteDialog.open, true);
    const refreshed = buildCommandPaletteItems().find(a => a.id === 'session:compact');
    await executeCommandPaletteItem(refreshed);
    assert.equal(requests[0].path, '/api/compact');
    assert.equal(requests[0].sessionId, 'session-B');
  })()`);
});

test('confirmed new session invalidates actions before its state refresh', async () => {
  const run = fixture();
  await run(`(async () => {
    const captured = buildCommandPaletteItems().find(a => a.id === 'session:compact');
    invalidateShellSessionActions(activeTabId);
    await executeCommandPaletteItem(captured);
    assert.equal(requests.length, 0);
    assert.match(errors[0], /session has changed/);
    assert.equal(activeTabGeneration, 1);
  })()`);
  assert.match(source, /event.command === "new_session"[\s\S]*?invalidateShellSessionActions\(tabId\)/);
  assert.match(source, /await api\("\/api\/new-session"[\s\S]*?invalidateShellSessionActions\(tabContext.tabId\)/);
});

for (const transition of ['currentState.isCompacting = true', 'composerStore.beginCompaction(activeTabId)']) {
  test(`Compact rechecks live availability: ${transition}`, async () => {
    const run = fixture();
    await run(`(async () => {
      const captured = buildCommandPaletteItems().find(a => a.id === 'session:compact');
      assert.equal(captured.available, true);
      ${transition};
      await executeCommandPaletteItem(captured);
      assert.equal(requests.length, 0);
      assert.match(errors[0], /compaction is already running/);
      assert.equal(elements.commandPaletteDialog.open, true);
    })()`);
  });
}

test('unrelated tab invalidation and same-session refresh retain actions', async () => {
  const run = fixture();
  await run(`(async () => {
    const captured = buildCommandPaletteItems().find(a => a.id === 'session:compact');
    invalidateShellSessionActions('other-tab');
    await refreshState();
    requests = [];
    await executeCommandPaletteItem(captured);
    assert.equal(requests[0].path, '/api/compact');
    assert.equal(errors.length, 0);
  })()`);
});

test('a pending real compaction request rejects a second palette invocation and releases its lock', async () => {
  const run = fixture();
  await run(`(async () => {
    const captured = buildCommandPaletteItems().find(a => a.id === 'session:compact');
    let release, requestCount = 0;
    api = async () => { requestCount += 1; return new Promise(resolve => { release = resolve; }); };
    const first = requestManualCompaction();
    assert.equal(composerStore.isCompactionPending(activeTabId), true);
    await executeCommandPaletteItem(captured);
    assert.equal(requestCount, 1);
    assert.match(errors[0], /compaction is already running/);
    release({ data: {} });
    await first;
    assert.equal(composerStore.isCompactionPending(activeTabId), false);
    assert.equal(buildCommandPaletteItems().find(a => a.id === 'session:compact').available, true);
  })()`);
});


test('explicit Setup actions retain current availability and captured session checks', async () => {
  const run = fixture();
  await run(`(async () => {
    const tools = buildCommandPaletteItems().find(action => action.id === 'settings:tools-setup');
    const skills = buildCommandPaletteItems().find(action => action.id === 'settings:skills-setup');
    const gitSetup = buildCommandPaletteItems().find(action => action.id === 'settings:git-workflow-setup');
    const workflowSetup = buildCommandPaletteItems().find(action => action.id === 'settings:workflow-setup');
    const safetySetup = buildCommandPaletteItems().find(action => action.id === 'settings:safety-guard-setup');
    assert.equal(tools.available, true);
    assert.equal(skills.available, false);
    assert.equal(gitSetup.available, true);
    assert.equal(workflowSetup.available, true);
    assert.equal(safetySetup.available, false);
    await executeCommandPaletteItem(skills);
    await executeCommandPaletteItem(safetySetup);
    assert.equal(setupRequests.length, 0);
    await executeCommandPaletteItem(tools);
    await executeCommandPaletteItem(gitSetup);
    await executeCommandPaletteItem(workflowSetup);
    assert.deepEqual(setupRequests, ['tuiToolsCommand', 'gitWorkflow', 'workflows']);
    setupRequests.length = 0;
    invalidateShellSessionActions(activeTabId);
    await executeCommandPaletteItem(tools);
    assert.equal(setupRequests.length, 0);
    assert.match(errors.at(-1), /session has changed/);
  })()`);
});

test('draft-ok Runtime settings captures draft identity and rejects same-folder draft switch or cwd change', async () => {
  const run = fixture();
  await run(`(async () => {
    const liveSettings = buildCommandPaletteItems().find(action => action.id === 'native:settings');
    assert.equal(liveSettings.scope, 'draft-ok');
    assert.equal(checkActionTarget(liveSettings, shellActionTarget()).ok, true);
    await executeCommandPaletteItem(liveSettings);
    assert.equal(settingsOpenRequests.length, 1);

    // Switch to draft A in /project
    activeTabId = null;
    sessionContext.activate(null);
    activeTabGeneration = sessionContext.generation;
    draftConversations.activeId = 'draft-A';
    draftCwd = '/project';
    settingsOpenRequests.length = 0;

    const draftSettings = buildCommandPaletteItems().find(action => action.id === 'native:settings');
    assert.equal(draftSettings.target.tabId, null);
    assert.equal(draftSettings.target.draftId, 'draft-A');
    assert.equal(draftSettings.target.cwd, '/project');
    assert.equal(checkActionTarget(draftSettings, shellActionTarget()).ok, true);
    await executeCommandPaletteItem(draftSettings);
    assert.equal(settingsOpenRequests.length, 1);

    // Same-folder switch to draft B must invalidate captured draft-A action
    draftConversations.activeId = 'draft-B';
    assert.equal(checkActionTarget(draftSettings, shellActionTarget()).ok, false);
    await executeCommandPaletteItem(draftSettings);
    assert.equal(settingsOpenRequests.length, 1);
    assert.match(errors.at(-1), /active draft has changed/);

    // Same draft ID with changed cwd must also invalidate captured action
    const draftBSettings = buildCommandPaletteItems().find(action => action.id === 'native:settings');
    draftCwd = '/other-project';
    assert.equal(checkActionTarget(draftBSettings, shellActionTarget()).ok, false);
    await executeCommandPaletteItem(draftBSettings);
    assert.equal(settingsOpenRequests.length, 1);
    assert.match(errors.at(-1), /working directory has changed/);

    // OMP backend disables Pi-only settings/auth actions with clear reason even on drafts
    agentBackend = 'omp';
    const ompItems = buildCommandPaletteItems();
    for (const id of ['native:settings', 'native:login', 'native:logout']) {
      const item = ompItems.find(action => action.id === id);
      assert.equal(item.available, false, id + ' should be unavailable on OMP');
      assert.match(item.unavailableReason, /OMP backend/);
      assert.equal(checkActionTarget(item, shellActionTarget()).ok, false);
    }
  })()`);
});

test('Workspace: Save follows legacy, shared organization, and degraded availability rules', async () => {
  const run = fixture();
  await run(`(async () => {
    // Explicit legacy mode (no workspace organization): requires at least one open tab.
    assert.equal(isWorkspaceOrganizationSupported(), false);
    const legacySave = buildCommandPaletteItems().find(action => action.id === 'workspace:save');
    assert.ok(legacySave, 'legacy mode with open tabs should offer Workspace: Save');
    assert.match(legacySave.description, /Capture all open threads/);

    tabs = [];
    activeTabId = null;
    draftList = [{ id: 'draft-1', cwd: '/project' }];
    assert.equal(buildCommandPaletteItems().find(action => action.id === 'workspace:save'), undefined, 'legacy mode without open tabs must not offer Workspace: Save');

    // Shared organization mode: zero-tab workspaces with local drafts or shared choices remain saveable.
    workspaceOrganizationContext = {
      boot: 'boot-1',
      catalogId: 'cat-1',
      workspaceId: 'ws-1',
      activationGeneration: 1,
      status: 'ready',
      readOnly: false,
    };
    assert.equal(isWorkspaceOrganizationSupported(), true);
    const sharedDraftSave = buildCommandPaletteItems().find(action => action.id === 'workspace:save');
    assert.ok(sharedDraftSave, 'shared mode with local drafts should offer Workspace: Save even with zero open tabs');
    assert.match(sharedDraftSave.description, /saved Unsettled threads, pins, groups, and local drafts/);

    draftList = [];
    assert.equal(buildCommandPaletteItems().find(action => action.id === 'workspace:save'), undefined, 'shared mode with no tabs, drafts, or shared choices should omit Workspace: Save');

    sharedWorkspacePresenceProvider = () => ({ hasSharedChoices: true, savedUnsettledCount: 1, pinCount: 1 });
    assert.ok(buildCommandPaletteItems().find(action => action.id === 'workspace:save'), 'shared mode with saved unsettled or pinned choices should offer Workspace: Save');

    // Degraded shared storage blocks saving even when tabs and choices exist, while keeping Load available.
    tabs = [{ id: 'tab_12345678', title: 'A', cwd: '/project' }];
    workspaceOrganizationContext = { ...workspaceOrganizationContext, status: 'degraded', readOnly: true };
    assert.equal(isWorkspaceOrganizationDegraded(), true);
    assert.equal(buildCommandPaletteItems().find(action => action.id === 'workspace:save'), undefined, 'degraded organization storage must omit Workspace: Save');
    assert.ok(buildCommandPaletteItems().find(action => action.id === 'workspace:load'), 'Workspace: Load should remain listed in degraded mode');
  })()`);
});
