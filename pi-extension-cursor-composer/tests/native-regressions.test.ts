import assert from "node:assert/strict";
import test from "node:test";
import { cpSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

test("native workspace, lifecycle ownership, serialized booleans and command guide", () => {
  const source = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const directory = mkdtempSync(join(tmpdir(), "cursor-native-regressions-"));
  for (const name of ["core.ts", "omp.ts", "omp-context.ts", "context-shared.ts", "package.json", "TECHNICAL.md"]) {
    cpSync(join(source, name), join(directory, name));
  }
  mkdirSync(join(directory, "node_modules"));
  for (const name of ["typebox", "@firstpick"]) symlinkSync(join(source, "node_modules", name), join(directory, "node_modules", name));
  const module = (name: string, content: string) => {
    const target = join(directory, "node_modules", name);
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, "package.json"), JSON.stringify({ type: "module", exports: "./index.mjs" }));
    writeFileSync(join(target, "index.mjs"), content);
  };
  module("@oh-my-pi/pi-ai", `export { createAssistantMessageEventStream } from ${JSON.stringify(import.meta.resolve("@earendil-works/pi-ai"))};`);
  module("@oh-my-pi/pi-tui", "export const jsx = (type, props) => ({ type, props });");
  module("@oh-my-pi/pi-coding-agent", `import { truncateHead as piTruncate } from ${JSON.stringify(import.meta.resolve("@earendil-works/pi-coding-agent"))};
    export function truncateHead(...args) { const result = piTruncate(...args); if (!result.truncated) delete result.truncated; return result; }`);
  module("@cursor/sdk", `export const Agent = { async create(options) {
    const control = globalThis.controls.shift(); control.options = options;
    return { agentId: "synthetic", async send(prompt, { onDelta }) {
      control.delta = text => onDelta({ update: { type: "text-delta", text } });
      control.started();
      return { cancel() { control.cancelled = true; }, async *stream() { yield { type: "status", status: "RUNNING" }; },
        async wait() { return await control.result; } };
    }, async [Symbol.asyncDispose]() { control.disposed = true; } };
  } };`);
  writeFileSync(join(directory, "probe.mts"), `
import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import extension from "./omp.ts";
const commands = new Map(); const hooks = new Map(); const messages = []; let provider; let tool;
extension({ on(name, handler) { hooks.set(name, [...(hooks.get(name) ?? []), handler]); },
  registerCommand(name, value) { commands.set(name, value); }, registerProvider(_, value) { provider = value; },
  registerTool(value) { tool = value; }, registerMessageRenderer() {}, sendMessage(value) { messages.push(value); } });
globalThis.controls = [];
function control() {
  let started, finish, reject; const ready = new Promise(resolve => started = resolve);
  const result = new Promise((resolve, fail) => { finish = resolve; reject = fail; });
  const value = { started, ready, result, reject, finish(text = "complete") { finish({ status: "finished", requestId: "synthetic-id", result: text }); },
    fail(text) { finish({ status: "error", requestId: "synthetic-id", result: text }); } };
  globalThis.controls.push(value); return value;
}
const model = { id: "composer-2.5", api: "cursor-sdk", provider: "cursor-composer", cost: { input: 3, output: 15, cacheRead: 3, cacheWrite: 3 } };
const updates = []; const ctx = { cwd: process.cwd(), hasUI: true, ui: {
  confirm: async () => true, notify: (...args) => updates.push(["notice", ...args]), setStatus: (...args) => updates.push(["status", ...args]), setWidget: (...args) => updates.push(["widget", ...args]) } };
test("native provider uses the session workspace and its fallback key, or process cwd if absent", async () => {
  delete process.env.CURSOR_API_KEY;
  const subdir = join(process.cwd(), "subdir"); mkdirSync(subdir);
  writeFileSync(join(process.cwd(), ".env"), 'CURSOR_API_KEY="process-key"');
  writeFileSync(join(subdir, ".env"), 'CURSOR_API_KEY="session-key"');
  for (const [options, expected, key] of [[{ cwd: subdir }, subdir, "session-key"], [{}, process.cwd(), "process-key"]]) {
    delete process.env.CURSOR_API_KEY;
    const run = control(); const stream = provider.streamSimple(model, { systemPrompt: [], messages: [] }, options);
    await run.ready; run.finish(); const events = []; for await (const event of stream) events.push(event);
    assert.equal((await stream.result()).stopReason, "stop");
    assert.equal(run.options.local.cwd, expected); assert.equal(run.options.apiKey, key); assert.ok(run.disposed);
  }
});
test("cleared commands cannot publish or overwrite the next command's progress", async () => {
  process.env.CURSOR_API_KEY = "synthetic-key";
  const first = control(); const pending = commands.get("cursor-composer").handler("old command", ctx);
  await first.ready; await new Promise(resolve => setImmediate(resolve)); first.delta("OLD_COMMAND_OUTPUT_3891");
  for (const hook of hooks.get("session_clear")) hook({}, ctx);
  assert.ok(first.cancelled);
  const second = control(); const newer = commands.get("cursor-composer").handler("new command", ctx);
  await second.ready; await new Promise(resolve => setImmediate(resolve)); const count = updates.length;
  first.delta("LATE_OLD_DELTA"); first.finish("OLD_COMMAND_OUTPUT_3891"); await pending;
  assert.equal(updates.length, count, "stale deltas and finally must leave the new UI alone");
  assert.equal(messages.length, 0, "no result from the cleared command may be published"); assert.ok(first.disposed);
  second.finish("NEW_COMMAND_RESULT"); await newer;
  assert.equal(messages.length, 1); assert.match(messages[0].content, /NEW_COMMAND_RESULT/); assert.ok(second.disposed);
});
test("late SDK failures from cleared commands stay silent while current failures remain visible", async () => {
  for (const failure of ["result", "rejection"]) {
    const first = control(); const pending = commands.get("cursor-composer").handler("old error command", ctx);
    await first.ready; await new Promise(resolve => setImmediate(resolve));
    for (const hook of hooks.get("session_clear")) hook({}, ctx);
    const second = control(); const newer = commands.get("cursor-composer").handler("fresh command", ctx);
    await second.ready; second.finish("FRESH_COMMAND_FINISHED"); await newer;
    const updateCount = updates.length, messageCount = messages.length;
    if (failure === "result") first.fail("STALE_SDK_ERROR");
    else first.reject(new Error("STALE_SDK_REJECTION"));
    await assert.doesNotReject(pending, "the native host must not receive a stale command rejection");
    assert.equal(updates.length, updateCount); assert.equal(messages.length, messageCount);
    assert.ok(first.cancelled); assert.ok(first.disposed); assert.ok(second.disposed);
  }
  const current = control(); const pending = commands.get("cursor-composer").handler("current error command", ctx);
  await current.ready; current.fail("CURRENT_SDK_ERROR");
  await assert.rejects(pending, /Cursor Composer run failed.*synthetic-id.*CURRENT_SDK_ERROR/s);
  assert.ok(current.disposed);
  const noticeCount = updates.length;
  await commands.get("cursor-composer").handler("", { ...ctx, ui: { ...ctx.ui, editor: async () => undefined } });
  assert.equal(updates.length, noticeCount + 1);
  assert.deepEqual(updates.at(-1), ["notice", "Cursor Composer operation cancelled.", "warning"]);
});
test("native tool serialization retains false and true truncation booleans", async () => {
  for (const [text, expected] of [["short result", false], ["large output\\n".repeat(4000), true]]) {
    const run = control(); const pending = tool.execute("test", { prompt: "Explicit Cursor task" }, undefined, undefined, ctx);
    await run.ready; run.finish(text); const result = JSON.parse(JSON.stringify(await pending));
    assert.equal(result.details.truncated, expected); assert.ok(run.disposed);
  }
});
test("guide counts five slash commands and a distinct tool", () => {
  assert.equal(commands.size, 5); assert.equal(tool.name, "cursor_composer_agent");
  assert.match(readFileSync(new URL("./TECHNICAL.md", import.meta.url), "utf8"), /All five .*commands/);
});
`);
  const env = { ...process.env, CURSOR_COMPOSER_PROVIDER_HEARTBEAT_MS: "0" };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), "--test", "probe.mts"], {
    cwd: directory, env, encoding: "utf8", timeout: 20_000, maxBuffer: 1_000_000,
  });
  assert.equal(result.status, 0, `${result.error ?? ""}\n${result.stdout}\n${result.stderr}\nRetained fixture: ${directory}`);
  assert.match(result.stdout, /tests 5/);
});
