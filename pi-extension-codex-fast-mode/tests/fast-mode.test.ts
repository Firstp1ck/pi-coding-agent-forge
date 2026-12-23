import assert from "node:assert/strict";
import test, { after } from "node:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaults, updateSettings, loadSettings, type Settings } from "../settings.ts";
import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  registerFastMode,
  FAST_MODE_SERVICE_TIER,
  FAST_MODE_STATE_ENTRY_TYPE,
  FAST_MODE_STATUS_KEY,
  ULTRAFAST_MODE_MODEL_ID,
  ULTRAFAST_MODE_NOTICE,
  ULTRAFAST_MODE_SERVICE_TIER,
  fastModeArgumentCompletions,
  isFastModeEligibleModel,
  isUltrafastModeEligibleModel,
  isPlainObject,
  parseFastModeCommand,
  reconstructFastModeState,
  transformFastModeRequest,
} from "../index.ts";

type StatusUpdate = { key: string; value: string | undefined };
type Notification = { message: string; level: string };
type Handler = (event: any, ctx: any) => unknown;

function saveSettings(path: string, settings: Settings) {
  updateSettings(path, () => settings);
}

const scratch = mkdtempSync(join(tmpdir(), "speed-settings-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

function createHarness(options: { path?: string; surface?: string; settings?: Partial<Settings>; entries?: unknown[]; busy?: boolean; pending?: boolean } = {}) {
  const path = options.path ?? join(mkdtempSync(join(scratch, "user-")), "settings.json");
  if (options.settings) saveSettings(path, { ...defaults(), ...options.settings });
  const dialogs: string[][] = [];
  const confirmations: string[] = [];
  const answers: (string | undefined)[] = [];
  const approvals: boolean[] = [];
  const handlers = new Map<string, Handler>();
  const commands = new Map<string, any>();
  const entries = options.entries ?? [];
  const statusUpdates: StatusUpdate[] = [];
  const notifications: Notification[] = [];
  const appendCalls: Array<{ customType: string; data: unknown }> = [];
  let busy = options.busy ?? false;
  let pending = options.pending ?? false;

  const context = {
    mode: options.surface ?? "rpc", hasUI: options.surface !== "print",
    model: { provider: "openai-codex", api: "openai-codex-responses", id: ULTRAFAST_MODE_MODEL_ID },
    sessionManager: { getBranch: () => entries },
    isIdle: () => !busy,
    hasPendingMessages: () => pending,
    ui: {
      async select(_title: string, rows: string[]) {
        dialogs.push(rows);
        assert.ok(answers.length, "unexpected dialog");
        const choice = answers.shift();
        if (!choice) return;
        const row = rows.find(row => row.startsWith(choice));
        assert.ok(row, JSON.stringify({ choice, rows }));
        return row;
      },
      async confirm(title: string) {
        confirmations.push(title);
        return approvals.shift() ?? false;
      },
      setStatus(key: string, value: string | undefined) {
        statusUpdates.push({ key, value });
      },
      notify(message: string, level: string) {
        notifications.push({ message, level });
      },
    },
  } as unknown as ExtensionCommandContext;

  registerFastMode({
    on(event: string, handler: Handler) {
      handlers.set(event, handler);
    },
    registerCommand(name: string, command: unknown) {
      commands.set(name, command);
    },
    appendEntry(customType: string, data: unknown) {
      appendCalls.push({ customType, data });
      entries.push({ type: "custom", customType, data });
    },
  } as unknown as ExtensionAPI, path);

  return {
    path, dialogs, confirmations, answers, approvals,
    start: (reason = "startup") => handlers.get("session_start")!({ reason }, context),
    run: (args: string) => commands.get("fast-mode").handler(args, context),
    direct: (name: string, args = "") => commands.get("fast-mode-" + name).handler(args, context),
    request: (model = context.model?.id) => handlers.get("before_provider_request")!({ payload: { model } }, context) as any,
    appendCalls,
    commands,
    context,
    entries,
    handlers,
    notifications,
    setBusy(value: boolean) { busy = value; },
    setPending(value: boolean) { pending = value; },
    statusUpdates,
  };
}

test("plain-object guard excludes malformed payloads", () => {
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject(Object.create(null)), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(new Date()), false);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject("payload"), false);
});

test("provider eligibility is exact", () => {
  assert.equal(isFastModeEligibleModel({ provider: "openai-codex", api: "openai-codex-responses" }), true);
  assert.equal(isFastModeEligibleModel({ provider: "openai", api: "openai-codex-responses" }), false);
  assert.equal(isFastModeEligibleModel({ provider: "openai-codex", api: "openai-responses" }), false);
  assert.equal(isFastModeEligibleModel(undefined), false);
});

test("request transformer is isolated, non-mutating, and overwrites only service_tier", () => {
  const payload = { model: "gpt-5.6-codex", service_tier: "default", nested: { preserved: true } };
  const transformed = transformFastModeRequest(true, { provider: "openai-codex", api: "openai-codex-responses" }, payload);

  assert.deepEqual(transformed, {
    model: "gpt-5.6-codex",
    service_tier: FAST_MODE_SERVICE_TIER,
    nested: { preserved: true },
  });
  assert.notStrictEqual(transformed, payload);
  assert.strictEqual(transformed?.nested, payload.nested);
  assert.equal(payload.service_tier, "default");
  assert.equal(transformFastModeRequest(false, { provider: "openai-codex", api: "openai-codex-responses" }, payload), undefined);
  assert.equal(transformFastModeRequest(true, { provider: "openai", api: "openai-codex-responses" }, payload), undefined);
  assert.equal(transformFastModeRequest(true, { provider: "openai-codex", api: "openai-codex-responses" }, []), undefined);
});

test("branch reconstruction uses the latest valid custom snapshot and defaults off", () => {
  assert.deepEqual(reconstructFastModeState([]), { mode: "normal" });
  assert.deepEqual(reconstructFastModeState([
    { type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: true } },
    { type: "custom", customType: "other", data: { enabled: false } },
    { type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: "invalid" } },
    { type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: false } },
  ]), { mode: "normal" });
});

test("command grammar and completions are deterministic", () => {
  assert.equal(parseFastModeCommand(""), "toggle");
  assert.equal(parseFastModeCommand(" ON "), "on");
  assert.equal(parseFastModeCommand("off"), "off");
  assert.equal(parseFastModeCommand("status"), "status");
  assert.equal(parseFastModeCommand("on now"), "invalid");
  assert.deepEqual(fastModeArgumentCompletions("o"), [
    { value: "on", label: "on" },
    { value: "off", label: "off" },
  ]);
  assert.deepEqual(fastModeArgumentCompletions("status"), [{ value: "status", label: "status" }]);
});

test("extension restores state, publishes concise status, and persists successful mutations", async () => {
  const harness = createHarness({
    entries: [{ type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: true } }],
  });
  const sessionStart = harness.handlers.get("session_start");
  const request = harness.handlers.get("before_provider_request");
  const command = harness.commands.get("fast-mode");
  assert.ok(sessionStart && request && command);

  sessionStart!({}, harness.context as unknown as ExtensionContext);
  assert.deepEqual(harness.statusUpdates.at(-1), { key: FAST_MODE_STATUS_KEY, value: "on" });
  assert.deepEqual(request!({ payload: { service_tier: "standard", keep: true } }, harness.context), {
    service_tier: FAST_MODE_SERVICE_TIER,
    keep: true,
  });

  await command.handler("off", harness.context);
  assert.deepEqual(harness.appendCalls, [{ customType: FAST_MODE_STATE_ENTRY_TYPE, data: { mode: "normal", enabled: false } }]);
  assert.deepEqual(harness.statusUpdates.at(-1), { key: FAST_MODE_STATUS_KEY, value: "off" });
  assert.equal(request!({ payload: { keep: true } }, harness.context), undefined);

  await command.handler("status", harness.context);
  assert.match(harness.notifications.at(-1)?.message ?? "", /Fast mode: off/u);
  assert.equal(harness.notifications.at(-1)?.level, "info");
});

test("extension rejects every mutation while busy but leaves status readable", async () => {
  const harness = createHarness({ busy: true });
  const sessionStart = harness.handlers.get("session_start");
  const command = harness.commands.get("fast-mode");
  assert.ok(sessionStart && command);
  sessionStart!({}, harness.context as unknown as ExtensionContext);

  for (const args of ["on", "", "off", "normal", "fast", "ultrafast"]) {
    await command.handler(args, harness.context);
  }
  assert.equal(harness.appendCalls.length, 0);
  assert.equal(harness.notifications.filter((item) => item.level === "warning").length, 6);

  await command.handler("status", harness.context);
  assert.match(harness.notifications.at(-1)?.message ?? "", /Fast mode: off/u);
  assert.equal(harness.notifications.at(-1)?.level, "info");

  harness.setBusy(false);
  harness.setPending(true);
  for (const args of ["on", "", "off", "normal", "fast", "ultrafast"]) {
    await command.handler(args, harness.context);
  }
  assert.equal(harness.appendCalls.length, 0);
});

test("tree navigation reconstructs the active branch state", () => {
  const harness = createHarness({
    entries: [{ type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: true } }],
  });
  const sessionStart = harness.handlers.get("session_start");
  const sessionTree = harness.handlers.get("session_tree");
  assert.ok(sessionStart && sessionTree);

  sessionStart!({}, harness.context as unknown as ExtensionContext);
  harness.entries.push({ type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: false } });
  sessionTree!({}, harness.context as unknown as ExtensionContext);
  assert.deepEqual(harness.statusUpdates.at(-1), { key: FAST_MODE_STATUS_KEY, value: "off" });
});

test("Ultrafast eligibility requires the exact Codex provider, API, and Astra model", () => {
  const astra = { provider: "openai-codex", api: "openai-codex-responses", id: ULTRAFAST_MODE_MODEL_ID };
  assert.equal(isUltrafastModeEligibleModel(astra), true);
  for (const model of [undefined, { ...astra, id: "gpt-5.6-sol" }, { ...astra, id: undefined },
    { ...astra, provider: "openai" }, { ...astra, api: "openai-responses" }]) {
    assert.equal(isUltrafastModeEligibleModel(model), false);
  }
});

test("Ultrafast rewrites only matching Astra requests without mutation or downgrade", () => {
  const astra = { provider: "openai-codex", api: "openai-codex-responses", id: ULTRAFAST_MODE_MODEL_ID };
  const payload = Object.freeze({ model: ULTRAFAST_MODE_MODEL_ID, service_tier: "priority", nested: { keep: true } });
  const transformed = transformFastModeRequest("ultrafast", astra, payload);
  assert.deepEqual(transformed, { ...payload, service_tier: ULTRAFAST_MODE_SERVICE_TIER });
  assert.notStrictEqual(transformed, payload);
  assert.strictEqual(transformed?.nested, payload.nested);
  assert.equal(payload.service_tier, "priority");
  for (const model of [undefined, { ...astra, id: "gpt-5.6-sol" }, { ...astra, provider: "openai" },
    { ...astra, api: "openai-responses" }]) {
    assert.equal(transformFastModeRequest("ultrafast", model, payload), undefined);
  }
  for (const other of [null, [], "payload", new Date(), {}, { ...payload, model: "gpt-6-sol" }]) {
    assert.equal(transformFastModeRequest("ultrafast", astra, other), undefined);
  }
  assert.equal(transformFastModeRequest("normal", astra, payload), undefined);
  assert.equal(transformFastModeRequest("invalid" as any, astra, payload), undefined);
  assert.equal(transformFastModeRequest("fast", astra, payload)?.service_tier, FAST_MODE_SERVICE_TIER);
});

test("mode snapshots migrate legacy booleans and ignore malformed new states", () => {
  const entry = (data: unknown) => ({ type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data });
  assert.deepEqual(reconstructFastModeState([entry({ enabled: true })]), { mode: "fast" });
  assert.deepEqual(reconstructFastModeState([entry({ enabled: true }), entry({ mode: "ultrafast", enabled: true })]), { mode: "ultrafast" });
  assert.deepEqual(reconstructFastModeState([
    entry({ mode: "ultrafast" }), entry({ mode: "bad", enabled: false }), entry({ mode: null, enabled: false }),
    entry({ mode: undefined, enabled: false }), entry(null), entry([]),
  ]), { mode: "ultrafast" });
  assert.deepEqual(reconstructFastModeState([entry({ mode: "ultrafast" }), entry({ enabled: false })]), { mode: "normal" });
  assert.deepEqual(reconstructFastModeState([entry({ mode: "normal", enabled: true })]), { mode: "normal" });
  assert.deepEqual(reconstructFastModeState([entry({ mode: "ultrafast" }), entry({ mode: "fast" })]), { mode: "fast" });
});

test("explicit modes parse and complete without accepting extra arguments", () => {
  for (const mode of ["normal", "fast", "ultrafast"]) {
    assert.equal(parseFastModeCommand(` ${mode.toUpperCase()} `), mode);
  }
  assert.equal(parseFastModeCommand("ultrafast on"), "invalid");
  assert.equal(parseFastModeCommand("ultra-fast"), "invalid");
  assert.deepEqual(fastModeArgumentCompletions("u"), [{ value: "ultrafast", label: "ultrafast" }]);
  assert.deepEqual(fastModeArgumentCompletions("").map((item) => item.value), ["on", "off", "status", "normal", "fast", "ultrafast", "setup"]);
});

test("Ultrafast selection publishes its tier, persists compatibility state, and warns about costs", async () => {
  const harness = createHarness();
  const command = harness.commands.get("fast-mode");
  await command.handler("ultrafast", harness.context);
  assert.deepEqual(harness.appendCalls, [{ customType: FAST_MODE_STATE_ENTRY_TYPE, data: { mode: "ultrafast", enabled: true } }]);
  assert.deepEqual(harness.statusUpdates.at(-1), { key: FAST_MODE_STATUS_KEY, value: "ultrafast" });
  assert.ok(harness.notifications.at(-1)?.message.includes(ULTRAFAST_MODE_NOTICE));
  assert.equal(harness.notifications.at(-1)?.level, "warning");
  const payload = { model: ULTRAFAST_MODE_MODEL_ID };
  assert.equal((harness.handlers.get("before_provider_request")!({ payload }, harness.context) as any).service_tier, "ultrafast");
  await command.handler("ultrafast", harness.context);
  await command.handler("status", harness.context);
  assert.equal(harness.appendCalls.length, 1);
  assert.match(harness.notifications.at(-1)?.message ?? "", /not confirmation of upstream acceptance/u);
});

test("legacy on selects Fast from Ultrafast and toggle never implicitly enables Ultrafast", async () => {
  const harness = createHarness();
  const command = harness.commands.get("fast-mode");
  const cases = [["ultrafast", "ultrafast"], ["on", "on"], ["normal", "off"], ["fast", "on"],
    ["off", "off"], ["", "on"], ["ultrafast", "ultrafast"], ["", "off"]];
  for (const [args, status] of cases) {
    await command.handler(args, harness.context);
    assert.equal(harness.statusUpdates.at(-1)?.value, status);
  }
  assert.equal(harness.appendCalls.length, cases.length);
});

test("unsupported Ultrafast selection and invalid commands leave existing state unchanged", async () => {
  const harness = createHarness();
  const command = harness.commands.get("fast-mode");
  await command.handler("on", harness.context);
  Object.assign(harness.context, { model: { provider: "openai-codex", api: "openai-codex-responses", id: "gpt-6-sol" } });
  await command.handler("ultrafast", harness.context);
  assert.equal(harness.appendCalls.length, 1);
  assert.equal(harness.statusUpdates.at(-1)?.value, "on");
  assert.match(harness.notifications.at(-1)?.message ?? "", /No setting was changed/u);
  await command.handler("ultrafast on", harness.context);
  assert.equal(harness.appendCalls.length, 1);
});

test("branch-restored Ultrafast remains a preference when the model is unsupported", async () => {
  const harness = createHarness({ entries: [{ type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { mode: "ultrafast", enabled: true } }] });
  Object.assign(harness.context, { model: { provider: "openai", api: "openai-responses", id: ULTRAFAST_MODE_MODEL_ID } });
  harness.handlers.get("session_start")!({}, harness.context);
  assert.equal(harness.statusUpdates.at(-1)?.value, "ultrafast");
  assert.equal(harness.handlers.get("before_provider_request")!({ payload: { model: ULTRAFAST_MODE_MODEL_ID } }, harness.context), undefined);
  await harness.commands.get("fast-mode").handler("status", harness.context);
  assert.match(harness.notifications.at(-1)?.message ?? "", /Inactive for the current model/u);
  harness.entries.splice(0, harness.entries.length, { type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { enabled: true } });
  harness.handlers.get("session_tree")!({}, harness.context);
  assert.equal(harness.statusUpdates.at(-1)?.value, "on");
});

for (const lifecycle of ["session_switch", "session_branch"]) {
  test(`${lifecycle} restores the active branch, including legacy snapshots and empty sessions`, async () => {
    const harness = createHarness();
    await harness.commands.get("fast-mode").handler("ultrafast", harness.context);
    const restore = harness.handlers.get(lifecycle);
    assert.ok(restore, `${lifecycle} must restore state`);
    for (const [data, status] of [[{ enabled: true }, "on"], [{ enabled: false }, "off"],
      [{ mode: "ultrafast", enabled: true }, "ultrafast"]] as const) {
      harness.entries.splice(0, harness.entries.length, { type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data });
      restore({}, harness.context);
      assert.equal(harness.statusUpdates.at(-1)?.value, status);
    }
    harness.entries.length = 0;
    restore({}, harness.context);
    assert.equal(harness.statusUpdates.at(-1)?.value, "off");
    assert.equal(harness.appendCalls.length, 1, "restoration must not write a new snapshot");
  });
}

test("setup edits a draft, offers supported speeds by model and saves for the next session", async () => {
  const h = createHarness({ surface: "tui" });
  await h.start();
  assert.equal(h.statusUpdates.at(-1)?.value, undefined);
  h.answers.push("Default mode", "Fast", "Per-model", "gpt-6.2-sol", "Ultrafast",
    "gpt-6-luna", "Normal", "Back", "Footer", "Always", "Startup", "On", "Save");
  await h.run("setup");
  assert.equal(h.answers.length, 0);
  assert.equal(h.dialogs[3].length, 9);
  assert.deepEqual(h.dialogs[4], ["Inherit", "Normal", "Fast", "Ultrafast"]);
  assert.deepEqual(h.dialogs[6], ["Inherit", "Normal", "Fast"]);
  assert.deepEqual(loadSettings(h.path), { ...defaults(), defaultMode: "fast", footer: "Always", startup: "On",
    models: { "gpt-6.2-sol": "ultrafast", "gpt-6-luna": "normal" } });
  assert.equal(h.statusUpdates.at(-1)?.value, "off");
  assert.equal(h.request(), undefined);
  const next = createHarness({ surface: "tui", path: h.path });
  await next.start();
  assert.equal(next.request().service_tier, "priority");
  assert.match(next.notifications.at(-1)!.message, /Fast mode: on.*Default: fast/);
  next.answers.push("Per-model", "gpt-6-luna", "Inherit", "Back", "Save");
  await next.run("setup");
  assert.deepEqual(loadSettings(h.path).models, { "gpt-6.2-sol": "ultrafast" });
  next.answers.push("Reset", "Save");
  next.approvals.push(true);
  await next.run("setup");
  assert.deepEqual(loadSettings(h.path), defaults());
  assert.equal(next.request().service_tier, "priority");
});

test("setup cancellation, busy refusal and invalid files preserve user data", async () => {
  const h = createHarness({ surface: "tui" });
  h.answers.push("Default mode", "Fast", undefined);
  await h.run("setup");
  assert.equal(existsSync(h.path), false);
  h.answers.push("Ultrafast confirmation", "Never", "Save");
  await h.run("setup");
  assert.equal(existsSync(h.path), false);
  h.setPending(true);
  await h.run("setup");
  assert.match(h.notifications.at(-1)!.message, /busy/);
  h.setPending(false);
  const raw = JSON.stringify({ ...defaults(), defaultMode: "fast", models: { "gpt-6-luna": "ultrafast" } });
  writeFileSync(h.path, raw);
  await h.start();
  assert.equal(h.request(), undefined);
  await h.run("setup");
  assert.equal(h.notifications.at(-1)?.level, "error");
  assert.equal(readFileSync(h.path, "utf8"), raw);
});

test("manual overrides win across model changes, resume, tree navigation and old sessions", async () => {
  const h = createHarness({ surface: "tui", settings: { defaultMode: "fast", models: { "gpt-6-sol": "normal" } } });
  await h.start("new");
  assert.equal(h.request().service_tier, "priority");
  const change = async (id: string) => {
    Object.assign(h.context.model!, { id });
    await h.handlers.get("model_select")!({ model: h.context.model }, h.context);
  };
  await change("gpt-6-sol");
  assert.equal(h.request(), undefined);
  await h.run("off");
  await change("gpt-6-astra");
  assert.equal(h.request(), undefined);
  await h.start("resume");
  assert.equal(h.request(), undefined);
  h.entries.length = 0;
  for (const reason of ["resume", "fork", "reload"]) {
    await h.start(reason);
    assert.equal(h.request(), undefined);
  }
  h.entries.push({ type: "message" });
  await h.start();
  assert.equal(h.request(), undefined);
  h.handlers.get("session_tree")!({}, h.context);
  assert.equal(h.request(), undefined);
});

test("remembered choices include manual off and yield to model preferences", async () => {
  const h = createHarness({ surface: "tui", settings: { defaultMode: "fast", remember: "Yes" } });
  await h.start();
  await h.run("off");
  assert.equal(loadSettings(h.path).last, "normal");
  h.entries.length = 0;
  await h.start("new");
  assert.equal(h.request(), undefined);
  await h.run("on");
  assert.equal(loadSettings(h.path).last, "fast");
  saveSettings(h.path, { ...loadSettings(h.path), models: { "gpt-6-astra": "normal" } });
  h.entries.length = 0;
  await h.handlers.get("session_switch")!({ reason: "new" }, h.context);
  assert.equal(h.request(), undefined);
  assert.equal(loadSettings(h.path).last, "fast");
});

test("interactive defaults exclude automation, preserve RPC status and never prompt without a terminal", async () => {
  for (const surface of ["print", "rpc"]) {
    const h = createHarness({ surface, settings: { defaultMode: "fast", footer: "Hidden" } });
    await h.start();
    assert.equal(h.request(), undefined);
    await h.run("setup");
    assert.equal(h.dialogs.length, 0);
    saveSettings(h.path, { ...loadSettings(h.path), activation: "All sessions" });
    await h.start("new");
    assert.equal(h.request().service_tier, "priority");
    if (surface === "rpc") assert.equal(h.statusUpdates.at(-1)?.value, "on");
    h.entries.length = 0;
    saveSettings(h.path, { ...loadSettings(h.path), defaultMode: "ultrafast" });
    await h.start("new");
    assert.equal(h.request(), undefined);
    assert.equal(h.confirmations.length, 0);
    h.entries.length = 0;
    saveSettings(h.path, { ...loadSettings(h.path), confirmation: "Never" });
    await h.start("new");
    assert.equal(h.request().service_tier, "ultrafast");
  }
});

test("Ultrafast confirmation counts activations, honours cancellation and resets each session", async () => {
  for (const confirmation of ["Always", "Once per session", "Never"] as const) {
    const h = createHarness({ surface: "tui", settings: { confirmation, defaultMode: "ultrafast", warnings: "Never" } });
    h.approvals.push(true, false);
    await h.start();
    assert.equal(h.request().service_tier, "ultrafast");
    await h.run("off");
    await h.run("ultrafast");
    assert.equal(h.confirmations.length, confirmation === "Always" ? 2 : confirmation === "Never" ? 0 : 1);
    assert.equal(h.request()?.service_tier, confirmation === "Always" ? undefined : "ultrafast");
    h.entries.length = 0;
    await h.start("new");
    assert.equal(h.request()?.service_tier, confirmation === "Never" ? "ultrafast" : undefined);
    assert.equal(h.notifications.filter(n => n.level === "warning").length, 0);
  }
});

test("usage warnings are independent of the hidden terminal indicator", async () => {
  for (const warnings of ["Always", "First time", "Never"] as const) {
    const h = createHarness({ surface: "tui", settings: { warnings, footer: "Hidden" } });
    await h.start();
    await h.run("on");
    await h.run("off");
    await h.run("on");
    assert.equal(h.notifications.filter(n => n.level === "warning").length, warnings === "Always" ? 2 : warnings === "Never" ? 0 : 1);
    assert.ok(h.statusUpdates.every(u => u.value === undefined));
    assert.equal(h.request().service_tier, "priority");
    const next = createHarness({ surface: "tui", path: h.path });
    await next.start();
    await next.run("on");
    assert.equal(next.notifications.filter(n => n.level === "warning").length, warnings === "Always" ? 1 : 0);
  }
});

test("subscription model and serialized model must agree for automatic speeds and expanded Ultrafast", async () => {
  for (const id of ["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6.3-astra", "unknown"]) {
    const h = createHarness({ surface: "tui", settings: { defaultMode: "ultrafast", confirmation: "Never" } });
    Object.assign(h.context.model!, { id });
    await h.start();
    assert.equal(h.request()?.service_tier, ["gpt-6.3-astra", "unknown"].includes(id) ? undefined : "ultrafast");
    assert.equal(h.request("gpt-6-luna"), undefined);
    Object.assign(h.context.model!, { provider: "anthropic" });
    assert.equal(h.request(), undefined);
  }
  const legacy = createHarness({ entries: [{ type: "custom", customType: FAST_MODE_STATE_ENTRY_TYPE, data: { mode: "ultrafast" } }] });
  Object.assign(legacy.context.model!, { id: "gpt-6.2-sol" });
  await legacy.start("resume");
  assert.equal(legacy.request(), undefined);
});

test("editing the fixed default preserves remembering and only visible first warnings count", async () => {
  const h = createHarness({ surface: "tui", settings: { remember: "Yes", warnings: "Always" } });
  await h.start();
  h.answers.push("Default mode", "Fast", "Save");
  await h.run("setup");
  assert.equal(loadSettings(h.path).remember, "Yes");
  await h.run("on");
  assert.deepEqual(loadSettings(h.path).warned, []);
  h.answers.push("Usage warnings", "First time", "Save");
  await h.run("setup");
  const print = createHarness({ surface: "print", path: h.path });
  await print.start();
  await print.run("on");
  assert.deepEqual(loadSettings(h.path).warned, []);
  await h.run("off");
  await h.run("on");
  assert.deepEqual(loadSettings(h.path).warned, ["fast"]);
});

test("concurrent edits refuse a stale write and release the pending file on failure", () => {
  const h = createHarness({ settings: { confirmation: "Always" } });
  assert.throws(() => updateSettings(h.path, () => {
    saveSettings(h.path, { ...defaults(), confirmation: "Never" });
    return defaults();
  }), { code: "EEXIST" });
  assert.equal(loadSettings(h.path).confirmation, "Always");
  assert.equal(existsSync(h.path + ".pending"), false);
});

test("RPC exposes supported models, keeps status exact and never remembers automated disarm", async () => {
  const h = createHarness({ surface: "rpc", settings: { activation: "All sessions", remember: "Yes", last: "fast" } });
  await h.start();
  const scope = JSON.parse(h.statusUpdates.find(u => u.key === "codex-fast-mode-scope")!.value!);
  assert.equal(scope.bound, "gpt-6-astra");
  assert.ok(scope.ultrafast.includes("gpt-6.2-sol"));
  assert.equal(h.statusUpdates.at(-1)?.value, "on");
  await h.run("off");
  assert.equal(h.statusUpdates.at(-1)?.value, "off");
  assert.equal(loadSettings(h.path).last, "fast");
});

test("changing the model during a turn defers approval until idle and checks the model again", async () => {
  const h = createHarness({ surface: "tui", settings: { models: { "gpt-6.2-sol": "ultrafast" } } });
  await h.start();
  h.setBusy(true);
  Object.assign(h.context.model!, { id: "gpt-6.2-sol" });
  await h.handlers.get("model_select")!({ model: h.context.model }, h.context);
  await h.handlers.get("agent_end")!({}, h.context);
  assert.equal(h.confirmations.length, 0);
  assert.equal(h.appendCalls.length, 0);
  h.setBusy(false);
  h.approvals.push(true);
  await h.handlers.get("agent_settled")!({}, h.context);
  assert.equal(h.confirmations.length, 1);
  assert.equal(h.request().service_tier, "ultrafast");
  await h.run("off");
  h.context.ui.confirm = async () => {
    Object.assign(h.context.model!, { id: "gpt-6-astra" });
    return true;
  };
  await h.run("ultrafast");
  assert.equal(h.request(), undefined);
});

test("settings are separate slash commands with complete, model-aware argument suggestions", () => {
  const h = createHarness();
  const complete = (name: string, prefix = "") => h.commands.get("fast-mode-" + name)
    .getArgumentCompletions(prefix).map((item: { value: string }) => item.value);
  const options = {
    default: ["normal", "fast", "ultrafast"], remember: ["off", "on"], activation: ["interactive", "all"],
    confirmation: ["always", "once", "never"], warnings: ["always", "first", "never"],
    footer: ["always", "enabled", "hidden"], startup: ["off", "on"],
  };
  for (const [name, values] of Object.entries(options)) assert.deepEqual(complete(name), values);
  for (const name of ["model", "models", "settings", "setup", "reset"]) {
    assert.ok(h.commands.get("fast-mode-" + name).description);
  }
  assert.deepEqual(complete("default", "F"), ["fast"]);
  assert.deepEqual(complete("model", "gpt-6.2"), ["gpt-6.2-astra", "gpt-6.2-sol"]);
  assert.deepEqual(complete("model", "gpt-6.2-sol u"), ["gpt-6.2-sol ultrafast"]);
  assert.deepEqual(complete("model", "gpt-6-luna "), ["gpt-6-luna inherit", "gpt-6-luna normal", "gpt-6-luna fast"]);
  assert.deepEqual(complete("model", "unknown "), []);
  assert.deepEqual(complete("model", "gpt-6-luna fast extra"), []);
});

test("direct settings persist in chat, preserve other choices and leave the current branch alone", async () => {
  for (const surface of ["tui", "rpc"]) {
    const h = createHarness({ surface });
    await h.start();
    await h.direct("default", " FAST ");
    await h.direct("remember", "on");
    await h.direct("activation", "all");
    await h.direct("confirmation", "once");
    await h.direct("warnings", "first");
    await h.direct("footer", "always");
    await h.direct("startup", "on");
    await h.direct("model", "gpt-6-astra ultrafast");
    assert.deepEqual(loadSettings(h.path), {
      ...defaults(), defaultMode: "fast", remember: "Yes", last: "normal", activation: "All sessions",
      confirmation: "Once per session", warnings: "First time", footer: "Always", startup: "On",
      models: { "gpt-6-astra": "ultrafast" },
    });
    assert.equal(h.statusUpdates.at(-1)?.value, "off");
    assert.equal(h.request(), undefined);
    assert.equal(h.appendCalls.length, 0);
    await h.direct("model", "gpt-6-astra inherit");
    await h.direct("remember", "off");
    assert.deepEqual(loadSettings(h.path).models, {});
    await h.start("new");
    assert.equal(h.request().service_tier, "priority");
  }
});

test("settings and models inspect saved preferences while busy, without modifying state", async () => {
  const h = createHarness({ busy: true, settings: { defaultMode: "fast", models: { "gpt-6-luna": "normal" } } });
  const before = readFileSync(h.path, "utf8");
  await h.direct("settings");
  assert.match(h.notifications.at(-1)!.message, /Default mode: Fast[\s\S]+gpt-6-luna = normal/);
  await h.direct("models");
  assert.match(h.notifications.at(-1)!.message, /gpt-6-astra +Fast \/ Ultrafast +Inherit/);
  assert.match(h.notifications.at(-1)!.message, /gpt-6-luna +Fast +Normal/);
  await h.direct("default", "normal");
  await h.direct("reset");
  assert.equal(h.confirmations.length, 0);
  assert.equal(readFileSync(h.path, "utf8"), before);
  assert.equal(h.appendCalls.length, 0);
});

test("invalid settings, unsupported tiers and headless writes do not touch the user file", async () => {
  const h = createHarness({ surface: "tui" });
  for (const [name, args] of [["model", "unknown fast"], ["model", "gpt-6-astra"], ["model", "gpt-6-luna ultrafast"],
    ["model", "gpt-6-astra fast extra"], ["default", ""], ["default", "fast extra"], ["startup", "constructor"],
    ["remember", "sometimes"], ["settings", "extra"], ["models", "extra"], ["reset", "yes"], ["setup", "yes"]]) {
    await h.direct(name, args);
    assert.match(h.notifications.at(-1)!.message, /^Usage: \/fast-mode-/);
  }
  assert.equal(existsSync(h.path), false);
  assert.equal(h.confirmations.length, 0);
  const print = createHarness({ surface: "print" });
  await print.direct("default", "ultrafast");
  assert.equal(existsSync(print.path), false);
});

test("direct commands confirm reset and disabling prompts, and recheck busy state before saving", async () => {
  const h = createHarness({ surface: "rpc", settings: { defaultMode: "fast" } });
  h.approvals.push(false, true, false, true);
  await h.direct("confirmation", "never");
  assert.equal(loadSettings(h.path).confirmation, "Always");
  await h.direct("confirmation", "never");
  assert.equal(loadSettings(h.path).confirmation, "Never");
  await h.direct("reset");
  assert.equal(loadSettings(h.path).defaultMode, "fast");
  await h.direct("reset");
  assert.deepEqual(loadSettings(h.path), defaults());
  assert.equal(h.confirmations.length, 4);
  h.context.ui.confirm = async () => { h.setPending(true); return true; };
  await h.direct("confirmation", "never");
  assert.deepEqual(loadSettings(h.path), defaults());
});

test("setup alias opens the same menu and direct changes survive a later menu edit", async () => {
  const h = createHarness({ surface: "tui" });
  await h.direct("footer", "enabled");
  await h.direct("warnings", "never");
  h.answers.push("Startup", "On", "Save");
  await h.direct("setup");
  assert.deepEqual(loadSettings(h.path), { ...defaults(), warnings: "Never", startup: "On" });
});
