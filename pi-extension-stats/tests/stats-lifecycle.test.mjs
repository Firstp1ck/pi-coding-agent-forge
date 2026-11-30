import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStatsExtension, statsToolInfo } from "../stats.ts";
import { estimateInitialPromptInput } from "@firstpick/pi-utils/tokens";

async function fixture(run, { snapshotWait } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "stats-lifecycle-"));
  const commands = new Map(), events = new Map(), entries = [], payloads = [], notices = [];
  const blocks = ["Native instructions. ".repeat(100), "# AGENTS.md\nAvailable tools:\nNOT_PI_ATTRIBUTION"];
  let branch = [], session = "one", model = "one";
  const ctx = {
    model: { provider: "fixture", id: model },
    getSystemPrompt: () => blocks.join(""),
    getContextUsage: () => ({ tokens: 987, contextWindow: 10000, percent: 9.87 }),
    sessionManager: {
      getBranch: () => branch, getLeafId: () => null, getSessionDir: () => dir, getSessionId: () => session,
    },
    ui: { notify: (text) => notices.push(text), setStatus: (_key, data) => { if(data) payloads.push(JSON.parse(data)); } },
  };
  const api = {
    on: (name, fn) => events.set(name, fn), registerCommand: (name, definition) => commands.set(name, definition),
    getActiveTools: () => [], getAllTools: () => [], appendEntry: (type, data) => entries.push({ type, data }),
  };
  createStatsExtension(api, {
    native: true, registerLifecycle: (reset) => { for (const name of ["session_start", "session_switch", "session_branch", "session_tree", "session_shutdown"]) events.set(name, reset); }, buildSessionContext: (rows) => ({ messages: rows.filter((x) => x.type === "message").map((x) => x.message) }),
    formatSkillsForPrompt: () => { throw Error("Pi formatter reached from native path"); },
    promptOptions: () => ({ nativeBlocks: blocks.slice() }),
    snapshot: async () => {
      if (snapshotWait) await snapshotWait;
      return { key: session, systemPrompt: blocks.join(""), tools: [], estimate: estimateInitialPromptInput({ systemPrompt: blocks.join(""), activeTools: [], allTools: [] }), source: "fallback", settled: true, attempts: 1 };
    },
  });
  const call = (name, args = "") => commands.get(name).handler(args, ctx);
  const emit = (name, event = {}) => events.get(name)?.(event, ctx);
  const user = (content) => ({ type: "message", message: { role: "user", content } });
  const assistant = { type: "message", message: { role: "assistant", provider: "fixture", model: "one", usage: { input: 700, cacheRead: 100, cacheWrite: 50, output: 1 } } };
  try { await run({ dir, commands, ctx, call, emit, blocks, entries, payloads, notices, user, assistant,
    setBranch: (rows) => { branch = rows; }, changeSession: () => { session = "two"; }, changeModel: () => { ctx.model.id = "two"; },
  }); } finally { await rm(dir, { recursive: true, force: true }); }
}

test("native source attribution keeps exact block characters and never claims Pi tags describe OMP", async () => fixture(async ({call, payloads, blocks, commands}) => {
  assert.equal(commands.has("stats"), false);
  assert.equal(commands.has("firstpick-stats"), true);
  assert.match(commands.get("firstpick-stats").description, /firstpick-stats/);
  assert.doesNotMatch(commands.get("stats-pi").description, /export/i);
  const original = structuredClone(blocks);
  await call("stats-webui", "all");
  const p = payloads[0];
  assert.equal(p.version, 1);
  assert.equal(p.promptEstimate.systemPromptChars, blocks[0].length + blocks[1].length);
  assert.equal(p.promptContext.snapshot.contextFiles.totalCount, 0);
  assert.equal(p.promptContext.snapshot.toolPromptEntries.totalCount, 0);
  assert.equal(p.promptContext.currentContext.usage.tokens, 987);
  assert.ok(p.promptContext.initialPrompt.components.some(x => x.label === "OMP prompt block 1"));
  assert.deepEqual(blocks, original);
}));

test("native context inventory counts file wrappers rather than examples in their contents", async () => fixture(async ({call, payloads, blocks}) => {
  blocks.push('<project-context>\n<repo-rules>\nMUST follow these context files for all tasks:\n<file path="/fixture/AGENTS.md">\nSee <file path="fake/inline.md"> as an example.\n<file path="fake/standalone.md">\n</file>\n<file path="/fixture/SECOND.md">\nSecond actual context file.\n</file>\n</repo-rules>\n</project-context>');
  blocks.push('Unrelated example: <file path="fake/outside.md">');
  await call("stats-webui", "all");
  const files = payloads[0].promptContext.snapshot.contextFiles;
  assert.equal(files.totalCount, 2);
  assert.deepEqual(files.items.map(file => file.displayPath), ["AGENTS.md", "SECOND.md"]);
}));

test("native context inventory excludes complete examples in one physical instruction file", async () => {
  for (const [open, close] of [["", ""], ["```xml", "```"], ["~~~~xml", "~~~~~"], ["  ```xml", "  ```"]]) {
    await fixture(async ({call, payloads, blocks}) => {
      const examples = ["first", "second"].map(name => `${open}\n<file path="fake/${name}.md">\nExample text.\n</file>\n${close}`).join("\n\n");
      blocks.push(`<project-context>\n<repo-rules>\n<file path="/fixture/AGENTS.md">\n# File format examples\n${examples}\n</file>\n</repo-rules>\n</project-context>`);
      await call("stats-webui", "all");
      const files = payloads[0].promptContext.snapshot.contextFiles;
      assert.equal(files.totalCount, 1);
      assert.deepEqual(files.items.map(file => file.displayPath), ["AGENTS.md"]);
      blocks[blocks.length - 1] = blocks.at(-1).replace("</repo-rules>", '<file path="/fixture/SECOND.md">\nSecond actual context file.\n</file>\n</repo-rules>');
      await call("stats-webui", "all");
      const multiple = payloads.at(-1).promptContext.snapshot.contextFiles;
      assert.equal(multiple.totalCount, 2);
      assert.deepEqual(multiple.items.map(file => file.displayPath), ["AGENTS.md", "SECOND.md"]);
    });
  }
});

test("fixed JSONL records keep historical costs, cache denominator, gaps and workspace boundaries", async () => fixture(async ({ dir, call, payloads }) => {
  const record = (date, model, input, output, cacheRead, cacheWrite, cost, provider = "fixture") => ({ type: "message", timestamp: date, message: { role: "assistant", model, provider, usage: { input, output, cacheRead, cacheWrite, totalTokens: input+output+cacheRead+cacheWrite, cost: { total: cost } } } });
  await writeFile(join(dir, "one.jsonl"), [record("2026-01-01T23:30:00Z", "a", 100, 20, 300, 100, 1.25), record("2026-01-03T01:00:00Z", "b", 200, 40, 100, 200, 2.75)].map(JSON.stringify).join("\n"));
  await writeFile(join(dir, "two.jsonl"), JSON.stringify(record("2026-01-03T12:00:00Z", "cloud", 50, 10, 50, 0, 0, "ollama-cloud")));
  const other = await mkdtemp(join(tmpdir(), "stats-other-workspace-"));
  try {
    await writeFile(join(other, "exclude.jsonl"), JSON.stringify(record("2026-01-03T12:00:00Z", "exclude", 90000, 1, 0, 0, 999)));
    await call("stats-webui", "all");
    const p = payloads[0];
    assert.equal(p.totals.total, 1170);
    assert.equal(p.totals.cost, 4);
    assert.equal(p.totals.messages, 3);
    assert.equal(p.totals.unpricedMessages, 1);
    assert.equal(p.costInfo.status, "partial");
    assert.equal(p.summary.promptSideTokens, 1100);
    assert.equal(p.summary.cachedInputShare, 450/1100*100);
    assert.deepEqual(p.daily.map(x=>x.day), ["2026-01-02", "2026-01-03"]);
    assert.equal(p.models.find(x=>x.model==="fixture/a").cost, 1.25);
    assert.match(p.lines.expensiveSessions.join("\n"), /two.*unavailable/);
    assert.doesNotMatch(JSON.stringify(p), /exclude/);
  } finally { await rm(other, { recursive: true, force: true }); }
}));

test("current-branch calibration excludes abandoned usage, images, custom starts and implausible ratios", async () => fixture(async ({ call, setBranch, user, assistant, entries, notices }) => {
  setBranch([user("hello"), assistant]);
  await call("calibrate", "current");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].data.actualInitialInputTokens, 850);
  for (const rows of [
    [user([{type:"image",data:"fixture"}]), assistant],
    [{type:"custom_message",customType:"fixture"}, user("hello"), assistant],
    [user("no active assistant")],
    [user("hello"), {...assistant, message:{...assistant.message,usage:{input:90000000}}}],
  ]) {
    entries.length=0; setBranch(rows); await call("calibrate", "current"); assert.equal(entries.length,0);
    assert.match(notices.at(-1),/Calibration failed/);
  }
}));

test("session switches, branches and model refresh reject pending calibration from a different context", async () => {
  for (const transition of ["session_switch", "session_branch", "session_tree", "session_shutdown", "model"]) await fixture(async ({ emit, ctx, entries, assistant, changeModel }) => {
    await emit("before_agent_start", {prompt:"hello",systemPrompt:[],images:[]});
    if (transition === "model") changeModel(); else await emit(transition);
    await emit("message_end", {message:assistant.message});
    assert.equal(entries.length,0,transition);
    assert.ok(ctx.getSystemPrompt());
  });
});

test("images and native revive starts never train automatic calibration", async () => {
  for (const fields of [{images:[{type:"image"}]},{reason:"revive"}]) await fixture(async ({emit, entries, assistant}) => {
    await emit("before_agent_start", {prompt:"hello",systemPrompt:[],...fields});
    await emit("message_end", {message:assistant.message});
    assert.equal(entries.length,0);
  });
});

test("late asynchronous snapshots cannot publish into the next session", async () => {
  let release;
  const wait = new Promise(resolve=>{release=resolve;});
  await fixture(async ({call,emit,payloads,changeSession}) => {
    const pending=call("stats-webui","all");
    changeSession(); await emit("session_switch"); release(); await pending;
    assert.deepEqual(payloads,[]);
  },{snapshotWait:wait});
});


test("native callable tool schemas retain real parameter definitions in estimates", () => {
  const parameters = () => {};
  parameters.toJsonSchema = () => ({ type: "object", properties: { path: { type: "string" } }, required: ["path"] });
  const actual = statsToolInfo({ name: "read", description: "Read", parameters });
  assert.deepEqual(JSON.parse(JSON.stringify(actual)).parameters, { type: "object", properties: { path: { type: "string" } }, required: ["path"] });
  const legacy = { type: "object", properties: {} };
  assert.equal(statsToolInfo({ name: "legacy", parameters: legacy }).parameters, legacy);
});
