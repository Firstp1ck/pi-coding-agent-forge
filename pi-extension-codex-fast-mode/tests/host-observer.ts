import assert from "node:assert/strict";
import { writeFileSync, renameSync, existsSync, readFileSync } from "node:fs";
import extension from "./target/index.ts";

// This fixture observes the real provider hook in a disposable host.
// Synthetic responses come only from the loopback server.
export default function observer(pi) {
  const records = existsSync(process.env.FAST_RESULT)
    ? JSON.parse(readFileSync(process.env.FAST_RESULT, "utf8"))
    : { commands: [], lifecycle: [], requests: [], assertions: [] };
  let status;
  let originalSession;
  let anchor;
  let treeTarget;
  let lastRequest;
  const save = () => {
    writeFileSync(process.env.FAST_RESULT + ".tmp", JSON.stringify(records, null, 2));
    renameSync(process.env.FAST_RESULT + ".tmp", process.env.FAST_RESULT);
  };
  const snapshot = ctx => ctx.sessionManager.getBranch().filter(e => e.type === "custom" && e.customType === "codex-fast-mode");
  const uiContext = ctx => {
    const wrapped = Object.create(ctx);
    Object.defineProperty(wrapped, "ui", { value: { ...ctx.ui, setStatus: (key, value) => {
      if (key === "codex-fast-mode") status = value;
      ctx.ui.setStatus(key, value);
    } } });
    return wrapped;
  };
  const api = new Proxy(pi, { get(target, key) {
    if (key === "on") return (name, handler) => target.on(name, async (event, ctx) => {
      if (name !== "before_provider_request") return handler(event, uiContext(ctx));
      const raw = structuredClone(event.payload);
      const input = Object.freeze({ ...event.payload, service_tier: "fixture-existing", fixture_keep: Object.freeze({ value: 42 }) });
      const before = structuredClone(input);
      const replacement = await handler({ ...event, payload: input }, ctx);
      assert.deepEqual(input, before, "extension mutated provider input");
      const after = replacement ?? input;
      assert.equal(after.fixture_keep, input.fixture_keep);
      const expected = status === "on" && ctx.model.provider === "openai-codex" && ctx.model.api === "openai-codex-responses"
        ? "priority" : status === "ultrafast" && ctx.model.provider === "openai-codex" && ctx.model.api === "openai-codex-responses" && ctx.model.id === "gpt-6-astra" && input.model === "gpt-6-astra"
        ? "ultrafast" : "fixture-existing";
      assert.deepEqual(after, { ...before, service_tier: expected });
      assert.equal(replacement === undefined, expected === "fixture-existing");
      lastRequest = { model: { provider: ctx.model.provider, api: ctx.model.api, id: ctx.model.id }, status, raw, before, after, replaced: replacement !== undefined };
      records.requests.push(lastRequest);
      save();
      return after;
    });
    if (key === "registerCommand") return (name, command) => target.registerCommand(name, { ...command, handler: async (args, ctx) => {
      const before = structuredClone(snapshot(ctx));
      const idle = ctx.isIdle();
      await command.handler(args, uiContext(ctx));
      const after = structuredClone(snapshot(ctx));
      records.commands.push({ name, args, idle, before, after, status });
      save();
    } });
    return target[key];
  } });
  if (!process.env.FAST_LINKED) extension(api);
  // The next actual hook sees the host's effective replacement before local transport.
  pi.on("before_provider_request", async (event, ctx) => {
    assert.deepEqual(event.payload, lastRequest.after);
    lastRequest.hostReplacementObserved = true;
    save();
    ctx.ui.notify("PAYLOAD_BOUNDARY_OBSERVED", "info");
  });
  for (const name of ["session_start", "session_switch", "session_branch", "session_tree"]) {
    pi.on(name, (event, ctx) => {
      records.lifecycle.push({ event, mode: ctx.mode, hasUI: ctx.hasUI, types: ctx.sessionManager.getEntries().map(e => e.type), status, entries: snapshot(ctx), session: ctx.sessionManager.getSessionFile() });
      save();
      if (name === "session_start") ctx.ui.notify("FAST_FIXTURE_READY", "info");
    });
  }
  pi.on("agent_end", (_event, ctx) => {
    records.agentEnds = (records.agentEnds ?? 0) + 1;
    save();
    ctx.ui.notify("FIXTURE_AGENT_END", "info");
  });
  pi.registerCommand("fixture", { handler: async (args, ctx) => {
    try {
      const [action, expected] = args.split(" ");
      if (action === "assert") {
        assert.equal(status, expected);
        records.assertions.push({ action, expected, status, entries: snapshot(ctx) });
      } else if (action === "model") {
        const provider = expected === "api" ? "openai" : "openai-codex";
        const id = expected === "astra" || expected === "api" ? "gpt-6-astra" : "fixture-other";
        assert.equal(await pi.setModel(ctx.modelRegistry.find(provider, id)), true);
      } else if (action === "mark") {
        originalSession = ctx.sessionManager.getSessionFile();
        anchor = ctx.sessionManager.getBranch().find(e => e.type === "message" && e.message.role === "user").id;
        treeTarget = ctx.sessionManager.getLeafId();
        writeFileSync(process.env.FAST_RESULT + ".bookmark", JSON.stringify({ originalSession, anchor, treeTarget }));
      } else if (action === "new") {
        assert.equal((await ctx.newSession()).cancelled, false);
        return;
      } else if (action === "switch") {
        const saved = JSON.parse(readFileSync(process.env.FAST_RESULT + ".bookmark", "utf8"));
        assert.equal((await ctx.switchSession(saved.originalSession)).cancelled, false);
        return;
      } else if (action === "branch") {
        const saved = JSON.parse(readFileSync(process.env.FAST_RESULT + ".bookmark", "utf8"));
        assert.equal((await (ctx.branch ? ctx.branch(saved.anchor) : ctx.fork(saved.anchor))).cancelled, false);
        return;
      } else if (action === "rewind") {
        const saved = JSON.parse(readFileSync(process.env.FAST_RESULT + ".bookmark", "utf8"));
        assert.equal((await ctx.navigateTree(saved.treeTarget, { summarize: false })).cancelled, false);
        return;
      } else if (action === "legacy") {
        pi.appendEntry("codex-fast-mode", { enabled: expected === "true" });
      } else if (action === "persist") {
        records.entries = ctx.sessionManager.getEntries();
        records.session = ctx.sessionManager.getSessionFile();
      } else if (action === "exit") {
        save();
        ctx.shutdown();
        return;
      } else throw new Error("Unknown fixture action " + action);
      save();
      ctx.ui.notify("FIXTURE_OK " + args, "info");
    } catch (error) {
      records.error = String(error);
      save();
      ctx.ui.notify("FIXTURE_FAILED " + String(error), "error");
    }
  } });
}
