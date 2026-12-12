import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { overviewProviderLimits } from '../public/activity-usage-controller.mjs';
import { checkActionTarget } from '../public/shell-actions.mjs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const functions = ['threadDisplayTitle', 'isOverviewRequested', 'gitWorkflowPrBranchAfterPush', 'overviewWorkspaceItems', 'focusedOverviewSnapshot', 'invokeOverviewAction'].map(name => {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0);
  return source.slice(start, source.indexOf('\n}', start) + 2);
}).join('\n');

function fixture() {
  const context = vm.createContext({ checkActionTarget, overviewProviderLimits });
  vm.runInContext(`
const compactSplit = false;
let shellPreferenceState = {value:{overviewOpen:true}};
let enabled = true, dataReads = 0, focusedShellState = {destination:'conversation'};
let tab = {id:'tab-a',title:'A',cwd:'/a',gitWorkspace:{branch:'feature'}};
let target = {tabId:'tab-a',generation:1,sessionIdentity:'session-a',cwd:'/a'};
let overviewGit;
const overviewGitPanel = () => null;
const activityUsage = {getSnapshot:() => ({})};
const footerAutoCompactionEnabled = () => true;
const footerThinkingDisplay = () => 'High';
let payload = null, currentState = {pendingMessageCount:2,model:{provider:'anthropic'}}, runner = null;
let agentState = {data:null}, usageContext = null, events = [], invoked = [];
const activeTab = () => tab;
const shellActionTarget = () => ({...target});
const isFocusedShellRequested = () => enabled;
const parseGitFooterWebuiPayload = () => {dataReads++; return payload;};
const normalizeGitWorkspaceInfo = value => value;
const tabAppRunnerRun = () => runner;
const activityAgents = {getSnapshot:() => agentState};
const subagentOverviewGroups = data => data.groups;
const contextUsageSnapshot = () => usageContext;
const contextUsageDisplay = value => value ? '25% of 200k' : 'Context unknown';
const contextUsageDetail = () => 'Current session context';
const cleanStatusText = value => String(value || '');
const tabIndicator = () => ({label:'Working'});
const focusedToolsActions = () => ['files','git','runners','subagents','queue','session','codex-usage','claude-usage'].map(id => ({id:'view:'+id,scope:'browser',available:true}));
const addEvent = (message,level) => events.push({message,level});
const invokeFocusedTool = action => invoked.push(action);
${functions}
`, context);
  return code => vm.runInContext(code, context);
}

test('closed and noncompact overview read no feature data', () => {
  const run = fixture();
  run('shellPreferenceState.value.overviewOpen=false');
  assert.equal(run('focusedOverviewSnapshot().open'), false);
  run('shellPreferenceState.value.overviewOpen=true; enabled=false');
  assert.equal(run('focusedOverviewSnapshot().open'), false);
  assert.equal(run('dataReads'), 0);
});

test('overview distinguishes unknown data and scopes agent counts to the selected session', () => {
  const run = fixture();
  assert.equal(run("focusedOverviewSnapshot().sections.find(s=>s.id==='work').items.find(row=>row.id==='agents').value"), 'Not loaded');
  assert.equal(run("focusedOverviewSnapshot().sections.find(s=>s.id==='limits').items.find(row=>row.id==='usage-unknown').value"), 'No limits reported');
  run("agentState.data={groups:[{groupKind:'tab',tabId:'tab-a',runningAgents:1,agentCount:3},{groupKind:'tab',tabId:'tab-b',runningAgents:9,agentCount:20}]}");
  assert.equal(run("focusedOverviewSnapshot().sections.find(s=>s.id==='work').items.find(row=>row.id==='agents').value"), '1 running · 3 total');
  run("payload={meta:[{key:'git',value:'main'},{key:'changes',value:'+3 -1'}],providerUsage:{provider:'anthropic',capturedAt:1700000000000,secondary:{label:'Weekly',usedPercent:42}}}; usageContext={percent:25}");
  assert.equal(run("focusedOverviewSnapshot().sections[0].items.find(row=>row.id==='branch').value"), 'main');
  assert.equal(run("focusedOverviewSnapshot().sections.find(s=>s.id==='limits').items.find(row=>row.id==='usage-secondary').progress"), 42);
  run("currentState.model.provider='openai-codex'");
  assert.equal(run("focusedOverviewSnapshot().sections.find(s=>s.id==='limits').items.some(row=>row.progress===42)"), false);
});

for (const mutation of ["target.tabId='tab-b'", "target.generation=2", "target.sessionIdentity='replacement'", "target.cwd='/b'"]) {
  test(`overview rejects a stale action after ${mutation}`, () => {
    const run = fixture();
    run('const captured=focusedOverviewSnapshot().target');
    run(mutation);
    run("invokeOverviewAction('view:git',captured)");
    assert.equal(run('invoked.length'), 0);
    assert.equal(run('events.length'), 1);
  });
}

test('drafts keep workspace controls and omit actions that require a session', () => {
  const run = fixture();
  run("invokeOverviewAction('view:queue',focusedOverviewSnapshot().target)");
  assert.equal(run('invoked[0].id'), 'view:queue');
  run("invokeOverviewAction('made-up',focusedOverviewSnapshot().target)");
  assert.equal(run('invoked.length'), 1);
  run("tab=null;target={tabId:null,draftId:'d',generation:2,sessionIdentity:'',cwd:'/draft'}");
  assert.equal(run("focusedOverviewSnapshot().sections.find(s=>s.id==='work').items.some(row=>row.actionId)"), false);
  assert.equal(run("focusedOverviewSnapshot().sections[0].items.map(row=>row.actionId).join()"), 'workspace:folder,workspace:branch,workspace:changes,workspace:commit');
  run("const draft=focusedOverviewSnapshot().target; target.draftId='other'; invokeOverviewAction('workspace:branch',draft)");
  assert.equal(run('events.length'), 1);
});


test('overview separates external agents, capability absence and stale observations', () => {
  const run = fixture();
  const value = () => run("focusedOverviewSnapshot().sections.find(s=>s.id==='work').items.find(row=>row.id==='agents').value");
  run("agentState.data={tabs:[{tabId:'tab-a',available:true},{tabId:'tab-b',available:false}],groups:[{groupKind:'external',tabId:'tab-a',runningAgents:4,agentCount:4}]}");
  assert.equal(value(), '0 running · 0 total');
  run("tab={id:'tab-b'}");
  assert.equal(value(), 'Reporting unavailable');
  run("tab={id:'unknown'}");
  assert.equal(value(), 'Not loaded');
  run("tab={id:'tab-b'};agentState.data.groups.push({groupKind:'tab',tabId:'tab-b',runningAgents:1,agentCount:2})");
  assert.equal(value(), '1 running · 2 total');
  run("agentState.error='offline'");
  assert.match(run("focusedOverviewSnapshot().sections.find(s=>s.id==='work').items.find(row=>row.id==='agents').detail"), /previous snapshot/);
});

test('changing the applied model selects fresh provider buckets and keeps stale refreshes explicit', () => {
  const snapshot = {
    codex: { data: { selected: { primary: { usedPercent: 12, windowDurationMins: 300 } } } },
    claude: { data: { windows: [{ label: 'Weekly', usedPercent: 78 }] }, error: 'offline' },
  };
  assert.equal(overviewProviderLimits('openai-codex', snapshot).items[0].progress, 12);
  const claude = overviewProviderLimits('anthropic', snapshot);
  assert.equal(claude.items[0].progress, 78);
  assert.equal(claude.items.at(-1).value, 'Refresh failed');
  assert.equal(overviewProviderLimits('other', snapshot).items[0].value, 'Unsupported provider');
});

test('only a pushed feature branch offers a separate pull request', () => {
  const run = fixture();
  for (const result of [{}, { branch: 'main' }, { branch: 'master' }, { branch: 'trunk', protectedBranch: true }]) {
    assert.equal(run(`gitWorkflowPrBranchAfterPush(${JSON.stringify(result)})`), '');
  }
  assert.equal(run("gitWorkflowPrBranchAfterPush({branch:'feature/overview'})"), 'feature/overview');
});

test('provider pace compares used quota to elapsed time and needs both a duration and a reset', (t) => {
  const now = Date.parse('2030-01-02T12:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const primary = { windowDurationMins: 300, resetsAt: '2030-01-02T14:00:00Z', usedPercent: 80 };
  const limits = (overrides = {}) => overviewProviderLimits('openai-codex', {
    codex: { data: { fetchedAt: '2030-01-02T11:30:00Z', selected: { primary: { ...primary, ...overrides } } } },
  }).items[0];
  assert.equal(limits().progress, 80);
  assert.equal(limits().pace.percent, 60);
  assert.match(limits().pace.tooltip, /Ahead of pace/);
  for (const usedPercent of [55, 65]) assert.match(limits({ usedPercent }).pace.tooltip, /On pace/);
  assert.match(limits({ usedPercent: 54 }).pace.tooltip, /Under pace/);
  assert.equal(limits({ resetsAt: undefined, resetAfterSeconds: 9000 }).pace.percent, 60);
  assert.equal(limits({ resetsAt: now - 1 }).pace.percent, 100);
  assert.match(limits({ resetsAt: now - 1 }).pace.tooltip, /Window ended/);
  assert.match(limits({ usedPercent: 100 }).pace.tooltip, /allowance is used up/);
  assert.match(limits({ usedPercent: 61 }).pace.tooltip, /on track/);
  assert.equal(limits({ resetsAt: now + 86400000 }).pace.percent, 0);
  for (const invalid of [{ resetsAt: 'invalid' }, { resetsAt: null, resetAfterSeconds: null },
    { windowDurationMins: 0 }, { windowDurationMins: undefined }]) {
    assert.equal(limits(invalid).pace, null);
  }
  const headers = { provider: 'anthropic', capturedAt: now - 3600000,
    secondary: { label: 'Weekly', windowMinutes: 10080, resetAfterSeconds: 306000, usedPercent: 23 } };
  assert.equal(overviewProviderLimits('anthropic', {}, { providerUsage: headers }).items[0].pace.percent, 50);
});
