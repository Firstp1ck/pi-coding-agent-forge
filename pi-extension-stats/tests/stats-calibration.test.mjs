import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createStatsExtension } from "../stats.ts";

const probe = "Calibration probe: reply with exactly `calibration-ok` and no other text.";
const metadata = [
  { type: "model_change", provider: "fixture", modelId: "selected" },
  { type: "thinking_level_change", thinkingLevel: "high" },
  { type: "session_info", name: "Untouched conversation" },
  { type: "custom", customType: "fixture-state", data: {} },
];

async function fixture(run, { native = false, branch = [], idle = true, cancelled = false, sendError } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "stats-calibration-"));
  const commands = new Map(), events = new Map();
  const probes = [], isolated = [], entries = [], notices = [];
  const selectedModel = { provider: "fixture", id: "selected" };
  const ctx = {
    model: selectedModel,
    thinkingLevel: "high",
    isIdle: () => idle,
    getSystemPrompt: () => "Fixture system instructions. ".repeat(100),
    sessionManager: {
      getBranch: () => branch,
      getEntries: () => [...branch, { type: "message", message: { role: "user", content: "Abandoned branch" } }],
      getSessionId: () => "original-session",
      getSessionFile: () => undefined,
      getSessionDir: () => dir,
    },
    ui: { notify: (message, level) => notices.push({ message, level }) },
    newSession: async (options) => {
      isolated.push("pi");
      if (!cancelled) await options.withSession({
        sendUserMessage: async (prompt) => probes.push({ prompt, session: "replacement", model: "default" }),
      });
      return { cancelled };
    },
  };
  const pi = {
    on: (name, handler) => events.set(name, handler),
    registerCommand: (name, definition) => commands.set(name, definition),
    getActiveTools: () => [],
    getAllTools: () => [],
    appendEntry: (type, data) => entries.push({ type, data }),
    sendUserMessage: (prompt) => {
      if (sendError) throw sendError;
      probes.push({ prompt, session: ctx.sessionManager.getSessionId(), model: ctx.model, thinking: ctx.thinkingLevel });
    },
  };
  createStatsExtension(pi, {
    native,
    registerLifecycle: () => {},
    buildSessionContext: () => { throw Error("Unexpected context rebuild"); },
    formatSkillsForPrompt: () => "",
    snapshot: async () => { throw Error("Unexpected prompt export"); },
    ...(native ? { startCalibration: async (_ctx, prompt) => isolated.push({ host: "omp", prompt }) } : {}),
  });
  const call = (args = "") => commands.get("calibrate").handler(args, ctx);
  const emit = (name, event) => events.get(name)?.(event, ctx);
  try {
    await run({ call, emit, ctx, selectedModel, probes, isolated, entries, notices });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

for (const native of [false, true]) {
  const host = native ? "OMP" : "Pi";
  for (const branch of [[], metadata]) {
    test(`${host}: calibration reuses ${branch.length ? "metadata-only" : "empty"} branch with its selected model`, async () => {
      await fixture(async ({ call, ctx, selectedModel, probes, isolated, notices }) => {
        const manager = ctx.sessionManager;
        await call();
        assert.deepEqual(isolated, []);
        assert.deepEqual(probes, [{ prompt: probe, session: "original-session", model: selectedModel, thinking: "high" }]);
        assert.equal(ctx.sessionManager, manager);
        assert.equal(ctx.model, selectedModel);
        assert.match(notices.at(-1).message, /current session/);
      }, { native, branch });
    });
  }

  for (const entry of [
    { type: "message", message: { role: "user", content: "Already sent, no response yet" } },
    { type: "message", message: { role: "assistant", content: [], stopReason: "error" } },
    { type: "message", message: { role: "bashExecution", output: "Existing context" } },
    { type: "custom_message", customType: "fixture", content: "Existing instructions" },
    { type: "compaction", summary: "Existing conversation" },
    { type: "branch_summary", summary: "Existing branch context" },
  ]) {
    test(`${host}: existing ${entry.type}/${entry.message?.role ?? "summary"} keeps isolated calibration`, async () => {
      await fixture(async ({ call, probes, isolated }) => {
        await call();
        if (native) {
          assert.deepEqual(isolated, [{ host: "omp", prompt: probe }]);
          assert.deepEqual(probes, []);
        } else {
          assert.deepEqual(isolated, ["pi"]);
          assert.deepEqual(probes, [{ prompt: probe, session: "replacement", model: "default" }]);
        }
      }, { native, branch: [...metadata, entry] });
    });
  }

  test(`${host}: busy calibration neither sends nor switches`, async () => {
    await fixture(async ({ call, probes, isolated, notices }) => {
      await call();
      assert.deepEqual(probes, []);
      assert.deepEqual(isolated, []);
      assert.match(notices.at(-1).message, /idle agent/);
    }, { native, idle: false });
  });

  test(`${host}: current/here never sends a probe on an unused branch`, async () => {
    await fixture(async ({ call, probes, isolated, notices }) => {
      for (const mode of ["current", "here"]) {
        await call(mode);
        assert.match(notices.at(-1).message, /Calibration failed/);
      }
      assert.deepEqual(probes, []);
      assert.deepEqual(isolated, []);
    }, { native });
  });

  test(`${host}: a failed in-place probe does not fall back to a replacement session`, async () => {
    const sendError = new Error("Probe rejected");
    await fixture(async ({ call, probes, isolated, ctx, selectedModel }) => {
      await assert.rejects(call(), (error) => error === sendError);
      assert.deepEqual(probes, []);
      assert.deepEqual(isolated, []);
      assert.equal(ctx.model, selectedModel);
    }, { native, sendError });
  });
}

test("Pi: cancelled isolated calibration sends no probe", async () => {
  await fixture(async ({ call, probes }) => {
    await call();
    assert.deepEqual(probes, []);
  }, { branch: [{ type: "message", message: { role: "user", content: "Existing conversation" } }], cancelled: true });
});

test("Pi: an in-place probe still records first-response calibration for the selected model", async () => {
  await fixture(async ({ call, emit, ctx, selectedModel, probes, isolated, entries }) => {
    await call();
    assert.deepEqual(isolated, []);
    assert.equal(probes.length, 1);
    assert.equal(probes[0].session, "original-session");
    await emit("before_agent_start", { messageType: "user", prompt: probes[0].prompt, images: [], systemPrompt: ctx.getSystemPrompt() });
    await emit("agent_start", {});
    await emit("message_end", { message: {
      role: "assistant", provider: selectedModel.provider, model: selectedModel.id,
      usage: { input: 700, cacheRead: 100, cacheWrite: 50, output: 1 },
    } });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].data.provider, selectedModel.provider);
    assert.equal(entries[0].data.model, selectedModel.id);
    assert.equal(entries[0].data.actualInitialInputTokens, 850);
  });
});
