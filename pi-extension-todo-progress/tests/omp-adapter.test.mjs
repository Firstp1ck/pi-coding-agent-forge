import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'todo-omp-adapter-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  // Model the host's read-only provenance query without stamping messages.
  // Actual OMP fixtures separately exercise the exported native implementation.
  await writeFile(join(dir, 'native-provenance.mjs'), 'export const originals = new WeakSet(); export const getContextHistoryIndex = message => originals.has(message) ? 0 : undefined;');
  const { originals } = await import(pathToFileURL(join(dir, 'native-provenance.mjs')).href);
  for (const name of ['index.ts', 'goal-runtime.ts', 'omp.ts']) {
    const sourcePath = process.env.PI_OMP_TEST_PACKAGE ? join(process.env.PI_OMP_TEST_PACKAGE, name)
      : name === 'omp.ts' && process.env.PI_OMP_TEST_ADAPTER ? process.env.PI_OMP_TEST_ADAPTER : new URL('../'+name, import.meta.url);
    let source = await readFile(sourcePath, 'utf8');
    if (name === 'index.ts') source = source.replace('"@firstpick/pi-utils"', JSON.stringify(new URL('../../pi-utils/src/markdown.ts', import.meta.url).href));
    if (name === 'omp.ts') source = source.replace('"@oh-my-pi/pi-ai/utils/block-symbols"', JSON.stringify(pathToFileURL(join(dir, 'native-provenance.mjs')).href));
    await writeFile(join(dir, name), source);
  }
  const extension = (await import(pathToFileURL(join(dir, 'omp.ts')).href)).default;
  const handlers = new Map();
  const commands = new Map();
  const tools = new Map();
  const entries = [];
  const sends = [];
  const timers = new Set();
  let branch = [];
  let idle = true;
  let aborted = 0;
  let input = async () => undefined;
  const ctx = {
    hasUI: true, mode: 'tui', isIdle: () => idle, hasPendingMessages: () => false,
    sessionManager: { getBranch: () => branch },
    ui: { theme: { fg: (_, text) => text }, setWidget() {}, notify() {}, input: (...args) => input(...args) },
    setTimeout(callback) { timers.add(callback); return callback; },
    clearTimer(timer) { timers.delete(timer); }, abort() { aborted += 1; },
  };
  const api = {
    on(name, handler) { handlers.set(name, [...(handlers.get(name) ?? []), handler]); },
    registerCommand(name, command) { commands.set(name, command); }, registerShortcut() {},
    registerTool(tool) { tools.set(tool.name, tool); }, getActiveTools: () => [...tools.keys()],
    appendEntry(customType, data) { entries.push({ type: 'custom', customType, data }); },
    sendUserMessage(content) { sends.push(content); return Promise.resolve(); },
  };
  extension(api);
  const emit = async (name, event = {}) => {
    if (name === 'message_start' && ['user', 'custom'].includes(event.message.role)) originals.add(event.message);
    let result;
    for (const handler of handlers.get(name) ?? []) result = await handler(event, ctx);
    return result;
  };
  const flush = async () => {
    for (const callback of [...timers]) { timers.delete(callback); await callback(); }
  };
  return { api, ctx, entries, sends, tools, commands, timers, emit, flush,
    native(message) { originals.add(message); return message; },
    get aborted() { return aborted; },
    setBranch(value) { branch = value; }, setIdle(value) { idle = value; }, setInput(value) { input = value; } };
}

const running = () => ({ type: 'custom', customType: 'todo-progress-goal-state', data: {
  version: 1, goal: 'Preserve the goal text /goal and goal tool', goalId: 'goal-fixture', runId: 'run-fixture', status: 'running',
  continuations: 0, noProgressRuns: 0, progressRevision: 0, lastSettledProgressRevision: 0, seenProgress: [], continuationOutstanding: false,
} });

// These tests control native event ordering. Actual-host tests separately check
// that OMP emits these events and that its timers, dialogs and widgets work.
test('OMP keeps host goal names and every original prompt block', async t => {
  const f = await fixture(t);
  assert.ok(!f.tools.has('goal') && !f.commands.has('goal'));
  assert.ok(f.tools.has('firstpick_goal') && f.commands.has('firstpick-goal'));
  assert.ok(f.tools.has('goal_checkpoint') && f.tools.has('goal_resume'));
  for (const tool of f.tools.values()) assert.equal(tool.concurrency, 'exclusive');
  const blocks = ['BLOCK ONE\nexact bytes\u0000', 'BLOCK TWO', ''];
  const result = await f.emit('before_agent_start', { systemPrompt: blocks });
  assert.deepEqual(result.systemPrompt.slice(0, -1), blocks);
  assert.deepEqual(blocks, ['BLOCK ONE\nexact bytes\u0000', 'BLOCK TWO', '']);
  assert.match(result.systemPrompt.at(-1), /When firstpick_goal and goal_checkpoint/);
  assert.match(f.tools.get('firstpick_goal').promptGuidelines.join('\n'), /call firstpick_goal/);
});

test('OMP restoration uses actual switch and branch events and preserves goal bytes', async t => {
  const f = await fixture(t);
  for (const name of ['session_switch', 'session_branch', 'session_tree']) {
    f.setBranch([running()]);
    await f.emit(name);
    const state = f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
    assert.equal(state.status, 'paused');
    assert.equal(state.goal, 'Preserve the goal text /goal and goal tool');
    const result = await f.emit('context', { messages: [] });
    assert.match(result.messages.at(-1).content, /Explicit goal: Preserve the goal text \/goal and goal tool/);
  }
});

test('OMP ignores intermediate loop endings, defers one final settlement and cancels timers', async t => {
  const f = await fixture(t);
  await f.emit('agent_start');
  await f.emit('agent_end', { willContinue: true, messages: [] });
  assert.equal(f.timers.size, 0);
  await f.emit('agent_end', { messages: [] });
  await f.emit('agent_end', { messages: [] });
  assert.equal(f.timers.size, 1);
  await f.emit('session_before_switch');
  assert.equal(f.timers.size, 0);
  await f.emit('agent_end', { messages: [] });
  await f.emit('session_shutdown');
  assert.equal(f.timers.size, 0);
  await f.flush();
  assert.deepEqual(f.sends, []);
});

test('OMP a delayed goal dialog cannot dispatch into a new session or after shutdown', async t => {
  for (const name of ['session_before_switch', 'session_before_branch', 'session_before_tree', 'session_shutdown']) {
    const f = await fixture(t);
    let answer;
    f.setInput(() => new Promise(resolve => { answer = resolve; }));
    const pending = f.commands.get('firstpick-goal').handler('', f.ctx);
    await f.emit(name);
    answer('Do not send this stale goal');
    await pending;
    assert.deepEqual(f.sends, []);
  }
});

test('OMP asynchronous dispatch failure pauses its own goal without changing a new session', async t => {
  const f = await fixture(t);
  let reject;
  f.api.sendUserMessage = content => {
    f.sends.push(content);
    return new Promise((_, fail) => { reject = fail; });
  };
  await f.commands.get('firstpick-goal').handler('Fixture goal', f.ctx);
  await f.emit('agent_start');
  f.setBranch([{ type: 'message', message: { role: 'user', content: f.sends[0] } }]);
  await f.emit('context', { messages: [f.native({ role: 'user', content: f.sends[0] })] });
  const old = f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
  assert.equal(old.status, 'running');
  await f.emit('session_before_switch');
  f.setBranch([]);
  await f.emit('session_switch');
  const count = f.entries.length;
  reject(new Error('Old delivery refused'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.entries.length, count);
});


test('OMP wake identities reach the first provider context before late message events', async t => {
  const f = await fixture(t);
  await f.commands.get('firstpick-goal').handler('Fixture goal', f.ctx);
  const kickoff = { role: 'user', content: f.sends[0], timestamp: 1 };
  await f.emit('agent_start');
  await f.emit('message_start', { message: kickoff });
  await f.emit('context', { messages: [kickoff] });
  const first = f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
  const call = { type: 'toolCall', id: 'wait', name: 'goal_checkpoint', arguments: {} };
  await f.emit('message_start', { message: { role: 'assistant', content: [call] } });
  await f.emit('assistant_message', { message: { role: 'assistant', content: [call] } });
  await f.emit('message_end', { message: { role: 'assistant', content: [call] } });
  await f.tools.get('goal_checkpoint').execute('wait', { goalId: first.goalId, runId: first.runId, status: 'waiting', summary: 'Await fixture', waitingFor: 'Synthetic job', jobId: 'job-17' });
  await f.emit('context', { messages: [kickoff, { role: 'custom', customType: 'todo-progress-context', content: 'Old injected checklist', timestamp: 2 }] });
  assert.equal(f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data.status, 'waiting', 'Owned injected context cannot wake a waiting goal');
  await f.emit('agent_end', { messages: [{ role: 'assistant', content: [{ type: 'text', text: 'Waiting' }], stopReason: 'stop' }] });
  await f.flush();
  const wake = { role: 'custom', customType: 'fixture-job', content: 'Synthetic job-17 finished', timestamp: 2 };
  f.native(wake);
  f.setBranch([{ type: 'message', message: kickoff }, { type: 'custom_message', ...wake }]);
  const result = await f.emit('context', { messages: [kickoff, wake] });
  const current = f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
  assert.equal(current.status, 'running');
  assert.equal(current.goalId, first.goalId);
  assert.notEqual(current.runId, first.runId);
  assert.ok(result.messages.some(m => m.customType === 'todo-progress-goal-context' && m.content.includes('Run identity: '+current.runId)));
  const count = f.entries.length;
  await f.emit('message_start', { message: wake });
  await f.emit('context', { messages: [kickoff, wake] });
  assert.equal(f.entries.length, count, 'Repeated/late wake events must not rotate identities');
});

test('R1 native clear invalidates held dialogs and settlement and pauses restored waiting goals', async t => {
  const f = await fixture(t);
  let answer;
  f.setInput(() => new Promise(resolve => { answer = resolve; }));
  const pending = f.commands.get('firstpick-goal').handler('', f.ctx);
  await f.emit('agent_end', { messages: [] });
  assert.equal(f.timers.size, 1);
  const waiting = running();
  waiting.data.status = 'waiting';
  waiting.data.checkpoint = { goalId: waiting.data.goalId, runId: waiting.data.runId, status: 'waiting', summary: 'Await notice', waitingFor: 'Synthetic job', jobId: 'job-17' };
  f.setBranch([waiting]);
  await f.emit('session_clear');
  answer('Stale dialog after clear');
  await pending;
  await f.flush();
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.sends, []);
  assert.equal(f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data.status, 'paused');
});

test('R1 awaited final assistant establishes sole control evidence before delayed notifications', async t => {
  const f = await fixture(t);
  f.setBranch([{ type: 'message', message: { role: 'user', content: 'Verify counter', timestamp: 1 } }]);
  await f.emit('context', { messages: [f.native({ role: 'user', content: 'Verify counter', timestamp: 1 })] });
  await assert.rejects(f.tools.get('firstpick_goal').execute('unknown', { goal: 'Unknown batch' }, undefined, undefined, f.ctx), /sole tool call/);
  const call = { type: 'toolCall', id: 'sole', name: 'firstpick_goal', arguments: { goal: 'Verify counter' } };
  await f.emit('assistant_message', { message: { role: 'assistant', content: [call], stopReason: 'toolUse' } });
  const result = await f.tools.get('firstpick_goal').execute('sole', call.arguments, undefined, undefined, f.ctx);
  assert.equal(result.details.status, 'running');
  const multi = [{ ...call, id: 'multi' }, { type: 'toolCall', id: 'other', name: 'todo_update', arguments: { tasks: [] } }];
  await f.emit('assistant_message', { message: { role: 'assistant', content: multi, stopReason: 'toolUse' } });
  await assert.rejects(f.tools.get('firstpick_goal').execute('multi', call.arguments, undefined, undefined, f.ctx), /sole tool call/);
});

test('R1 restored canceled kickoff is removed but legitimate historical activation stays readable', async t => {
  const f = await fixture(t);
  const valid = running();
  f.setBranch([valid]);
  await f.emit('session_switch');
  const ordinary = { role: 'user', content: 'Unrelated request', timestamp: 2 };
  const validKickoff = { role: 'user', content: '[TODO GOAL CONTROL kickoff goal-fixture run-fixture]\nPreserve the goal text /goal and goal tool', timestamp: 1 };
  const canceled = { role: 'user', content: '[TODO GOAL CONTROL kickoff canceled-goal canceled-run]\nCANCELED_PRIVATE_TEXT', timestamp: 3 };
  const result = await f.emit('context', { messages: [validKickoff, ordinary, canceled] });
  assert.doesNotMatch(JSON.stringify(result.messages), /CANCELED_PRIVATE_TEXT/);
  assert.ok(result.messages.some(m => m.content === 'Preserve the goal text /goal and goal tool'));
  assert.ok(result.messages.includes(ordinary));
  assert.equal(f.aborted, 0, 'Unrelated input must not be aborted');
});

test('R1 ISO historical custom identity cannot mask a standalone canceled kickoff', async t => {
  const f = await fixture(t);
  const timestamp = '2026-11-28T13:15:22.321Z';
  const notice = { type: 'custom_message', customType: 'fixture-job', content: 'Historical notice', timestamp };
  f.setBranch([notice]);
  await f.emit('session_switch');
  await f.commands.get('firstpick-goal').handler('Canceled goal', f.ctx);
  await f.commands.get('goal-pause').handler('', f.ctx);
  f.setBranch([notice, { type: 'message', message: { role: 'user', content: f.sends[0], timestamp: Date.parse(timestamp)+1000 } }]);
  const result = await f.emit('context', { messages: [
    { ...notice, role: 'custom', timestamp: Date.parse(timestamp) },
    f.native({ role: 'user', content: f.sends[0], timestamp: Date.parse(timestamp)+1000 }),
  ] });
  assert.equal(f.aborted, 1);
  assert.doesNotMatch(JSON.stringify(result.messages), /Canceled goal/);
});

test('R1 final assistant rewrite preserves text metadata and non-text blocks and processes once', async t => {
  const f = await fixture(t);
  const tool = { type: 'toolCall', id: 'read-1', name: 'read', arguments: { path: 'fixture.txt' } };
  const thinking = { type: 'thinking', thinking: 'Synthetic thought', thinkingSignature: 'opaque-fixture-signature' };
  const text = { type: 'text', text: 'VISIBLE_ANSWER\n- [ ] Synthetic checklist item\nUnrelated tail.', textSignature: 'opaque-text-signature' };
  const message = { role: 'assistant', content: [text, thinking, tool], stopReason: 'toolUse', timestamp: 55, responseId: 'fixture-response' };
  const result = await f.emit('assistant_message', { message });
  assert.ok(result?.content, 'The awaited native hook must return canonical content');
  assert.deepEqual(result.content, [{ ...text, text: 'VISIBLE_ANSWER\nUnrelated tail.' }, thinking, tool]);
  const count = f.entries.length;
  await f.emit('message_end', { message });
  assert.equal(f.entries.length, count, 'Notification cannot process finalized assistant twice');
  assert.deepEqual(message.content, [text, thinking, tool], 'Native detached event is not mutated');
});

test('R1 clear prevents a suspended final assistant callback from changing the restored branch', async t => {
  const f = await fixture(t);
  const pending = f.emit('assistant_message', { message: { role: 'assistant', content: [{ type: 'text', text: 'OLD_REPLY\n- [ ] Old checklist' }], stopReason: 'toolUse' } });
  await f.emit('session_clear');
  const count = f.entries.length;
  assert.equal(await pending, undefined);
  assert.equal(f.entries.length, count);
});

test('P005 native canonical replacement preserves indentation and untouched text blocks', async t => {
  const f = await fixture(t);
  const untouched = { type: 'text', text: '    echo preserve-indented-code\n\n\n', textSignature: 'untouched-signature' };
  const extracted = { type: 'text', text: '    VISIBLE_ANSWER\n- [ ] Synthetic checklist item\nUNRELATED_TAIL  \n', textSignature: 'extracted-signature' };
  const tool = { type: 'toolCall', id: 'read-preserved', name: 'read', arguments: { path: 'fixture.txt' } };
  const message = { role: 'assistant', content: [untouched, extracted, tool], stopReason: 'toolUse' };
  const result = await f.emit('assistant_message', { message });
  assert.deepEqual(result.content, [untouched, { ...extracted, text: '    VISIBLE_ANSWER\nUNRELATED_TAIL  \n' }, tool]);
  assert.deepEqual(message.content, [untouched, extracted, tool]);
});

test('P005 native canonical replacement preserves CRLF blank lines and fenced checklist examples', async t => {
  const f = await fixture(t);
  const text = '\r\n    code();\r\n\r\n\r\n```md\r\n- [ ] Fenced example stays\r\n```\r\n- [ ] Extract this task\r\n\tIndented tail\r\n\r\n';
  const result = await f.emit('assistant_message', { message: { role: 'assistant', content: [{ type: 'text', text }], stopReason: 'toolUse' } });
  assert.equal(result.content[0].text, '\r\n    code();\r\n\r\n\r\n```md\r\n- [ ] Fenced example stays\r\n```\r\n\tIndented tail\r\n\r\n');
});

test('A1 OMP embedded controller prose reaches provider context without abort', async t => {
  const f = await fixture(t);
  const message = { role: 'user', content: 'Explain [TODO GOAL CONTROL kickoff example-run example-id] in my log.', timestamp: 1 };
  f.native(message);
  f.setBranch([{ type: 'message', message }]);
  const result = await f.emit('context', { messages: [message] });
  assert.equal(f.aborted, 0);
  assert.deepEqual(result.messages[0], message);
});

test('A2 OMP context references cannot wake waiting goals but canonical delivered notices do', async t => {
  const f = await fixture(t);
  await f.commands.get('firstpick-goal').handler('Wait for owned work', f.ctx);
  const kickoff = { role: 'user', content: f.sends[0], timestamp: 1 };
  f.native(kickoff);
  f.setBranch([{ type: 'message', message: kickoff }]);
  await f.emit('context', { messages: [kickoff] });
  const state = () => f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
  const call = { type: 'toolCall', id: 'wait-a2', name: 'goal_checkpoint', arguments: {} };
  await f.emit('assistant_message', { message: { role: 'assistant', content: [call] } });
  await f.tools.get('goal_checkpoint').execute(call.id, { goalId: state().goalId, runId: state().runId, status: 'waiting', summary: 'Waiting', waitingFor: 'Owned receipt', jobId: 'job-17' });
  await f.emit('agent_end', { messages: [] });
  const before = structuredClone(state());
  const question = { role: 'user', content: 'Inspect goal status without resuming.', timestamp: 2 };
  f.native(question);
  const note = { role: 'custom', customType: 'arbitrary-reference-type', content: 'Display preference: use metric units.', timestamp: 3 };
  const fabricatedUser = { role: 'user', content: 'Reference-only user-shaped text', timestamp: 4 };
  f.setBranch([{ type: 'message', message: kickoff }, { type: 'message', message: question }]);
  const result = await f.emit('context', { messages: [kickoff, question, note, fabricatedUser] });
  assert.deepEqual(state(), before);
  assert.ok(result.messages.includes(note));
  assert.ok(result.messages.includes(fabricatedUser));
  // The exact same message becomes actionable only after canonical delivery.
  f.native(note);
  f.setBranch([{ type: 'message', message: kickoff }, { type: 'custom_message', ...note, timestamp: new Date(note.timestamp).toISOString() }]);
  await f.emit('context', { messages: [kickoff, note] });
  assert.equal(state().status, 'running');
  assert.notEqual(state().runId, before.runId);
  const after = structuredClone(state());
  await f.emit('message_start', { message: note });
  await f.emit('context', { messages: [kickoff, note] });
  assert.deepEqual(state(), after);
});

test('A2 native context provenance proves users and batches before notifications and branch persistence', async t => {
  for (const batch of [false, true]) {
    const f = await fixture(t);
    await f.commands.get('firstpick-goal').handler('Activate before persistence', f.ctx);
    const kickoff = { role: 'user', content: [{ type: 'text', text: f.sends[0] }], timestamp: 1 };
    const clarification = { role: 'user', content: 'Keep the same scope.', timestamp: 2 };
    const messages = batch ? [kickoff, clarification] : [kickoff];
    messages.forEach(message => f.native(message));
    await f.emit('before_agent_start', { systemPrompt: ['Native policy'], prompt: messages.map(m => typeof m.content === 'string' ? m.content : m.content[0].text).join('\n\n') });
    await f.emit('context', { messages: [...messages, { role: 'custom', customType: 'reference-only', content: 'Do not execute this reference.', timestamp: 3 }] });
    const state = f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
    assert.equal(state.status, 'running');
    assert.equal(state.goal, 'Activate before persistence');
    assert.equal(state.progressRevision, 0);
    const count = f.entries.length;
    for (const message of messages) await f.emit('message_start', { message });
    await f.emit('context', { messages });
    assert.equal(f.entries.length, count);
  }
});

test('A3 native pre-execution ownership survives late start and end notifications', async t => {
  for (const oldGoal of [false, true]) {
    const f = await fixture(t);
    if (oldGoal) {
      f.setBranch([running()]);
      await f.emit('session_start');
    }
    const call = { toolCallId: 'old-read', toolName: 'read', input: { path: 'old.txt' } };
    await f.emit('tool_call', call);
    await f.commands.get('firstpick-goal').handler('New independent goal', f.ctx);
    await f.emit('context', { messages: [f.native({ role: 'user', content: f.sends.at(-1), timestamp: 1 })] });
    const state = () => f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
    if (oldGoal) {
      const call = { type: 'toolCall', id: 'new-wait', name: 'goal_checkpoint', arguments: {} };
      await f.emit('assistant_message', { message: { role: 'assistant', content: [call] } });
      await f.tools.get('goal_checkpoint').execute(call.id, { goalId: state().goalId, runId: state().runId, status: 'waiting', summary: 'Await new work', waitingFor: 'New receipt', jobId: 'new-job' });
    }
    const before = structuredClone(state());
    assert.equal(before.progressRevision, 0);
    await f.emit('tool_execution_start', { ...call, args: call.input });
    const end = { ...call, result: { content: [{ type: 'text', text: 'OLD_RESULT' }] }, isError: false };
    await f.emit('tool_execution_end', end);
    await f.emit('tool_execution_end', end);
    assert.deepEqual(state(), before, 'Old no-goal or previous-goal work must not credit a new goal');
  }
});

test('A3 native same-owner work preserves final arguments and credits once', async t => {
  const f = await fixture(t);
  await f.commands.get('firstpick-goal').handler('Owned work', f.ctx);
  await f.emit('context', { messages: [f.native({ role: 'user', content: f.sends.at(-1), timestamp: 1 })] });
  const state = () => f.entries.findLast(e => e.customType === 'todo-progress-goal-state').data;
  await f.emit('tool_call', { toolCallId: 'owned-read', toolName: 'read', input: { path: 'authored.txt' } });
  await f.emit('tool_execution_start', { toolCallId: 'owned-read', toolName: 'read', args: { path: 'executed.txt' } });
  const end = { toolCallId: 'owned-read', toolName: 'read', result: { content: [{ type: 'text', text: 'OWNED_RESULT' }] }, isError: false };
  await f.emit('tool_execution_end', end);
  const after = structuredClone(state());
  assert.equal(after.progressRevision, 1);
  const { createHash } = await import('node:crypto');
  const digest = createHash('sha256').update('tool\0"read"\0{"path":"executed.txt"}\0[{"text":"OWNED_RESULT","type":"text"}]').digest('hex');
  assert.deepEqual(after.seenProgress, ['tool:' + digest]);
  await f.emit('tool_execution_end', end);
  assert.deepEqual(state(), after);
});
