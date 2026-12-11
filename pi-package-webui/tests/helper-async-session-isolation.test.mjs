import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  activeCommandSession,
  installActiveCommandSessionCapture,
  installRpcUserBashSupport,
} from "../lib/helper/pi-session-shims.mjs";
import registerHelper from "../lib/webui-helper-core.mjs";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createFakePi() {
  const commands = new Map();
  const handlers = new Map();
  return {
    commands,
    handlers,
    pi: {
      events: { on: () => () => {}, emit() {} },
      on(name, handler) {
        handlers.set(name, [...(handlers.get(name) || []), handler]);
      },
      registerCommand(name, command) {
        commands.set(name, command);
      },
      registerTool() {},
      getAllTools: () => [],
      getActiveTools: () => [],
      setActiveTools() {},
      appendEntry() {},
      sendMessage() {},
      getCommands: () => [],
    },
  };
}

await test("interleaved async _tryExecuteExtensionCommand calls observe only their own session", async () => {
  const gateA1 = deferred();
  const gateB = deferred();
  const gateA2 = deferred();
  const observations = [];

  class FakeAgentSession {
    constructor(id) {
      this.id = id;
    }

    async _tryExecuteExtensionCommand(label) {
      observations.push(`${label}:start:${activeCommandSession()?.id}`);
      if (label === "A") {
        await gateA1.promise;
        observations.push(`${label}:mid:${activeCommandSession()?.id}`);
        await gateA2.promise;
        observations.push(`${label}:end:${activeCommandSession()?.id}`);
        return activeCommandSession();
      }
      await gateB.promise;
      observations.push(`${label}:end:${activeCommandSession()?.id}`);
      return activeCommandSession();
    }
  }

  assert.equal(installActiveCommandSessionCapture(FakeAgentSession), true);
  assert.equal(activeCommandSession(), undefined, "no session should be active before commands run");

  const sessionA = new FakeAgentSession("session-A");
  const sessionB = new FakeAgentSession("session-B");

  const runA = sessionA._tryExecuteExtensionCommand("A");
  assert.equal(activeCommandSession(), undefined, "outer context must not retain session A while suspended");

  const runB = sessionB._tryExecuteExtensionCommand("B");
  assert.equal(activeCommandSession(), undefined, "outer context must not retain session B while suspended");

  // Resume A while B is still suspended (old globalThis swap would leak B into A).
  gateA1.resolve();
  await new Promise((resolve) => setImmediate(resolve));

  // Finish A completely while B is still suspended (old globalThis swap would clobber B to undefined).
  gateA2.resolve();
  assert.equal(await runA, sessionA, "session A must observe itself while B is suspended");
  assert.equal(activeCommandSession(), undefined, "completing A must leave outer context clean");

  // Resume B after A has already exited; B must still observe session B.
  gateB.resolve();
  assert.equal(await runB, sessionB, "session B must still observe itself after A finished");
  assert.equal(activeCommandSession(), undefined, "outer context must be clean after all commands settle");

  assert.deepEqual(observations, [
    "A:start:session-A",
    "B:start:session-B",
    "A:mid:session-A",
    "A:end:session-A",
    "B:end:session-B",
  ]);
});

await test("concurrent helper queue-remove commands mutate only their owning session", async () => {
  const gateA = deferred();
  const gateB = deferred();

  class QueueAgentSession {
    constructor(id, followUps) {
      this.id = id;
      this._steeringMessages = [];
      this._followUpMessages = [...followUps];
      this.agent = {
        steeringQueue: { messages: [] },
        followUpQueue: { messages: followUps.map((text) => ({ content: text })) },
      };
      this.queueUpdates = 0;
    }

    _emitQueueUpdate() {
      this.queueUpdates += 1;
    }

    async _tryExecuteExtensionCommand(commandHandler, args, ctx, gate) {
      await gate.promise;
      return commandHandler(args, ctx);
    }

    async executeBash() {
      return { exitCode: 0, output: "" };
    }
  }

  const { pi, commands } = createFakePi();
  registerHelper(pi, { AgentSession: QueueAgentSession });
  const helperHandler = commands.get("webui-helper").handler;

  const noticesA = [];
  const noticesB = [];
  const ctxA = { mode: "rpc", ui: { notify: (msg) => noticesA.push(msg), setStatus() {} } };
  const ctxB = { mode: "rpc", ui: { notify: (msg) => noticesB.push(msg), setStatus() {} } };

  const sessionA = new QueueAgentSession("A", ["alpha-0", "alpha-1"]);
  const sessionB = new QueueAgentSession("B", ["beta-0", "beta-1"]);

  const taskA = sessionA._tryExecuteExtensionCommand(
    helperHandler,
    JSON.stringify({ requestId: "req-a", action: "queue-remove", payload: { kind: "followUp", index: 0, message: "alpha-0" } }),
    ctxA,
    gateA,
  );
  const taskB = sessionB._tryExecuteExtensionCommand(
    helperHandler,
    JSON.stringify({ requestId: "req-b", action: "queue-remove", payload: { kind: "followUp", index: 1, message: "beta-1" } }),
    ctxB,
    gateB,
  );

  // Settle B first, then A.
  gateB.resolve();
  await taskB;
  gateA.resolve();
  await taskA;

  const responseA = JSON.parse(noticesA.at(-1).slice("__PI_WEBUI_HELPER_RESPONSE__:".length));
  const responseB = JSON.parse(noticesB.at(-1).slice("__PI_WEBUI_HELPER_RESPONSE__:".length));
  assert.equal(responseA.ok, true, responseA.error);
  assert.equal(responseB.ok, true, responseB.error);
  assert.equal(responseA.data.removed, true);
  assert.equal(responseB.data.removed, true);
  assert.deepEqual(sessionA._followUpMessages, ["alpha-1"]);
  assert.deepEqual(sessionB._followUpMessages, ["beta-0"]);
  assert.equal(sessionA.queueUpdates, 1);
  assert.equal(sessionB.queueUpdates, 1);
});

await test("rejecting async command does not leak or corrupt sibling command session", async () => {
  const siblingGate = deferred();
  class RejectingSession {
    constructor(id) { this.id = id; }
    async _tryExecuteExtensionCommand(shouldReject) {
      if (shouldReject) {
        await Promise.resolve();
        throw new Error(`boom:${activeCommandSession()?.id}`);
      }
      await siblingGate.promise;
      return activeCommandSession()?.id;
    }
  }
  installActiveCommandSessionCapture(RejectingSession);
  const s1 = new RejectingSession("failing");
  const s2 = new RejectingSession("survivor");
  const p2 = s2._tryExecuteExtensionCommand(false);
  await assert.rejects(() => s1._tryExecuteExtensionCommand(true), /boom:failing/);
  assert.equal(activeCommandSession(), undefined);
  siblingGate.resolve();
  assert.equal(await p2, "survivor");
  assert.equal(activeCommandSession(), undefined);
});

await test("duplicate module evaluation shares one AsyncLocalStorage instance", async () => {
  const duplicateShims = await import("../lib/helper/pi-session-shims.mjs?duplicate-eval=1");
  class SharedSession {
    async _tryExecuteExtensionCommand() {
      await Promise.resolve();
      return {
        primary: activeCommandSession(),
        duplicate: duplicateShims.activeCommandSession(),
      };
    }
  }
  installActiveCommandSessionCapture(SharedSession);
  const instance = new SharedSession();
  const observed = await instance._tryExecuteExtensionCommand();
  assert.equal(observed.primary, instance);
  assert.equal(observed.duplicate, instance);
});

await test("missing _tryExecuteExtensionCommand and executeBash emit once-per-method structured diagnostics", async () => {
  class EmptyAgentSession {}
  const diagnostics = [];
  const onDiagnostic = (entry) => diagnostics.push(entry);

  assert.equal(installActiveCommandSessionCapture(EmptyAgentSession, { onDiagnostic }), false);
  assert.equal(installActiveCommandSessionCapture(EmptyAgentSession, { onDiagnostic }), false);
  assert.equal(installRpcUserBashSupport(EmptyAgentSession, { onDiagnostic }), false);
  assert.equal(installRpcUserBashSupport(EmptyAgentSession, { onDiagnostic }), false);

  assert.equal(diagnostics.length, 2, "warnings should emit once per missing method per prototype");
  assert.deepEqual(diagnostics.map((entry) => ({
    code: entry.code,
    shim: entry.shim,
    method: entry.method,
  })), [
    { code: "pi-session-shim-missing-method", shim: "activeCommandSessionCapture", method: "_tryExecuteExtensionCommand" },
    { code: "pi-session-shim-missing-method", shim: "rpcUserBashSupport", method: "executeBash" },
  ]);
  for (const entry of diagnostics) {
    assert.match(entry.message, new RegExp(entry.method));
  }

  // Default reporter falls back to console.warn when onDiagnostic is omitted.
  class DefaultWarnSession {}
  const originalWarn = console.warn;
  const warnCalls = [];
  console.warn = (...args) => warnCalls.push(args);
  try {
    assert.equal(installActiveCommandSessionCapture(DefaultWarnSession), false);
    assert.equal(installRpcUserBashSupport(DefaultWarnSession), false);
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(warnCalls.length, 2);
  assert.equal(warnCalls[0][1]?.method, "_tryExecuteExtensionCommand");
  assert.equal(warnCalls[1][1]?.method, "executeBash");

  // Negative control: omitted AgentSession (e.g. OMP or partial runtime) emits no diagnostic.
  const omittedDiagnostics = [];
  assert.equal(installActiveCommandSessionCapture(undefined, { onDiagnostic: (entry) => omittedDiagnostics.push(entry) }), false);
  assert.equal(installRpcUserBashSupport(undefined, { onDiagnostic: (entry) => omittedDiagnostics.push(entry) }), false);
  assert.equal(omittedDiagnostics.length, 0);
});

await test("installRpcUserBashSupport intercepts user_bash results, forwards operations, and preserves default execution", async () => {
  const originalCalls = [];
  class BashAgentSession {
    constructor(extensionRunner) {
      this.extensionRunner = extensionRunner;
      this._cwd = "/workspace/project";
      this.recorded = [];
    }
    recordBashResult(command, result, options) {
      this.recorded.push({ command, result, options });
    }
    async executeBash(command, onChunk, options) {
      originalCalls.push({ command, onChunk, options });
      return { output: `orig:${command}`, exitCode: 0 };
    }
  }

  assert.equal(installRpcUserBashSupport(BashAgentSession), true);

  // 1. Extension returns a direct result -> recordBashResult called, original executeBash skipped.
  const customResult = { output: "intercepted", exitCode: 0 };
  const emitted = [];
  const s1 = new BashAgentSession({
    hasHandlers: (type) => type === "user_bash",
    emitUserBash: async (event) => {
      emitted.push(event);
      return { result: customResult };
    },
  });
  assert.equal(await s1.executeBash("echo hi", null, { excludeFromContext: true }), customResult);
  assert.equal(originalCalls.length, 0);
  assert.equal(s1.recorded.length, 1);
  assert.deepEqual(s1.recorded[0], { command: "echo hi", result: customResult, options: { excludeFromContext: true } });
  assert.deepEqual(emitted[0], { type: "user_bash", command: "echo hi", excludeFromContext: true, cwd: "/workspace/project" });

  // 2. Extension returns custom operations -> forwarded to original executeBash.
  const customOps = { exec: () => {} };
  const s2 = new BashAgentSession({
    hasHandlers: (type) => type === "user_bash",
    emitUserBash: async () => ({ operations: customOps }),
  });
  const onChunk = () => {};
  const res2 = await s2.executeBash("pwd", onChunk, { timeout: 5 });
  assert.deepEqual(res2, { output: "orig:pwd", exitCode: 0 });
  assert.equal(originalCalls.length, 1);
  assert.equal(originalCalls[0].options.operations, customOps);
  assert.equal(originalCalls[0].options.timeout, 5);

  // 3. Negative control: no user_bash handler -> calls original without emitting user_bash.
  let emitCalled = false;
  const s3 = new BashAgentSession({
    hasHandlers: () => false,
    emitUserBash: async () => { emitCalled = true; },
  });
  const res3 = await s3.executeBash("ls", onChunk, { timeout: 10 });
  assert.deepEqual(res3, { output: "orig:ls", exitCode: 0 });
  assert.equal(emitCalled, false);
  assert.equal(originalCalls.length, 2);
});

async function collectStaticImports(entryRelativePath) {
  const visited = new Set();
  const externalSpecifiers = new Set();
  const importPattern = /(?:^|[\s;])(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/gm;

  async function walk(absPath) {
    const normalized = path.normalize(absPath);
    if (visited.has(normalized)) return;
    visited.add(normalized);
    const source = await readFile(normalized, "utf8");
    for (const match of source.matchAll(importPattern)) {
      const specifier = match[1];
      if (specifier.startsWith(".")) {
        await walk(path.resolve(path.dirname(normalized), specifier));
      } else {
        externalSpecifiers.add(specifier);
      }
    }
  }

  await walk(path.join(PACKAGE_ROOT, entryRelativePath));
  return { visited: [...visited], externalSpecifiers: [...externalSpecifiers] };
}

await test("OMP helper path and extracted host-neutral helper modules import zero @earendil-works/* packages", async () => {
  for (const entry of [
    "omp-webui-rpc-helper.mjs",
    "lib/helper/resource-sampling-policy.mjs",
    "lib/helper/pi-session-shims.mjs",
    "lib/helper/subagent-observer.mjs",
    "lib/webui-helper-core.mjs",
  ]) {
    const graph = await collectStaticImports(entry);
    const piImports = graph.externalSpecifiers.filter((specifier) => specifier.startsWith("@earendil-works/"));
    assert.deepEqual(piImports, [], `${entry} transitive import graph must contain zero @earendil-works/* imports`);
  }

  // Negative control: verify the static import walker detects Pi imports on the Pi entrypoint.
  const piEntryGraph = await collectStaticImports("webui-rpc-helper.mjs");
  assert.ok(
    piEntryGraph.externalSpecifiers.includes("@earendil-works/pi-coding-agent"),
    "import graph walker should detect @earendil-works/pi-coding-agent on webui-rpc-helper.mjs",
  );
});
