import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { createSessionContext } from '../public/session-context.mjs';
import { createSessionComposerStore } from '../public/session-composer-store.mjs';
import { createExtensionRequestStore } from '../public/session-extension-requests.mjs';
import { createDraftConversations } from '../public/draft-conversations.mjs';
import { createWorkspaceDraftStore, WORKSPACE_DRAFT_STORAGE_KEY } from '../public/workspace-draft-store.mjs';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const names=['activeTabContext','isCurrentTabContext','reconcileReplacedSession','observeSessionState','invalidateActiveSession','sendDialogResponse','createDialogResponder','sendPrompt','clearPromptInputForRouting','clearAttachments','attachmentsForTab','removeAttachment','retireSessionDialogs','restorePromptInputAfterRoutingError'];
names.push('submitQueuedActionFeedback','queuedActionFeedback','actionFeedbackSteerMessage','postQueuedFeedback','serializeActionFeedback');
const functions=names.map(name=>{const start=source.search(new RegExp(`^(?:async )?function ${name}\\(`,'m'));assert.ok(start>=0,name);return source.slice(start,source.indexOf('\n}',start)+2)}).join('\n');
function extractFunctions(fnNames) {
  return fnNames.map((name) => {
    const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
    assert.ok(start >= 0, `expected function ${name} in public/app.js`);
    return source.slice(start, source.indexOf('\n}', start) + 2);
  }).join('\n');
}
function fixture() {
const context=vm.createContext({ sessionShelfState: { restore() {} }, scheduleTabsRender() {},assert,createSessionContext,createSessionComposerStore,createExtensionRequestStore,console,Blob});
vm.runInContext(`
const sessionContext=createSessionContext(), composerStore=createSessionComposerStore(), extensionRequests=createExtensionRequestStore();
let activeTabId='tab-a';sessionContext.activate(activeTabId);let activeTabGeneration=sessionContext.generation;
const draftSubmissions=new Set(),draftConversations={activeId:null};
let currentState={sessionId:'session-a',isStreaming:false};sessionContext.observeSession(activeTabId,'session-a');
let latestMessages=[],latestMessagesSessionKey='',transientMessages=[],latestStats=null,activeDialogCancel=null,activeTextAttachmentEditor=null;
const tabMessagesCache=new Map(),tabStatsCache=new Map(),tabStateCache=new Map(),liveToolRuns=new Map();
const network=[],revoked=[],queued=[],errors=[],promptRoutingTabs=new Set(),guidedGitLaunchPermits={clearTab(){}};
const elements={dialog:{open:true,close(){this.open=false;}},promptInput:{value:'old prompt'}};
const URL={revokeObjectURL:value=>revoked.push(value)};
const noop=()=>{};
const citations={dismiss:noop}, closeFeedbackMenu=noop, renderFeedbackTray=noop, actionFeedbackByTab=new Map(), feedbackSending=new Set();
const isRunActive=()=>currentState.isStreaming,renderAllMessages=noop,scheduleRefreshMessages=noop,scheduleRefreshFooter=noop;
const addTransientMessage=item=>transientMessages.push(item);
let samplingParametersRequestSerial=0, samplingParametersLoading=false, samplingParametersState=null, samplingParametersStateTabId=null;
const setSamplingParametersDraft=noop, renderSamplingParameters=noop, renderAppRunnerInfoDialog=noop;
const activityQueue={activate(){}}, latestQueuedMessagesByTab=new Map();
const activityIntercom={prune:noop,activate:noop}, projectTargetFromContext=ctx=>ctx,renderIntercomActivityLinks=noop,tabs=[{id:"tab-a"}];
const clearRefreshTimers=noop,cancelNormalStreamRenders=noop,resetStreamBubble=noop,resetChatOutput=noop,connectEvents=noop;
const queueMicrotask=callback=>queued.push(callback),refreshAll=async()=>{};
const addEvent=(...args)=>errors.push(args),applyResponseTab=()=>true,decrementTabPendingBlockerCount=()=>false,renderTabs=noop;
const runIndicatorIsActive=()=>false,scheduleRefreshState=noop,showNextDialog=noop;
const voiceConversationActiveFor=()=>false,handleNativeSlashSelectorCommand=async()=>false,parseUserBashInput=()=>null;
const commandCatalogForTab=()=>null,guidedGitWorkflowCommandForTabCatalog=()=>false,normalizeBusyPromptBehavior=()=>'follow-up';
const busyPromptBehavior='follow-up',resizePromptInput=noop,resumeChatAutoFollow=noop,updateJumpToLatestButton=noop,setComposerActionsOpen=noop;
const markTabWorkingLocally=noop,markTabIdleLocally=noop,appendOptimisticUserPrompt=()=>'',discardOptimisticUserPrompt=noop,setRunIndicatorActivity=noop,clearRunIndicatorActivity=noop,createBrowserPromptRequestId=()=>'browser-id';
const rememberPromptHistory=noop,rememberLastUserPrompt=noop,persistMobileContinuityState=noop,persistDesktopDrafts=noop,hideCommandSuggestions=noop,scheduleRefreshTabs=noop;
const renderAttachmentTray=noop,closeTextAttachmentEditor=noop,closeNativeCommandDialog=noop;
const isWorkspaceOrganizationSupported=()=>false,workspaceContextOwnershipKey=()=>'',captureBrowserContextRequestToken=()=>({boot:null,historyBoot:null,scopeKey:null});
const serverBootIdentity=null,historyBoot=null,draftNavigationRevision=0,isMobileShellV2Active=()=>false;
const sessionOrganizationSync={noteSupersededTarget:noop};
const markConversationComposerSent=()=>false,captureConversationComposerSubmission=()=>null,noteConversationComposerClearedForSend=noop,restoreConversationComposerAfterSendFailure=noop;
const followFreshConversationResponse=async()=>false;
let prepareGate=null; const prepareAttachmentsForPrompt=async()=>prepareGate || ({images:[],uploadedFiles:[],inlineImageIds:new Set()}),composeMessageWithAttachments=message=>message;
const api=(path,options)=>new Promise((resolve,reject)=>network.push({path,options,resolve,reject}));
${functions}
`,context);
return code => vm.runInContext(code,context);
}

test('a run transition cannot change the delivery mode of a feedback click',async()=>{
 await fixture()(`(async()=>{
  const batch=new Map([['second',{key:'second',messageIndex:5,reaction:'up',title:'second'}],
    ['first',{key:'first',messageIndex:1,reaction:'question',title:'first'}]]);
  actionFeedbackByTab.set(activeTabId,batch);
  await submitQueuedActionFeedback('steer');
  await submitQueuedActionFeedback('follow-up');
  currentState.isStreaming=true;
  await submitQueuedActionFeedback('learning');
  assert.equal(network.length,0);
  const pending=submitQueuedActionFeedback('follow-up');
  await submitQueuedActionFeedback('steer');
  assert.equal(network.length,1);
  assert.equal(network[0].path,'/api/follow-up');
  assert.equal(network[0].options.tabId,activeTabId);
  assert.match(network[0].options.body.message,/first[\\s\\S]*second/);
  assert.equal(batch.size,2);
  network[0].resolve({});
  await pending;
  assert.equal(batch.size,0);
  assert.equal(elements.promptInput.value,'old prompt');
 })()`);
});

test('a late feedback response cannot remove a replacement session draft or release its send lock',async()=>{
 await fixture()(`(async()=>{
  currentState.isStreaming=true;
  const item={key:'same',messageIndex:1,reaction:'up',title:'old'};
  actionFeedbackByTab.set(activeTabId,new Map([[item.key,item]]));
  const pending=submitQueuedActionFeedback('steer');
  assert.equal(network[0].path,'/api/steer');
  invalidateActiveSession(activeTabContext());
  const replacement={...item,title:'replacement'};
  actionFeedbackByTab.set(activeTabId,new Map([[item.key,replacement]]));
  feedbackSending.add(activeTabId);
  network[0].resolve({});
  await pending;
  assert.equal(actionFeedbackByTab.get(activeTabId).get(item.key),replacement);
  assert.ok(feedbackSending.has(activeTabId));
 })()`);
});

test('quoted reference text cannot become shell input or a slash command',async()=>{
 await fixture()(`(async()=>{
  for(const prefix of ['!','!!','/']){
    const prompt=prefix+'command [assistant-quote-1]\\n\\n<assistant_citations>\\ntext';
    elements.promptInput.value=prompt;
    await sendPrompt();
    assert.equal(elements.promptInput.value,prompt);
    assert.match(transientMessages.at(-1).content,/Citations/);
    assert.equal(network.length,0);
  }
 })()`);
});

test('retired dialog completion cannot block or remove a replacement approval with the same ID', async()=>{
 await fixture()(`(async()=>{
  const old={tabId:activeTabId,id:'approval',method:'confirm'};
  extensionRequests.enqueue(old);extensionRequests.takeNext();
  const lifetime=sessionContext.captureLifetime(activeTabId);
  const pending=sendDialogResponse({tabId:activeTabId,id:old.id,confirmed:true},old,lifetime);
  invalidateActiveSession(activeTabContext());
  assert.equal(extensionRequests.active,null);
  assert.equal(elements.dialog.open,false);
  const next={tabId:activeTabId,id:'approval',method:'confirm'};
  extensionRequests.enqueue(next);extensionRequests.takeNext();elements.dialog.open=true;
  network[0].resolve({});await pending;
  assert.equal(extensionRequests.active,next);
  assert.equal(elements.dialog.open,true);
  await sendDialogResponse({tabId:activeTabId,id:old.id,confirmed:true},old,lifetime);
  assert.equal(network.length,1,'retired rendered responder cannot submit');
 })()`);
});

test('retiring a session removes its queued dialogs without sending cancellation into its replacement',()=>{
 fixture()(`
  const a={tabId:activeTabId,id:'a'},b={tabId:activeTabId,id:'b'},peer={tabId:'peer',id:'a'};
  for(const request of [a,b,peer])extensionRequests.enqueue(request);
  extensionRequests.takeNext();
  invalidateActiveSession(activeTabContext());
  assert.equal(network.length,0);
  assert.equal(extensionRequests.takeNext(),peer);
 `);
});

test('retired attachment preparation cannot dispatch into a replacement session',async()=>{
 await fixture()(`(async()=>{
  composerStore.setAttachments(activeTabId,[{id:'old',file:new Blob(['old']),previewUrl:'blob:old'}]);
  let finish;prepareGate=new Promise(resolve=>finish=resolve);
  const pending=sendPrompt();
  invalidateActiveSession(activeTabContext());
  finish({images:[],uploadedFiles:[],inlineImageIds:new Set()});
  await pending;
  assert.equal(network.length,0);
  assert.equal(composerStore.getAttachments(activeTabId).length,1);
  assert.equal(revoked.length,0);
 })()`);
});

for(const outcome of ['resolve','reject'])test(`retired prompt ${outcome} cannot change replacement composer state`,async()=>{
 await fixture()(`(async()=>{
  const original={id:'old',file:new Blob(['old']),previewUrl:'blob:old'};
  composerStore.setAttachments(activeTabId,[original]);
  const pending=sendPrompt();
  for(let i=0;i<5&&!network.length;i++)await Promise.resolve();
  assert.equal(network[0].path,'/api/prompt');
  invalidateActiveSession(activeTabContext());
  const fresh={id:'new',file:new Blob(['new']),previewUrl:'blob:new'};
  composerStore.ensureAttachments(activeTabId).push(fresh);
  composerStore.setDraft(activeTabId,'new session draft');elements.promptInput.value='new session draft';
  network[0].${outcome}(${outcome==='resolve' ? '{data:{}}' : "new Error('old send failed')"});
  await pending;
  assert.deepEqual(composerStore.getAttachments(activeTabId),[original,fresh]);
  assert.equal(elements.promptInput.value,'new session draft');
  assert.equal(composerStore.getDraft(activeTabId),'new session draft');
  assert.equal(revoked.length,0);
 })()`);
});

test('ordinary tab navigation permits the source send and removes only its submitted attachment',async()=>{
 await fixture()(`(async()=>{
  const original={id:'old',file:new Blob(['old']),previewUrl:'blob:old'};
  composerStore.setAttachments(activeTabId,[original]);
  let finish;prepareGate=new Promise(resolve=>finish=resolve);
  const pending=sendPrompt();
  const sourceTab=activeTabId;
  sessionContext.activate('peer');activeTabId='peer';activeTabGeneration=sessionContext.generation;
  const fresh={id:'new',file:new Blob(['new']),previewUrl:'blob:new'};
  composerStore.ensureAttachments(sourceTab).push(fresh);
  finish({images:[],uploadedFiles:[],inlineImageIds:new Set()});
  for(let i=0;i<5&&!network.length;i++)await Promise.resolve();
  assert.equal(network[0].options.tabId,sourceTab);
  network[0].resolve({data:{}});await pending;
  assert.deepEqual(composerStore.getAttachments(sourceTab),[fresh]);
  assert.deepEqual(revoked,['blob:old']);
 })()`);
});


test('a retired rendered responder cannot run its onAccept UI mutation',()=>{
 fixture()(`
  let sends=0,accepts=0;
  const request={tabId:activeTabId,id:'request'};
  extensionRequests.enqueue(request);extensionRequests.takeNext();
  const lifetime=sessionContext.captureLifetime(activeTabId);
  const respond=createDialogResponder(()=>sends++,()=>extensionRequests.active===request && sessionContext.isLifetimeCurrent(lifetime));
  invalidateActiveSession(activeTabContext());
  assert.equal(respond({confirmed:true},()=>accepts++),false);
  assert.equal(sends,0);assert.equal(accepts,0);
 `);
});

function createSharedSendPane({
  memMap,
  org,
  tabs: initialTabs,
  activeTabId: initialActiveTabId = 'tab-a',
  instanceId = 'pane-1',
  mobile = false,
  clockRef = { now: 10_000 },
  createTabImpl = null,
  realFollow = false,
  followError = null,
}) {
  const storage = {
    getItem(key) { return memMap.has(key) ? memMap.get(key) : null; },
    setItem(key, val) { memMap.set(key, String(val)); },
    removeItem(key) { memMap.delete(key); },
  };
  const nextNow = () => (clockRef.now += 10);
  const workspaceDraftStore = createWorkspaceDraftStore({ storage: () => storage, now: nextNow, instanceId });
  const draftConversations = createDraftConversations({ storage: () => storage, randomId: () => `${instanceId}-d1`, now: nextNow });
  const sharedFnNames = [
    'activeTabContext',
    'isCurrentTabContext',
    'workspaceContextOwnershipKey',
    'currentPromptInputOwner',
    'syncPromptInputOwner',
    'promptInputMatchesCurrentOwner',
    'flushScopedComposerDrafts',
    'bindDraftConversationsToWorkspaceStore',
    'markConversationComposerSent',
    'markClientDraftDisposed',
    'getLocalDraftTitle',
    'getLocalDraftPinOrder',
    'isLocalDraftPinned',
    'saveClientDraft',
    'restoreActiveDraft',
    'promoteDraftOrganization',
    'clearPromptInputForRouting',
    'restorePromptInputAfterRoutingError',
    'retryMobileFailedSend',
    'restoreUnstartedDraftPrompt',
    'sendEmptyStartPrompt',
    'sendPrompt',
    'persistDesktopDrafts',
    'persistMobileContinuityState',
    'clearAttachments',
    'attachmentsForTab',
    'removeAttachment',
  ];
  // Extract optional helper functions added for send ownership if present in app.js.
  for (const optionalName of [
    'captureConversationComposerSubmission',
    'doesConversationComposerOwnSubmission',
    'noteConversationComposerClearedForSend',
    'restoreConversationComposerAfterSendFailure',
    'syncSurvivingStandaloneDraftsAfterSend',
  ]) {
    if (source.search(new RegExp(`^(?:async )?function ${optionalName}\\(`, 'm')) >= 0) {
      sharedFnNames.push(optionalName);
    }
  }
  if (realFollow) sharedFnNames.push('followFreshConversationResponse');
  const extracted = extractFunctions(sharedFnNames);
  const sandbox = {
    assert,
    console,
    Blob,
    localStorage: storage,
    setTimeout,
    clearTimeout,
    createSessionContext,
    createSessionComposerStore,
    workspaceDraftStore,
    draftConversations,
    WORKSPACE_DRAFT_STORAGE_KEY,
    MOBILE_CONTINUITY_STORAGE_KEY: 'pi-webui-mobile-continuity-v1',
    MOBILE_CONTINUITY_PERSIST_DEBOUNCE_MS: 500,
    MOBILE_CONTINUITY_MAX_SESSIONS: 24,
    DESKTOP_DRAFT_STORAGE_KEY: 'pi-webui-composer-drafts-v1',
    DESKTOP_DRAFT_PERSIST_DEBOUNCE_MS: 500,
    DESKTOP_DRAFT_MAX_TABS: 24,
    ATTACHMENT_MAX_FILES: 10,
    NATIVE_SELECTOR_COMMANDS: new Set(),
    createTabImpl,
    initialTabs: structuredClone(initialTabs),
    initialActiveTabId,
    initialOrg: structuredClone(org),
    isMobile: mobile,
    followError,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(`
    const sessionContext = createSessionContext();
    const composerStore = createSessionComposerStore();
    let tabs = initialTabs;
    let activeTabId = initialActiveTabId;
    if (activeTabId) sessionContext.activate(activeTabId);
    let activeTabGeneration = sessionContext.generation;
    let workspaceOrganizationContext = initialOrg;
    let serverBootIdentity = initialOrg.boot;
    let historyBoot = initialOrg.boot;
    let draftNavigationRevision = 0;
    let mobileNavigationSerial = 0;
    let focusedShellState = { view: 'chat' };
    let promptInputOwner = null;
    let mobileFailedSend = null;
    let mobileShellState = { route: 'chat' };
    let desktopDraftPersistTimer = null;
    let mobileContinuityPersistTimer = null;
    let lastDesktopDrafts = new Map();
    let currentState = { isStreaming: false, isCompacting: false };
    let agentBackend = 'pi';
    let remoteTitleSupport = { rename: false };
    let onDraftPromotedToTabHook = null;
    const legacyHydratedComposerDrafts = new Map();
    const draftSubmissions = new Set();
    const draftSelectionsById = new Map();
    const tabStateCache = new Map();
    const promptRoutingTabs = new Set();
    const guidedGitLaunchPermits = { clearTab() {}, grant() { return true; } };
    const elements = { promptInput: { value: '' } };
    const network = [];
    const followedResponses = [];
    const appliedResponseTabs = [];
    const foregroundReconciles = [];
    const focusCalls = [];
    const navigatedCalls = [];
    const events = [];
    const noop = () => {};
    const isWorkspaceOrganizationSupported = () => Boolean(workspaceOrganizationContext);
    const isSidebarOrganizationShared = () => false;
    const isMobileShellV2Active = () => Boolean(isMobile);
    const currentExcludedSettledTabIds = () => new Set();
    const currentPinnedTabIds = () => new Set();
    const captureBrowserContextRequestToken = () => ({ boot: serverBootIdentity, historyBoot, scopeKey: workspaceContextOwnershipKey() });
    const reportDraftStorageError = noop;
    const readMobileContinuityState = () => {
      try { return JSON.parse(localStorage.getItem(MOBILE_CONTINUITY_STORAGE_KEY) || 'null'); } catch { return null; }
    };
    const mobileAttachmentMetadata = (a) => a;
    const renderMobileFailedSendRecovery = noop;
    const recordMobileDiagnostic = noop;
    const scheduleForegroundReconcile = (...args) => foregroundReconciles.push(args);
    const sidebarItem = () => null;
    const sessionOrganization = { entry: () => null, transfer: () => ({ ok: true }) };
    const reportSessionShelfResult = noop;
    const sessionRefForTab = (tab) => ({ tabId: tab.id });
    const applyTabMetadata = noop;
    const noteTitleRouteRefusal = noop;
    const addEvent = (...args) => events.push(args);
    const addTransientMessage = noop;
    const resetPromptHistoryNavigation = noop;
    const resizePromptInput = noop;
    const renderCommandSuggestions = noop;
    const renderAttachmentTray = noop;
    const renderTabs = noop;
    const hideCommandSuggestions = noop;
    const resumeChatAutoFollow = noop;
    const updateJumpToLatestButton = noop;
    const setComposerActionsOpen = noop;
    const markTabWorkingLocally = noop;
    const markTabIdleLocally = noop;
    const appendOptimisticUserPrompt = () => 'opt-1';
    const discardOptimisticUserPrompt = noop;
    const setRunIndicatorActivity = noop;
    const clearRunIndicatorActivity = noop;
    const voiceConversationActiveFor = () => false;
    const handleNativeSlashSelectorCommand = async () => false;
    const parseUserBashInput = () => null;
    const commandCatalogForTab = () => null;
    const guidedGitWorkflowCommandForTabCatalog = () => false;
    const normalizeBusyPromptBehavior = () => 'follow-up';
    const busyPromptBehavior = 'follow-up';
    const createBrowserPromptRequestId = () => 'req-1';
    const createBrowserGuidedGitLaunchId = () => 'git-1';
    const prepareAttachmentsForPrompt = async () => ({ images: [], uploadedFiles: [], inlineImageIds: new Set() });
    const composeMessageWithAttachments = (m) => m;
    const resolveRpcSlashCommandMessage = (m) => m;
    const rememberPromptHistory = noop;
    const rememberLastUserPrompt = noop;
    const forgetLastUserPrompt = noop;
    const applyResponseTab = (res) => { appliedResponseTabs.push(res); return true; };
    const applyNativeSlashCommandEffects = noop;
    const scheduleRefreshState = noop;
    const scheduleRefreshTabs = noop;
    const slashCommandName = (m) => m.trim().startsWith('/') ? m.trim().slice(1).split(/\\s+/, 1)[0] : '';
    const threadDisplayTitle = (t) => t || '';
    const syncResponseTabs = (res) => {
      if (Array.isArray(res?.data?.tabs)) tabs = res.data.tabs;
      return res?.data?.tab || res?.tab || null;
    };
    const refreshTabs = async () => tabs;
    const navigateFocusedShell = (...args) => navigatedCalls.push(args);
    const focusPromptInput = (...args) => focusCalls.push(args);
    const isBrowserBootRetired = () => false;
    const evaluateIncomingBrowserOrganizationContext = () => ({ accept: true, drift: false, reason: 'ok' });
    ${realFollow ? '' : `const followFreshConversationResponse = async (res, ctxArg, opts) => {
      followedResponses.push({ res, ctxArg, opts });
      if (followError) throw followError;
      return true;
    };`}
    const switchTab = async (tabId) => {
      if (activeTabId) composerStore.setDraft(activeTabId, elements.promptInput.value || '');
      draftNavigationRevision += 1;
      activeTabId = tabId;
      sessionContext.activate(tabId);
      activeTabGeneration = sessionContext.generation;
      draftConversations.select(null);
      restoreActiveDraft();
    };
    const createTerminalTab = async (...args) => createTabImpl(...args);
    const api = (path, options) => new Promise((resolve, reject) => network.push({ path, options, resolve, reject }));
    ${extracted}
    const adopted = workspaceDraftStore.adoptContext(workspaceOrganizationContext, { tabs });
    bindDraftConversationsToWorkspaceStore(adopted.restoredDrafts, { preserveBlankSelection: false });
    for (const [tabId, text] of adopted.composerByTabId) {
      composerStore.setDraft(tabId, text);
    }
    restoreActiveDraft();
  `, ctx);
  return {
    ctx,
    run: (code) => vm.runInContext(code, ctx),
    store: workspaceDraftStore,
    drafts: draftConversations,
  };
}

function assertNoLocalRefsInPayload(body, label) {
  const raw = JSON.stringify(body || {});
  for (const forbidden of ['lineageId', 'draftId', 'submission', 'contentHash', 'maxVersion', 'draft:']) {
    assert.equal(raw.includes(forbidden), false, `${label} must not transmit local ref "${forbidden}": ${raw}`);
  }
}

test('shared sendPrompt (normal and /new): peer edit during held response survives ack, original retires when unedited, and no local refs hit wire', async () => {
  for (const promptText of ['synthetic original to submit', '/new']) {
    const memMap = new Map();
    const clockRef = { now: 50_000 };
    const org = {
      boot: 'boot-1',
      catalogId: 'cat-1',
      workspaceId: 'ws-a',
      initialWorkspaceId: 'ws-a',
      activationGeneration: 1,
      revision: 1,
      status: 'ready',
      readOnly: false,
      errorCode: null,
      sourceNamedWorkspaceId: null,
      sourceNamedRevisionId: null,
      loadedRevisionId: null,
      loadedOriginActivationGeneration: null,
    };
    const liveTab = {
      id: 'tab-a',
      organizationTarget: { kind: 'saved', path: '/proj/session-a.jsonl', sessionId: 'sess-a' },
    };

    const sender = createSharedSendPane({ memMap, org, tabs: [liveTab], activeTabId: 'tab-a', instanceId: 'sender', clockRef });
    sender.run(`
      elements.promptInput.value = ${JSON.stringify(promptText)};
      composerStore.setDraft('tab-a', ${JSON.stringify(promptText)});
      persistDesktopDrafts();
    `);

    const peer = createSharedSendPane({ memMap, org, tabs: [liveTab], activeTabId: 'tab-a', instanceId: 'peer', clockRef });
    assert.equal(peer.run(`elements.promptInput.value`), promptText);

    const pending = sender.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && sender.run(`network.length`) === 0; i++) await Promise.resolve();
    assert.equal(sender.run(`network.length`), 1);
    assertNoLocalRefsInPayload(sender.run(`network[0].options.body`), promptText);

    // Peer edits while /api/prompt is held, and sender observes storage merge.
    peer.run(`
      elements.promptInput.value = 'synthetic second pane edit';
      composerStore.setDraft('tab-a', 'synthetic second pane edit');
      persistDesktopDrafts();
    `);
    sender.store.mergeExternalStorageChange();

    // Release 200 response (normal or /new nextTabId).
    sender.run(promptText === '/new'
      ? `network[0].resolve({ data: { nextTabId: 'tab-new', tab: { id: 'tab-new' }, tabs: [tabs[0], { id: 'tab-new' }], sourceTab: tabs[0] } })`
      : `network[0].resolve({ data: {} })`);
    await pending;

    assert.equal(sender.run(`network.length`), 1, 'must send exactly once');
    // Fresh reload MUST restore peer's newer text!
    const fresh = createSharedSendPane({ memMap, org, tabs: [liveTab], activeTabId: 'tab-a', instanceId: 'fresh', clockRef });
    assert.equal(fresh.run(`elements.promptInput.value`), 'synthetic second pane edit', `peer edit must survive late ack for ${promptText}`);
  }

  // Control: normal send WITHOUT peer edit retires original cleanly on fresh reload.
  const memCtrl = new Map();
  const clockCtrl = { now: 60_000 };
  const orgCtrl = {
    boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a',
    activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
    sourceNamedWorkspaceId: null, sourceNamedRevisionId: null, loadedRevisionId: null, loadedOriginActivationGeneration: null,
  };
  const tabCtrl = { id: 'tab-a', organizationTarget: { kind: 'saved', path: '/proj/session-a.jsonl', sessionId: 'sess-a' } };
  const ctrl = createSharedSendPane({ memMap: memCtrl, org: orgCtrl, tabs: [tabCtrl], activeTabId: 'tab-a', instanceId: 'ctrl', clockRef: clockCtrl });
  ctrl.run(`
    elements.promptInput.value = 'retire me';
    composerStore.setDraft('tab-a', 'retire me');
    persistDesktopDrafts();
  `);
  const ctrlPending = ctrl.run(`sendPrompt('prompt')`);
  for (let i = 0; i < 6 && ctrl.run(`network.length`) === 0; i++) await Promise.resolve();
  ctrl.run(`network[0].resolve({ data: {} })`);
  await ctrlPending;
  const freshCtrl = createSharedSendPane({ memMap: memCtrl, org: orgCtrl, tabs: [tabCtrl], activeTabId: 'tab-a', instanceId: 'fresh-ctrl', clockRef: clockCtrl });
  assert.equal(freshCtrl.run(`elements.promptInput.value`), '', 'original submitted prompt must retire when unedited');
});

test('shared sendEmptyStartPrompt: peer edit during held POST /api/tabs survives launch and fresh reload while control retires original', async () => {
  const memMap = new Map();
  const clockRef = { now: 70_000 };
  const org = {
    boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a',
    activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
    sourceNamedWorkspaceId: null, sourceNamedRevisionId: null, loadedRevisionId: null, loadedOriginActivationGeneration: null,
  };
  let releaseCreate;
  let createCalls = 0;
  const createdTab = {
    id: 'tab-created',
    organizationTarget: { kind: 'transient', token: 'tok-created' },
  };
  const sender = createSharedSendPane({
    memMap,
    org,
    tabs: [],
    activeTabId: null,
    instanceId: 'st-sender',
    clockRef,
    createTabImpl: async () => {
      createCalls += 1;
      await new Promise((r) => { releaseCreate = r; });
      sender.run(`tabs.push(${JSON.stringify(createdTab)})`);
      return createdTab;
    },
  });
  const draftId = sender.run(`
    const id = draftConversations.create();
    draftConversations.edit(id, 'synthetic original to submit');
    draftConversations.save(id);
    draftConversations.select(id);
    restoreActiveDraft();
    id;
  `);

  const peer = createSharedSendPane({ memMap, org, tabs: [], activeTabId: null, instanceId: 'st-peer', clockRef });
  peer.run(`draftConversations.select(${JSON.stringify(draftId)}); restoreActiveDraft();`);
  assert.equal(peer.run(`elements.promptInput.value`), 'synthetic original to submit');

  const pending = sender.run(`sendPrompt('prompt')`);
  for (let i = 0; i < 6 && !releaseCreate; i++) await Promise.resolve();
  assert.equal(createCalls, 1);

  // Peer revises draft while POST /api/tabs is held, and sender observes storage merge.
  peer.run(`
    elements.promptInput.value = 'synthetic second pane edit';
    draftConversations.edit(${JSON.stringify(draftId)}, 'synthetic second pane edit');
  `);
  sender.store.mergeExternalStorageChange();

  // Release POST /api/tabs and then resolve the single POST /api/prompt on the new tab.
  releaseCreate();
  for (let i = 0; i < 12 && sender.run(`network.length`) === 0; i++) await Promise.resolve();
  assert.equal(sender.run(`network.length`), 1);
  assertNoLocalRefsInPayload(sender.run(`network[0].options.body`), 'standalone first prompt');
  sender.run(`network[0].resolve({ data: {} })`);
  await pending;

  assert.equal(createCalls, 1);
  assert.equal(sender.run(`network.length`), 1);
  const fresh = createSharedSendPane({ memMap, org, tabs: [createdTab], activeTabId: null, instanceId: 'st-fresh', clockRef });
  assert.equal(fresh.drafts.get(draftId)?.text, 'synthetic second pane edit', 'peer standalone edit must survive launch and reload');

  // Control: without peer edit, original standalone draft retires cleanly on fresh reload.
  const memCtrl = new Map();
  const clockCtrl = { now: 80_000 };
  let ctrlCreates = 0;
  const ctrlSender = createSharedSendPane({
    memMap: memCtrl,
    org,
    tabs: [],
    activeTabId: null,
    instanceId: 'stc-sender',
    clockRef: clockCtrl,
    createTabImpl: async () => {
      ctrlCreates += 1;
      ctrlSender.run(`tabs.push(${JSON.stringify(createdTab)})`);
      return createdTab;
    },
  });
  const ctrlDraftId = ctrlSender.run(`
    const id = draftConversations.create();
    draftConversations.edit(id, 'retire standalone');
    draftConversations.save(id);
    draftConversations.select(id);
    restoreActiveDraft();
    id;
  `);
  const ctrlPending = ctrlSender.run(`sendPrompt('prompt')`);
  for (let i = 0; i < 12 && ctrlSender.run(`network.length`) === 0; i++) await Promise.resolve();
  ctrlSender.run(`network[0].resolve({ data: {} })`);
  await ctrlPending;
  assert.equal(ctrlCreates, 1);
  const freshCtrl = createSharedSendPane({ memMap: memCtrl, org, tabs: [createdTab], activeTabId: null, instanceId: 'stc-fresh', clockRef: clockCtrl });
  assert.equal(freshCtrl.drafts.get(ctrlDraftId), null, 'original standalone draft must retire when unedited');
});

test('shared failed send and explicit mobile retry preserve newer peer edit and never leak local refs on wire', async () => {
  const memMap = new Map();
  const clockRef = { now: 90_000 };
  const org = {
    boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a',
    activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
    sourceNamedWorkspaceId: null, sourceNamedRevisionId: null, loadedRevisionId: null, loadedOriginActivationGeneration: null,
  };
  const liveTab = {
    id: 'tab-a',
    organizationTarget: { kind: 'saved', path: '/proj/session-a.jsonl', sessionId: 'sess-a' },
  };
  const mobile = createSharedSendPane({ memMap, org, tabs: [liveTab], activeTabId: 'tab-a', instanceId: 'mob-1', mobile: true, clockRef });
  mobile.run(`
    elements.promptInput.value = 'mobile original';
    composerStore.setDraft('tab-a', 'mobile original');
    persistMobileContinuityState();
  `);
  const peer = createSharedSendPane({ memMap, org, tabs: [liveTab], activeTabId: 'tab-a', instanceId: 'mob-peer', clockRef });

  const firstAttempt = mobile.run(`sendPrompt('prompt')`);
  for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
  mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
  await firstAttempt;
  assert.equal(mobile.run(`elements.promptInput.value`), 'mobile original');
  assert.ok(mobile.run(`mobileFailedSend`));

  // Peer edits while mobile awaits manual retry, and mobile observes storage event.
  peer.run(`
    elements.promptInput.value = 'peer newer before mobile retry';
    composerStore.setDraft('tab-a', 'peer newer before mobile retry');
    persistDesktopDrafts();
  `);
  mobile.store.mergeExternalStorageChange();

  const retryPending = mobile.run(`retryMobileFailedSend()`);
  for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
  assertNoLocalRefsInPayload(mobile.run(`network[1].options.body`), 'mobile retry payload');
  mobile.run(`network[1].resolve({ data: {} })`);
  await retryPending;

  const fresh = createSharedSendPane({ memMap, org, tabs: [liveTab], activeTabId: 'tab-a', instanceId: 'mob-fresh', clockRef });
  assert.equal(fresh.run(`elements.promptInput.value`), 'peer newer before mobile retry', 'explicit mobile retry must not erase newer peer edit');
});

test('mobile /new retry routes through followFreshConversationResponse, preserves source, retires original, and guards intervening navigation/scope/lifetime', async () => {
  const baseOrg = {
    boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a',
    activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
    sourceNamedWorkspaceId: null, sourceNamedRevisionId: null, loadedRevisionId: null, loadedOriginActivationGeneration: null,
  };
  const tabA = { id: 'tab-a', organizationTarget: { kind: 'saved', path: '/proj/session-a.jsonl', sessionId: 'sess-a' } };
  const tabB = { id: 'tab-b', organizationTarget: { kind: 'saved', path: '/proj/session-b.jsonl', sessionId: 'sess-b' } };
  const tabNew = { id: 'tab-new', organizationTarget: { kind: 'transient', token: 'tok-new' } };

  // 1. Happy path: /new retry selects nextTabId, keeps source tab open, clears recovery, and retires /new.
  {
    const memMap = new Map();
    const clockRef = { now: 100_000 };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-happy', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    const reqId = mobile.run(`network[0].options.body.requestId`);
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;
    assert.ok(mobile.run(`mobileFailedSend`));

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    assert.equal(mobile.run(`network[1].options.body.requestId`), reqId, 'retry must preserve original requestId');
    assertNoLocalRefsInPayload(mobile.run(`network[1].options.body`), 'mobile /new retry');
    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), 'tab-new', 'retry of /new must switch to nextTabId when still on source');
    assert.deepEqual(Array.from(mobile.run(`tabs.map(t => t.id)`)), ['tab-a', 'tab-new']);
    assert.equal(mobile.run(`mobileFailedSend`), null);
    assert.equal(mobile.run(`elements.promptInput.value`), '');
    assert.equal(mobile.run(`appliedResponseTabs.length`), 0, 'nextTabId response should route through followFreshConversationResponse');
    const fresh = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA, tabNew], activeTabId: 'tab-a', instanceId: 'm-happy-fresh', clockRef });
    assert.equal(fresh.run(`elements.promptInput.value`), '', 'original /new draft must retire');
  }

  // 2. Intervening tab switch during held retry: syncs tabs without stealing focus or clearing target tab draft.
  {
    const memMap = new Map();
    const clockRef = { now: 110_000 };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA, tabB], activeTabId: 'tab-a', instanceId: 'm-tabswitch', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      composerStore.setDraft('tab-b', 'keep tab b edit');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    await mobile.run(`switchTab('tab-b')`);
    assert.equal(mobile.run(`activeTabId`), 'tab-b');
    assert.equal(mobile.run(`elements.promptInput.value`), 'keep tab b edit');

    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabB)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), 'tab-b', 'intervening tab switch must prevent focus theft');
    assert.equal(mobile.run(`elements.promptInput.value`), 'keep tab b edit', 'must not clear active tab draft');
    assert.deepEqual(Array.from(mobile.run(`tabs.map(t => t.id)`)), ['tab-a', 'tab-b', 'tab-new']);
    assert.equal(mobile.run(`composerStore.getDraft('tab-a')`), '', 'retired /new draft on source tab should clear');
    assert.equal(mobile.run(`mobileFailedSend`), null);
  }

  // 3. Intervening mobile route change (Chat -> Sessions) without tab switch: syncs tabs without stealing focus.
  {
    const memMap = new Map();
    const clockRef = { now: 120_000 };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-route', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    mobile.run(`mobileShellState.route = 'sessions'; mobileNavigationSerial += 1;`);

    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), 'tab-a', 'intervening mobile navigation must prevent switching tabs');
    assert.deepEqual(Array.from(mobile.run(`tabs.map(t => t.id)`)), ['tab-a', 'tab-new']);
    assert.equal(mobile.run(`focusCalls.length`), 0);
  }

  // 4. Intervening workspace/boot change or tab lifetime invalidation: retires original submission and clears recovery without touching newer state.
  {
    const memMap = new Map();
    const clockRef = { now: 130_000 };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-life', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    // Simulate session replacement + newer failedSend + newer edit on tab-a.
    mobile.run(`
      sessionContext.invalidate('tab-a');
      elements.promptInput.value = 'replacement draft';
      composerStore.setDraft('tab-a', 'replacement draft');
      mobileFailedSend = { kind: 'prompt', tabId: 'tab-b', inputMessage: 'newer failed', body: { message: 'newer failed', requestId: 'req-newer' }, retrying: false };
    `);

    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), 'tab-a', 'invalidated lifetime must not switch to nextTabId');
    assert.equal(mobile.run(`elements.promptInput.value`), 'replacement draft', 'must not clear replacement draft');
    assert.equal(mobile.run(`mobileFailedSend?.body?.requestId`), 'req-newer', 'must not clear newer failed-send recovery');
    assert.deepEqual(Array.from(mobile.run(`tabs.map(t => t.id)`)), ['tab-a'], 'invalidated lifetime must not apply late tabs');
  }

  // 5. Navigation failure AFTER successful /api/prompt: request must NOT remain retryable.
  {
    const memMap = new Map();
    const clockRef = { now: 140_000 };
    const mobile = createSharedSendPane({
      memMap,
      org: baseOrg,
      tabs: [tabA],
      activeTabId: 'tab-a',
      instanceId: 'm-navfail',
      mobile: true,
      clockRef,
      followError: new Error('navigation refresh failed'),
    });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;
    assert.ok(mobile.run(`mobileFailedSend`));

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}] } })`);
    await retry;

    assert.equal(mobile.run(`followedResponses.length`), 1, 'must invoke followFreshConversationResponse');
    assert.equal(mobile.run(`mobileFailedSend`), null, 'succeeded request must not remain retryable when follow fails');
    const persisted = mobile.run(`readMobileContinuityState()`);
    assert.equal(persisted?.failedSend ?? null, null, 'persisted failedSend must be cleared after server success');
    assert.equal(mobile.run(`elements.promptInput.value`), '', 'original /new input must stay cleared');
    assert.ok(mobile.run(`foregroundReconciles.length`) >= 1, 'must schedule foreground reconcile after navigation error');
    const fresh = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-navfail-fresh', clockRef });
    assert.equal(fresh.run(`elements.promptInput.value`), '', 'original submitted version must stay retired after server success');
  }

  // 6. Intervening draft navigation during held retry: keeps draft selected and its text intact while retiring /new on source tab.
  {
    const memMap = new Map();
    const clockRef = { now: 150_000 };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-draft', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    mobile.run(`
      const draftId = draftConversations.create();
      draftConversations.edit(draftId, 'standalone draft text');
      draftConversations.select(draftId);
      draftNavigationRevision += 1;
      activeTabId = null;
      sessionContext.activate(null);
      activeTabGeneration = sessionContext.generation;
      restoreActiveDraft();
    `);
    assert.equal(mobile.run(`elements.promptInput.value`), 'standalone draft text');

    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), null, 'intervening draft navigation must prevent switching to nextTabId');
    assert.equal(mobile.run(`elements.promptInput.value`), 'standalone draft text', 'standalone draft text must stay intact');
    assert.deepEqual(Array.from(mobile.run(`tabs.map(t => t.id)`)), ['tab-a', 'tab-new']);
    assert.equal(mobile.run(`composerStore.getDraft('tab-a')`), '', 'retired /new on source tab should clear');
  }

  // 7. Intervening workspace switch during held retry: ignores stale tabs, preserves new workspace input, and clears recovery.
  {
    const memMap = new Map();
    const clockRef = { now: 160_000 };
    const orgWsB = { ...baseOrg, workspaceId: 'ws-b', activationGeneration: 2, revision: 2 };
    const tabWsB = { id: 'tab-ws-b', organizationTarget: { kind: 'saved', path: '/proj/session-wsb.jsonl', sessionId: 'sess-wsb' } };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-ws', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();
    mobile.run(`
      workspaceOrganizationContext = ${JSON.stringify(orgWsB)};
      tabs = [${JSON.stringify(tabWsB)}];
      activeTabId = 'tab-ws-b';
      sessionContext.activate('tab-ws-b');
      activeTabGeneration = sessionContext.generation;
      elements.promptInput.value = 'workspace b draft';
      composerStore.setDraft('tab-ws-b', 'workspace b draft');
      syncPromptInputOwner();
    `);

    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), 'tab-ws-b', 'workspace switch must prevent stale nextTabId selection');
    assert.equal(mobile.run(`elements.promptInput.value`), 'workspace b draft', 'must not clear new workspace input');
    assert.deepEqual(Array.from(mobile.run(`tabs.map(t => t.id)`)), ['tab-ws-b'], 'must not overwrite new workspace tabs with stale payload');
    assert.equal(mobile.run(`mobileFailedSend`), null, 'succeeded request must still clear recovery');
  }
});

test('mobile /new retry requires submitted version ownership before clearing active or background drafts while preserving controls', async () => {
  const baseOrg = {
    boot: 'boot-1', catalogId: 'cat-1', workspaceId: 'ws-a', initialWorkspaceId: 'ws-a',
    activationGeneration: 1, revision: 1, status: 'ready', readOnly: false, errorCode: null,
    sourceNamedWorkspaceId: null, sourceNamedRevisionId: null, loadedRevisionId: null, loadedOriginActivationGeneration: null,
  };
  const tabA = { id: 'tab-a', organizationTarget: { kind: 'saved', path: '/proj/session-a.jsonl', sessionId: 'sess-a' } };
  const tabB = { id: 'tab-b', organizationTarget: { kind: 'saved', path: '/proj/session-b.jsonl', sessionId: 'sess-b' } };
  const tabNew = { id: 'tab-new', organizationTarget: { kind: 'transient', token: 'tok-new' } };

  // 1. Background retype of /new as newer version during held retry must survive when returning to source tab and on reload.
  {
    const memMap = new Map();
    const clockRef = { now: 200_000 };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA, tabB], activeTabId: 'tab-a', instanceId: 'm-bg-retype', mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;
    assert.equal(mobile.run(`mobileFailedSend?.submission?.version`), 1);

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();

    // Edit to different text and persist (v2), then retype /new and persist (v3), then switch to tab-b.
    mobile.run(`
      elements.promptInput.value = 'different intermediate draft';
      composerStore.setDraft('tab-a', 'different intermediate draft');
      persistMobileContinuityState();
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    await mobile.run(`switchTab('tab-b')`);
    assert.equal(mobile.run(`activeTabId`), 'tab-b');

    mobile.run(`network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabB)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(mobile.run(`activeTabId`), 'tab-b', 'background retry must not steal tab selection');
    assert.equal(mobile.run(`composerStore.getDraft('tab-a')`), '/new', 'newer retyped /new version must not be cleared in background');
    await mobile.run(`switchTab('tab-a')`);
    assert.equal(mobile.run(`elements.promptInput.value`), '/new', 'returning to source tab must still show newer /new draft');
    const fresh = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA, tabB, tabNew], activeTabId: 'tab-a', instanceId: 'm-bg-retype-fresh', clockRef });
    assert.equal(fresh.run(`elements.promptInput.value`), '/new', 'newer /new version must survive reload');
  }

  // 2. Active retype of same text as newer version during held retry (both normal prompt and /new) must stay intact.
  for (const kind of ['normal', 'new']) {
    const memMap = new Map();
    const clockRef = { now: 210_000 };
    const text = kind === 'new' ? '/new' : 'repeat active prompt';
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: `m-act-${kind}`, mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = ${JSON.stringify(text)};
      composerStore.setDraft('tab-a', ${JSON.stringify(text)});
      persistMobileContinuityState();
    `);
    const first = mobile.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    mobile.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;

    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) < 2; i++) await Promise.resolve();

    mobile.run(`
      elements.promptInput.value = 'intermediate active edit';
      composerStore.setDraft('tab-a', 'intermediate active edit');
      persistMobileContinuityState();
      elements.promptInput.value = ${JSON.stringify(text)};
      composerStore.setDraft('tab-a', ${JSON.stringify(text)});
      persistMobileContinuityState();
    `);
    mobile.run(kind === 'new'
      ? `network[1].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`
      : `network[1].resolve({ data: {} })`);
    await retry;

    if (kind === 'new') {
      assert.equal(mobile.run(`activeTabId`), 'tab-new');
      assert.equal(mobile.run(`composerStore.getDraft('tab-a')`), '/new', 'active /new retype must stay saved on source tab');
      await mobile.run(`switchTab('tab-a')`);
      assert.equal(mobile.run(`elements.promptInput.value`), '/new');
    } else {
      assert.equal(mobile.run(`elements.promptInput.value`), text, 'active retyped prompt must not be cleared');
      assert.equal(mobile.run(`composerStore.getDraft('tab-a')`), text);
    }
    const fresh = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA, tabNew], activeTabId: 'tab-a', instanceId: `m-act-fresh-${kind}`, clockRef });
    assert.equal(fresh.run(`elements.promptInput.value`), text, `newer active ${kind} version must survive reload`);
  }

  // 3. Reloaded pane displaying peer's newer same-text version must not clear it when retrying older submission.
  {
    const memMap = new Map();
    const clockRef = { now: 220_000 };
    const sender = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-peer-1', mobile: true, clockRef, realFollow: true });
    sender.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistMobileContinuityState();
    `);
    const first = sender.run(`sendPrompt('prompt')`);
    for (let i = 0; i < 6 && sender.run(`network.length`) === 0; i++) await Promise.resolve();
    sender.run(`network[0].reject(Object.assign(new Error('offline'), { backendOffline: true }))`);
    await first;
    const savedFailed = sender.run(`readMobileContinuityState().failedSend`);
    assert.equal(savedFailed?.submission?.version, 1);

    const peer = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-peer-2', clockRef });
    peer.run(`
      elements.promptInput.value = 'peer intermediate';
      composerStore.setDraft('tab-a', 'peer intermediate');
      persistDesktopDrafts();
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-a', '/new');
      persistDesktopDrafts();
    `);

    const reloaded = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA], activeTabId: 'tab-a', instanceId: 'm-peer-reload', mobile: true, clockRef, realFollow: true });
    assert.equal(reloaded.run(`elements.promptInput.value`), '/new');
    reloaded.run(`mobileFailedSend = { ...${JSON.stringify(savedFailed)}, retrying: false };`);
    const retry = reloaded.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && reloaded.run(`network.length`) === 0; i++) await Promise.resolve();
    reloaded.run(`network[0].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabA)}, tabs: [${JSON.stringify(tabA)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;

    assert.equal(reloaded.run(`composerStore.getDraft('tab-a')`), '/new', 'peer newer /new version must not be cleared');
    const fresh = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabA, tabNew], activeTabId: 'tab-a', instanceId: 'm-peer-fresh', clockRef });
    assert.equal(fresh.run(`elements.promptInput.value`), '/new');
  }

  // 4. Positive control: no-lineage fallback still clears unchanged source draft (active and background) when no tracked version exists.
  for (const mode of ['active', 'background']) {
    const memMap = new Map();
    const clockRef = { now: 230_000 };
    const tabUnresolved = { id: 'tab-u' };
    const mobile = createSharedSendPane({ memMap, org: baseOrg, tabs: [tabUnresolved, tabB], activeTabId: 'tab-u', instanceId: `m-nolin-${mode}`, mobile: true, clockRef, realFollow: true });
    mobile.run(`
      elements.promptInput.value = '/new';
      composerStore.setDraft('tab-u', '/new');
      mobileFailedSend = { kind: 'prompt', tabId: 'tab-u', inputMessage: '/new', body: { message: '/new', requestId: 'req-nolin' }, retrying: false };
    `);
    const retry = mobile.run(`retryMobileFailedSend()`);
    for (let i = 0; i < 6 && mobile.run(`network.length`) === 0; i++) await Promise.resolve();
    if (mode === 'background') {
      await mobile.run(`switchTab('tab-b')`);
    }
    mobile.run(`network[0].resolve({ data: { nextTabId: 'tab-new', tab: ${JSON.stringify(tabNew)}, sourceTab: ${JSON.stringify(tabUnresolved)}, tabs: [${JSON.stringify(tabUnresolved)}, ${JSON.stringify(tabB)}, ${JSON.stringify(tabNew)}], historyBoot: 'boot-1', organization: ${JSON.stringify(baseOrg)} } })`);
    await retry;
    assert.equal(mobile.run(`composerStore.getDraft('tab-u')`), '', `no-lineage unchanged ${mode} source must still clear`);
  }
});
