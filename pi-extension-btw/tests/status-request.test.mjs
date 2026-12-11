import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@earendil-works/pi-coding-agent") {
      return {
        shortCircuit: true,
        url: "data:text/javascript," + encodeURIComponent(`
          export function buildSessionContext(entries) { return { messages: entries }; }
          export function convertToLlm(messages) { return messages; }
        `),
      };
    }
    if (specifier === "@firstpick/pi-utils") {
      return {
        shortCircuit: true,
        url: "data:text/javascript," + encodeURIComponent(`
          export function truncate(text, max) {
            const value = String(text ?? "");
            return value.length > max ? value.slice(0, max) : value;
          }
        `),
      };
    }
    return next(specifier, context);
  },
});

const { registerBtw } = await import("../core.ts");

function makeAssistantMessage(text) {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    api: "test",
    provider: "test",
    model: "test-model",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "stop",
    timestamp: Date.now(),
  };
}

function makeStream(replyOrFn) {
  return (_model, request, options) => {
    const resultPromise = Promise.resolve().then(() =>
      typeof replyOrFn === "function" ? replyOrFn(request, options) : replyOrFn,
    );
    return {
      async *[Symbol.asyncIterator]() {
        const text = await resultPromise;
        if (options?.signal?.aborted) {
          const err = new Error("Aborted");
          err.name = "AbortError";
          throw err;
        }
        yield { type: "text_delta", delta: text };
      },
      async result() {
        const text = await resultPromise;
        return makeAssistantMessage(text);
      },
    };
  };
}

function createHarness(streamHandler, { mode = "print", entries = [] } = {}) {
  const commands = new Map();
  const events = new Map();
  const widgets = new Map();
  const notifications = [];
  const overlays = [];
  const requests = [];
  const signals = [];

  const pi = {
    on(name, handler) {
      events.set(name, [...(events.get(name) ?? []), handler]);
    },
    registerCommand(name, command) {
      commands.set(name, command);
    },
    sendMessage() {},
  };

  const runtime = {
    names: { question: "btw", status: "btw-status", transfer: "btw-transfer" },
    systemPrompt: (original, suffix) => `${original}${suffix}`,
    overlayOptions: {},
    stream(model, request, options) {
      requests.push(request);
      signals.push(options?.signal);
      return makeStream(streamHandler)(model, request, options);
    },
    createOverlay(_theme, title, question, model, done) {
      const updates = [];
      const record = { title, question, model, updates, done };
      overlays.push(record);
      return {
        view: {},
        update(status, answer, error) {
          updates.push({ status, answer, error });
        },
        setRequestRender() {},
      };
    },
  };

  registerBtw(pi, runtime);

  let currentEntries = entries;
  const ctx = {
    mode,
    hasUI: true,
    model: { provider: "test", id: "model" },
    isIdle: () => true,
    getSystemPrompt: () => "base prompt",
    modelRegistry: {
      getApiKeyAndHeaders: async () => ({ ok: true, apiKey: "fixture-key", headers: {} }),
    },
    sessionManager: {
      getEntries: () => currentEntries,
      getLeafId: () => "leaf-1",
      getSessionId: () => "session-1",
    },
    ui: {
      theme: {},
      setStatus() {},
      setWidget(key, lines) {
        widgets.set(key, lines);
      },
      notify(message, level) {
        notifications.push({ message, level });
      },
      custom(factory) {
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        factory({}, {}, {}, (result) => resolve(result));
        return promise;
      },
    },
  };

  return {
    commands,
    ctx,
    widgets,
    notifications,
    overlays,
    requests,
    signals,
    setEntries(next) {
      currentEntries = next;
    },
    async emit(name, event = {}) {
      for (const handler of events.get(name) ?? []) await handler(event, ctx);
    },
  };
}

test("/btw-status sends a fixed evidence-bounded status prompt with fresh isolated threads", async () => {
  let turn = 0;
  const h = createHarness(
    () => (++turn === 1 ? "first status answer" : "second status answer"),
    { entries: [{ role: "user", content: "transcript from first invocation" }] },
  );

  await h.commands.get("btw-status").handler("ignored user args", h.ctx);
  h.setEntries([{ role: "user", content: "updated transcript from second invocation" }]);
  await h.commands.get("btw-status").handler("", h.ctx);

  assert.equal(h.requests.length, 2);
  const firstPrompt = h.requests[0].messages[0].content[0].text;
  const secondPrompt = h.requests[1].messages[0].content[0].text;

  assert.match(firstPrompt, /current goal/i);
  assert.match(firstPrompt, /completed work/i);
  assert.match(firstPrompt, /active work/i);
  assert.match(firstPrompt, /remaining todos and the next step/i);
  assert.match(firstPrompt, /blockers and uncertainty/i);
  assert.match(firstPrompt, /only evidence in the transcript/i);
  assert.match(firstPrompt, /do not invent/i);
  assert.match(firstPrompt, /missing or uncertain/i);
  assert.match(firstPrompt, /transcript from first invocation/);
  assert.doesNotMatch(firstPrompt, /ignored user args/);

  assert.equal(h.requests[1].messages.length, 1, "each /btw-status call must start a fresh side thread");
  assert.match(secondPrompt, /updated transcript from second invocation/);
  assert.doesNotMatch(secondPrompt, /first status answer|transcript from first invocation/);
});

test("/btw retains the persistent session side thread across consecutive questions", async () => {
  let turn = 0;
  const h = createHarness(
    () => (++turn === 1 ? "first side answer" : "second side answer"),
    { entries: [{ role: "user", content: "main transcript" }] },
  );

  await h.commands.get("btw").handler("first side question", h.ctx);
  await h.commands.get("btw").handler("follow-up side question", h.ctx);

  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[0].messages.length, 1);
  assert.equal(h.requests[1].messages.length, 3, "/btw should carry the previous Q&A turn forward");
  assert.match(h.requests[1].messages[1].content[0].text, /first side answer/);
  assert.match(h.requests[1].messages[2].content[0].text, /follow-up side question/);
});

test("/btw-status cancels in-flight status threads on session_shutdown and clears settled ones", async () => {
  let releaseFirst;
  let releaseSecond;
  let enteredFirst;
  let enteredSecond;
  const firstEntered = new Promise((r) => { enteredFirst = r; });
  const secondEntered = new Promise((r) => { enteredSecond = r; });
  let call = 0;
  const h = createHarness(() => {
    call += 1;
    if (call === 1) {
      enteredFirst();
      return new Promise((resolve) => { releaseFirst = () => resolve("settled answer"); });
    }
    enteredSecond();
    return new Promise((resolve) => { releaseSecond = () => resolve("late answer"); });
  }, { mode: "print" });

  const settledRun = h.commands.get("btw-status").handler("", h.ctx);
  await firstEntered;
  releaseFirst();
  await settledRun;
  assert.equal(h.signals[0].aborted, false, "completed status thread should settle normally");

  const inflightRun = h.commands.get("btw-status").handler("", h.ctx);
  await secondEntered;
  assert.equal(h.signals[1].aborted, false);
  await h.emit("session_shutdown");
  assert.equal(h.signals[1].aborted, true, "session_shutdown must abort in-flight /btw-status requests");
  assert.equal(h.signals[0].aborted, false, "already-settled status threads must be removed from tracking");
  releaseSecond();
  await inflightRun;
});

test("/btw-status uses status-specific overlay, WebUI display, and error presentation", async () => {
  const rpc = createHarness(() => "status snapshot body", { mode: "rpc" });
  await rpc.commands.get("btw-status").handler("", rpc.ctx);
  for (let i = 0; i < 50; i += 1) {
    const raw = rpc.widgets.get("btw:output")?.[0];
    if (raw && JSON.parse(raw.replace(/^BTW_WEBUI_PAYLOAD /, "")).status === "done") break;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const outputWidget = rpc.widgets.get("btw:output");
  const footerWidget = rpc.widgets.get("btw:footer");
  assert.ok(outputWidget && footerWidget, "RPC mode should publish btw output and footer widgets");
  const payload = JSON.parse(outputWidget[0].replace(/^BTW_WEBUI_PAYLOAD /, ""));
  assert.equal(payload.question, "Current session, goal, and todo status");
  assert.equal(payload.status, "done");
  assert.match(footerWidget[1], /^Fresh session snapshot/);

  const tui = createHarness(() => "tui snapshot", { mode: "tui" });
  const tuiRun = tui.commands.get("btw-status").handler("", tui.ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(tui.overlays.length, 1);
  assert.equal(tui.overlays[0].title, "/btw session status");
  assert.equal(tui.overlays[0].question, "Current session, goal, and todo status");
  tui.overlays[0].done("dismiss");
  await tuiRun;

  const failing = createHarness(() => {
    throw new Error("provider down");
  }, { mode: "print" });
  await failing.commands.get("btw-status").handler("", failing.ctx);
  assert.ok(
    failing.notifications.some((n) => n.level === "error" && /\/btw-status failed: provider down/.test(n.message)),
    "failed /btw-status should include its status-specific error prefix",
  );
});
