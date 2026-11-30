import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { mapToolsForOmp } from "../src/omp-task-runner.ts";
import { frameLimitBytes, OMP_TASK_MAX_TOTAL_BYTES } from "../src/omp-task-protocol.ts";
import { createSubprocessTaskRunner } from "../src/task-runner.ts";

// Synthetic ACP task process that loads the real task extension through a fake extension host.
const fixture = fileURLToPath(new URL("./fixtures/fake-omp-acp.mjs", import.meta.url));
const GRACE_MS = 500;
const runner = createSubprocessTaskRunner({
  host: "omp",
  terminationGraceMs: GRACE_MS,
  invocation: { command: process.execPath, argsPrefix: [fixture] },
});

function context(extra = {}) {
  const events = [];
  return {
    events,
    value: {
      cwd: process.cwd(),
      input: {},
      run: { runId: "omp-runner" },
      phase: { id: "omp", name: "OMP", mode: "sequential", tasks: [] },
      priorOutputs: "",
      onSubprocessEvent: (event) => events.push(event),
      ...extra,
    },
  };
}

async function run(scenario, { task = {}, ...extra } = {}) {
  process.env.FAKE_OMP_SCENARIO = JSON.stringify(scenario);
  const ctx = context(extra);
  const started = Date.now();
  const result = await runner.runTask({ id: "t", name: "T", prompt: "go", ...task }, ctx.value);
  const stderr = ctx.events.filter((event) => event.type === "stderr").map((event) => event.line);
  const pid = Number(/FAKE_OMP_PID (\d+)/.exec(stderr.join("\n"))?.[1]);
  return { result, events: ctx.events, stderr, pid, elapsed: Date.now() - started };
}

function gone(pid) {
  try { process.kill(pid, 0); return false; } catch (error) { return error.code === "ESRCH"; }
}

const policy = (allowedTools) => ({
  root: process.cwd(),
  permissions: { write: false, shell: false, network: false },
  allowedTools,
  shellAllowlist: [],
  networkAllowlist: [],
});

// Tool mapping: Pi names to OMP built-ins, `ls` only beside `read`, nothing silently dropped.
assert.deepEqual(mapToolsForOmp(["read", "grep", "find", "ls"]), { tools: ["read", "grep", "glob"] });
assert.deepEqual(mapToolsForOmp(["write", "edit", "bash", "web_search"]), { tools: ["write", "edit", "bash", "web_search"] });
assert.match(mapToolsForOmp(["ls"]).error, /grant 'read'/);
assert.match(mapToolsForOmp(["read", "fetch_content"]).error, /'fetch_content' is not supported/);
assert.match(mapToolsForOmp(["apply_patch"]).error, /'apply_patch' is not supported/);

// Exact per-assistant accounting across tool turns; ACP and private-channel arguments; pinned settings.
{
  const { result, events, stderr, pid } = await run({
    turns: [{ usage: [160, 8, 50, 201], tools: 1 }, { usage: [220, 9, 0, 238], stop: "stop", text: "DONE" }],
  }, { agentPolicy: policy(["read", "grep", "find", "ls"]), task: { tools: ["read", "grep", "find", "ls"] } });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.output, "DONE");
  assert.deepEqual(
    { input: result.usage.input, output: result.usage.output, cacheRead: result.usage.cacheRead, cacheWrite: result.usage.cacheWrite, cost: result.usage.cost, turns: result.usage.turns },
    { input: 380, output: 17, cacheRead: 50, cacheWrite: 0, cost: 439, turns: 2 },
  );
  const start = events.find((event) => event.type === "start");
  assert.match(start.command, /--mode acp --trusted-extension \S+omp-task-extension\.ts --session-dir \S+ --tools read,grep,glob$/);
  // ACP always persists its session; it goes to a private directory that is removed with the task.
  const sessionDir = /SESSION_DIR=(\S+)/.exec(stderr.join("\n"))?.[1];
  assert.ok(sessionDir?.startsWith(os.tmpdir()), `private session dir, got ${sessionDir}`);
  assert.equal(existsSync(sessionDir), false, "session dir removed after the task");
  assert.ok(stderr.some((line) => /EDIT_VARIANT=replace AUTO_QA=0 POLICY=set/.test(line)), stderr.join("\n"));
  assert.ok(stderr.some((line) => line.startsWith("TOOL_EXECUTED")), "allowed in-root read runs");
  assert.ok(gone(pid), "task process exited");
}

// Without a workflow policy the policy guard is not loaded, as on the Pi path.
{
  const { result, stderr } = await run({ turns: [{ usage: [1, 1, 0], stop: "stop", text: "ok" }] });
  assert.equal(result.ok, true, result.error);
  assert.ok(stderr.some((line) => /POLICY=unset/.test(line)), stderr.join("\n"));
}

// Pipe read boundaries may divide any byte of a UTF-8 code point without changing the returned text.
for (const character of ["é", "€", "🧪"]) {
  for (let offset = 1; offset < Buffer.byteLength(character); offset++) {
    const text = `before ${character} after`;
    const { result } = await run({ splitTelemetry: { text: character, offset }, turns: [{ usage: [10, 5, 0, 2], stop: "stop", text }] });
    assert.equal(result.ok, true, result.error);
    assert.equal(result.output, text, `${character} split at byte ${offset}`);
    assert.deepEqual(result.usage, { turns: 1, input: 10, output: 5, cacheRead: 0, cacheWrite: 0, contextTokens: 15, cost: 2 });
  }
}

// JSON escaping expands the wire bytes, not the decoded output cap. All four replies are 48,000 bytes.
for (const unit of ["x", '"', "a\n", "\0"]) {
  const repeat = 47998 / Buffer.byteLength(unit);
  const text = `a${unit.repeat(repeat)}b`;
  const { result } = await run({ turns: [{ usage: [10, 5, 0, 2], stop: "stop", generatedText: { prefix: "a", unit, repeat, suffix: "b" } }] });
  assert.equal(result.ok, true, `${JSON.stringify(unit)}: ${result.error}`);
  assert.equal(result.output, text);
  assert.deepEqual(result.usage, { turns: 1, input: 10, output: 5, cacheRead: 0, cacheWrite: 0, contextTokens: 15, cost: 2 });
}
{
  const { result } = await run({ turns: [{ usage: [10, 5, 0, 2], stop: "stop", generatedText: { unit: '"', repeat: 60000 } }] });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.output, '"'.repeat(51200), "decoded cap remains 51,200 bytes");
}
{
  const { result } = await run({ unterminatedTelemetry: true, turns: [{ usage: [1, 1, 0], stop: "stop", text: "not delimited" }] });
  assert.equal(result.ok, false);
  assert.match(result.error, /incomplete final telemetry frame/);
}
{
  const { result } = await run({ repeatTurns: 100, turns: [{ usage: [1, 1, 0], stop: "stop", generatedText: { unit: '"', repeat: 48000 } }] });
  assert.equal(result.ok, false);
  assert.match(result.error, /channel byte budget exhausted|telemetry exceeds its byte budget/);
  assert.ok(result.usage.turns < 100, "the channel stops before admitting every reply");
  assert.equal(OMP_TASK_MAX_TOTAL_BYTES, 8 * 1024 * 1024, "total encoded channel budget is unchanged");
  assert.ok(frameLimitBytes(OMP_TASK_MAX_TOTAL_BYTES) <= OMP_TASK_MAX_TOTAL_BYTES);
}

// OMP's ACP permission gate runs after the policy guard admitted the call. The task client answers it
// once for a granted tool in its own session and never remembers it; anything else is cancelled.
{
  const shellPolicy = { ...policy(["bash"]), permissions: { write: false, shell: true, network: false }, shellAllowlist: ["ls"] };
  const writePolicy = { ...policy(["read", "edit"]), permissions: { write: true, shell: false, network: false } };
  const call = (kind) => (kind ? { toolName: "bash", input: { command: "ls" } } : { toolName: "edit", input: { path: "README.md", old_string: "a", new_string: "b" } });
  const turns = (kind, session) => [{ usage: [1, 1, 0], tools: 1, ...call(kind), permission: { kind, session } }, { usage: [1, 1, 0], stop: "stop", text: "p" }];
  for (const [label, scenario, extra, expected] of [
    ["granted bash", { turns: turns("execute") }, { agentPolicy: shellPolicy, task: { tools: ["bash"] } }, "allow_once"],
    ["gated edit", { turns: turns(undefined) }, { agentPolicy: writePolicy, task: { tools: ["read", "edit"] } }, "allow_once"],
    ["bash not granted", { turns: turns("execute") }, {}, "cancelled"],
    ["edit not granted", { turns: turns(undefined) }, {}, "cancelled"],
    ["foreign session", { turns: turns("execute", "other") }, { task: { tools: ["bash"] } }, "cancelled"],
  ]) {
    const { result, stderr } = await run(scenario, extra);
    assert.equal(result.ok, true, `${label}: ${result.error}`);
    assert.ok(stderr.includes(`PERMISSION ${expected}`), `${label}: ${stderr.join("\n")}`);
    assert.equal(stderr.some((line) => line.startsWith("TOOL_EXECUTED")), expected === "allow_once", label);
    const answers = result.raw.filter((event) => event?.type === "workflow_omp_permission");
    assert.deepEqual(answers.map((event) => event.outcome), [expected], label);
  }
}

// Unsupported tools are refused before any process starts.
{
  const { result, events } = await run({ turns: [] }, { agentPolicy: policy(["ls"]), task: { tools: ["ls"] } });
  assert.equal(result.ok, false);
  assert.match(result.error, /grant 'read'/);
  assert.equal(events.length, 0);
}

// Token limit: strict `>` after each assistant message; the following tool call never runs.
{
  const { result, stderr, pid } = await run({
    turns: [{ usage: [160, 8, 50], tools: 1 }, { usage: [220, 9, 0], tools: 1, marker: "POST" }, { usage: [1, 1, 1], stop: "stop", text: "late" }],
  }, { agentBudget: { maxTokens: 218 } });
  assert.equal(result.ok, false);
  assert.equal(result.error, "Workflow agent token limit 218 reached after 447 tokens across 2 turns.");
  assert.ok(!stderr.some((line) => line.includes("TOOL_EXECUTED POST")), "tool after the boundary must not run");
  assert.ok(result.raw.some((event) => event?.type === "workflow_agent_budget_stop" && event.reason === "max_tokens"));
  assert.ok(gone(pid));
}
{
  // 218 tokens exactly is not over the limit.
  const { result } = await run({ turns: [{ usage: [160, 8, 50], tools: 1 }, { usage: [0, 0, 0], stop: "stop", text: "ok" }] }, { agentBudget: { maxTokens: 218 } });
  assert.equal(result.ok, true, result.error);
}

// Turn limit: `>=` on a turn that would continue.
{
  const { result, stderr } = await run({
    turns: [{ usage: [160, 8, 50], tools: 1 }, { usage: [220, 9, 0], tools: 1, marker: "POST" }, { usage: [1, 1, 1], stop: "stop", text: "late" }],
  }, { agentBudget: { maxTurns: 2 } });
  assert.equal(result.error, "Workflow agent turn limit 2 reached after 447 tokens across 2 turns.");
  assert.ok(!stderr.some((line) => line.includes("TOOL_EXECUTED POST")));
}
{
  // A final answer on the last allowed turn is not a budget stop.
  const { result } = await run({ turns: [{ usage: [1, 1, 0], tools: 1 }, { usage: [1, 1, 0], stop: "stop", text: "fin" }] }, { agentBudget: { maxTurns: 2 } });
  assert.equal(result.ok, true, result.error);
  assert.equal(result.output, "fin");
}

// Structured provider errors keep the provider's message.
{
  const { result } = await run({ turns: [{ usage: [0, 0, 0], stop: "error" }] });
  assert.equal(result.ok, false);
  assert.equal(result.error, "SYNTHETIC provider error");
}

// Usage evidence must carry every field the accounting formula reads. A missing or malformed field fails
// the task instead of being counted as zero; explicit zeros are complete evidence.
{
  const full = { input: 10, output: 2, cacheRead: 0, cacheWrite: 0, totalTokens: 12, cost: { total: 3 } };
  const cases = [
    ...Object.keys(full).map((field) => [`missing ${field}`, Object.fromEntries(Object.entries(full).filter(([key]) => key !== field))]),
    ["cost without total", { ...full, cost: {} }],
    ["string cost", { ...full, cost: "3" }],
    ["negative input", { ...full, input: -1 }],
    ["non-finite total", { ...full, totalTokens: Number.POSITIVE_INFINITY }],
    ["string output", { ...full, output: "2" }],
    ["no usage", null],
  ];
  for (const [label, usage] of cases) {
    const { result, pid } = await run({ turns: [{ usage, stop: "stop", text: "DONE" }] });
    assert.equal(result.ok, false, `${label}: accepted with usage ${JSON.stringify(result.usage)}`);
    assert.equal(result.error, "Workflow task telemetry failed: assistant record has incomplete usage.", label);
    assert.ok(gone(pid), label);
  }
  // The same rule applies to provider-error records and to aborted records that reach only message_end.
  {
    const { result } = await run({ turns: [{ usage: { ...full, cost: undefined }, stop: "error" }] });
    assert.equal(result.error, "Workflow task telemetry failed: assistant record has incomplete usage.");
  }
  {
    const { result } = await run({ abortUsage: { ...full, totalTokens: undefined }, turns: [{ selfAbort: true }] });
    assert.equal(result.error, "Workflow task telemetry failed: assistant record has incomplete usage.");
  }
  {
    // A valid zero-usage abort the parent did not request is still a visible failure, counted as one turn.
    const { result } = await run({ turns: [{ selfAbort: true }] });
    assert.equal(result.error, "Workflow task telemetry failed: task stopped without a parent request.");
    assert.deepEqual({ turns: result.usage.turns, cost: result.usage.cost, input: result.usage.input }, { turns: 1, cost: 0, input: 0 });
  }
  {
    // Explicit zero usage with a numeric cost is complete; one message is counted once (no double count via message_end).
    const { result } = await run({ turns: [{ usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: 0 }, stop: "stop", text: "Z" }] });
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(
      { turns: result.usage.turns, input: result.usage.input, output: result.usage.output, contextTokens: result.usage.contextTokens, cost: result.usage.cost },
      { turns: 1, input: 0, output: 0, contextTokens: 0, cost: 0 },
    );
  }
  {
    // A complete record still uses the unchanged formula: totals, context tokens and cost.
    const { result } = await run({ turns: [{ usage: full, stop: "stop", text: "F" }] });
    assert.equal(result.ok, true, result.error);
    assert.deepEqual(
      { turns: result.usage.turns, input: result.usage.input, output: result.usage.output, contextTokens: result.usage.contextTokens, cost: result.usage.cost },
      { turns: 1, input: 10, output: 2, contextTokens: 12, cost: 3 },
    );
  }
}

// Session evidence that does not match the parent's request fails closed.
for (const [scenario, extra, pattern] of [
  [{ reportTools: ["read", "grep", "glob", "report_issue"], turns: [] }, {}, /task tools are/],
  [{ reportSession: "other", turns: [] }, {}, /different session/],
  [{ reportModel: "other/model", turns: [] }, { task: { model: "fixture/wanted" } }, /task model is other\/model, not fixture\/wanted/],
  [{ mismatchEnd: true, turns: [{ usage: [1, 1, 1], tools: 1 }] }, {}, /message_end does not match/],
]) {
  const { result, pid } = await run(scenario, extra);
  assert.equal(result.ok, false);
  assert.match(result.error, /^Workflow task telemetry failed: /);
  assert.match(result.error, pattern);
  assert.ok(gone(pid));
}
{
  // An authored model without a provider matches the reported model id.
  const { result } = await run({ reportModel: "fixture/wanted", turns: [{ usage: [1, 1, 0], stop: "stop", text: "m" }] }, { task: { model: "wanted" } });
  assert.equal(result.ok, true, result.error);
}
{
  // Identical timestamps on consecutive messages still correlate in order.
  const { result } = await run({ sameTimestamp: true, turns: [{ usage: [160, 8, 50], tools: 1 }, { usage: [220, 9, 0], stop: "stop", text: "D" }] });
  assert.equal(result.ok, true, result.error);
}

// Explicit cancellation during a response is distinct from failures and stops promptly.
{
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 300);
  const { result, pid, elapsed } = await run({ turns: [{ hang: 4000 }, { usage: [1, 1, 1], stop: "stop", text: "late" }] }, { signal: controller.signal });
  assert.equal(result.error, "Task was aborted.");
  assert.ok(elapsed < 2000, `cancel took ${elapsed} ms`);
  assert.ok(gone(pid));
}

// A task that ignores SIGTERM is killed after the grace period.
{
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 300);
  const { result, pid, elapsed } = await run({ ignoreTerm: true, turns: [{ hang: 8000 }] }, { signal: controller.signal });
  assert.equal(result.error, "Task was aborted.");
  assert.ok(elapsed >= 300 + GRACE_MS && elapsed < 4000, `forced kill took ${elapsed} ms`);
  assert.ok(gone(pid));
}

// A real descendant in another group cannot hold inherited pipes open after its frozen task is killed.
if (process.platform === "linux") {
  const controller = new AbortController();
  let taskPid;
  let childPid;
  let sharedPid;
  let sharedDir;
  let sharedSurvived;
  let deadline;
  const pending = run({ sharedDaemon: true, turns: [{ detachedChild: true, hang: 8000 }] }, {
    signal: controller.signal,
    onSubprocessEvent: (event) => {
      if (event.type !== "stderr") return;
      const task = /FAKE_OMP_PID (\d+)/.exec(event.line);
      if (task) taskPid = Number(task[1]);
      const shared = /FAKE_SHARED_PID (\d+) (\S+)/.exec(event.line);
      if (shared) { sharedPid = Number(shared[1]); sharedDir = shared[2]; }
      const child = /FAKE_OMP_CHILD_PID (\d+)/.exec(event.line);
      if (child) {
        childPid = Number(child[1]);
        process.kill(taskPid, "SIGSTOP");
        controller.abort();
      }
    },
  });
  let completed;
  try {
    completed = await Promise.race([pending, new Promise((resolve) => { deadline = setTimeout(() => resolve(undefined), 2500); })]);
    sharedSurvived = sharedPid && !gone(sharedPid);
  } finally {
    clearTimeout(deadline);
    // Even the intentional fail-before run must not leave the detached fixture alive.
    if (childPid) { try { process.kill(childPid, "SIGKILL"); } catch {} }
    if (taskPid) { try { process.kill(-taskPid, "SIGKILL"); } catch {} }
    if (sharedPid) { try { process.kill(sharedPid, "SIGKILL"); } catch {} }
    if (sharedDir) rmSync(sharedDir, { recursive: true, force: true });
    await pending;
  }
  assert.ok(completed, "detached descendant must not hold the task's inherited pipes open after cancellation");
  assert.equal(completed.result.error, "Task was aborted.");
  assert.ok(childPid && taskPid && childPid !== taskPid, "real external descendant was started before cancellation");
  assert.equal(sharedSurvived, true, "OMP's shared daemon must not be treated as an owned task descendant");
}

// An already-aborted signal never starts a process.
{
  const controller = new AbortController();
  controller.abort();
  const { result, events } = await run({ turns: [] }, { signal: controller.signal });
  assert.equal(result.error, "Task was aborted before it started.");
  assert.equal(events.length, 0);
}

// A host that exits while its task is being cancelled still removes the task's private session dir.
{
  const host = fileURLToPath(new URL("./fixtures/omp-host-exit.mjs", import.meta.url));
  const { stdout, status } = spawnSync(process.execPath, [...process.execArgv, host], { encoding: "utf8", timeout: 10_000 });
  assert.equal(status, 0, stdout);
  const sessionDir = stdout.trim();
  assert.ok(sessionDir.startsWith(os.tmpdir()), `private session dir, got ${sessionDir}`);
  assert.equal(existsSync(sessionDir), false, "session dir removed when the host exits mid-task");
}

delete process.env.FAKE_OMP_SCENARIO;
console.log("omp task runner tests passed");
