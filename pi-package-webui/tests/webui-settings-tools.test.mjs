import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import registerHelper from "../lib/webui-helper-core.mjs";
import { writeWebuiSettings } from "../lib/server/settings-store.mjs";

function toolsFor(host) {
  const tools = new Map();
  registerHelper({
    events: { on() {} },
    on() {},
    registerCommand() {},
    registerTool(tool) { tools.set(tool.name, tool); },
  }, { host });
  const get = tools.get("webui_get_settings");
  const set = tools.get("webui_set_settings");
  assert.ok(get && set, `expected both settings tools on ${host}`);
  // OMP can consume the original schema properties when registering a tool.
  if (host === "omp") {
    delete get.parameters.properties;
    delete set.parameters.properties;
  }
  return {
    get: (params = {}) => get.execute("read", params),
    set: (params, ctx, signal) => set.execute("write", params, signal, undefined, ctx),
  };
}

const root = await mkdtemp(path.join(tmpdir(), "webui-tools-"));
const file = path.join(root, "settings.json");
const previous = process.env.PI_WEBUI_SETTINGS_FILE;
process.env.PI_WEBUI_SETTINGS_FILE = file;
try {
  const pi = toolsFor("pi");
  const omp = toolsFor("omp");
  const initial = await pi.get();
  assert.deepEqual(JSON.parse(initial.content[0].text), initial.details);
  assert.equal(initial.details.outputModeDefault, "normal");
  assert.match(initial.details.layoutRevision, /^[a-f0-9]{64}$/);
  await assert.rejects(readFile(file), { code: "ENOENT" });

  await writeFile(file, JSON.stringify({
    version: 8, privateData: "secret", remoteAuthEnabled: true, appendSystemPromptPath: "/secret",
    sessionDefaults: { thinkingOutputVisible: true }, resourceDefaults: { tools: { enabledTools: ["secret"] } },
  }));
  const saved = await pi.set({
    outputModeDefault: "compact-v1", sessionDefaults: { thinkingLevel: "high" },
    layout: { sidePanel: { placement: "both", panelWidths: { right: 525 } } },
    expectedLayoutRevision: initial.details.layoutRevision,
  });
  assert.doesNotMatch(JSON.stringify(saved), /secret|remoteAuth|appendSystemPrompt|resourceDefaults/);
  assert.deepEqual((await omp.get()).details, saved.details);
  assert.equal(saved.details.layout.sidePanel.panelWidths.right, 525);
  assert.equal(saved.details.layout.sidePanel.placement, "both");
  assert.notEqual(saved.details.layoutRevision, initial.details.layoutRevision);
  const before = await readFile(file, "utf8");
  const stored = JSON.parse(before);
  assert.equal(stored.interfacePreferences.sidePanelWidth, 525);
  assert.equal(stored.sessionDefaults.thinkingLevel, "high");
  assert.equal(stored.sessionDefaults.thinkingOutputVisible, true);
  assert.equal(stored.outputModeDefault, "compact-v1");
  assert.equal(stored.privateData, "secret");
  assert.equal(stored.remoteAuthEnabled, true);

  await assert.rejects(pi.get({ path: file }), /unsupported/i);
  await assert.rejects(omp.get({ remoteAuthEnabled: true }), /unsupported/i);
  await assert.rejects(pi.set({ outputModeDefault: "a".repeat(32 * 1024) }), /too large/i);
  await assert.rejects(pi.set({ outputModeDefault: "normal" }, undefined, AbortSignal.abort()), { name: "AbortError" });
  for (const invalid of [
    {}, { outputModeDefault: "compact" }, { sessionDefaults: {} },
    { sessionDefaults: { thinkingLevel: "huge" } }, { sessionDefaults: { thinkingOutputVisible: 1 } },
    { sessionDefaults: { model: { provider: "a" } } }, { sessionDefaults: { env: {} } },
    { sessionDefaults: { thinkingLevel: "low" }, remoteAuthEnabled: false },
    { resourceDefaults: {} }, { appendSystemPromptPath: "new" }, { path: file },
    { layout: { fileViewerWidth: 500 } }, { expectedLayoutRevision: initial.details.layoutRevision },
    { layout: { sidePanel: { placement: "middle" } }, expectedLayoutRevision: saved.details.layoutRevision },
    { layout: { fileViewerWidth: 500 }, expectedLayoutRevision: initial.details.layoutRevision, outputModeDefault: "normal" },
  ]) await assert.rejects(pi.set(invalid));
  const model = { provider: "fake", modelId: "other" };
  await assert.rejects(pi.set({ sessionDefaults: { model } }), /confirm/i);
  await assert.rejects(pi.set({ sessionDefaults: { model }, outputModeDefault: "normal" }, {
    hasUI: true, ui: { confirm: async () => false },
  }), /confirm/i);
  assert.equal(await readFile(file, "utf8"), before);
  const changed = await pi.set({ sessionDefaults: { model } }, {
    hasUI: true, ui: { confirm: async (_, description) => description.includes("fake/other") },
  });
  assert.deepEqual(changed.details.sessionDefaults.model, model);
  await assert.rejects(omp.set({ sessionDefaults: { model: null } }), /confirm/i);
  await Promise.all([
    writeWebuiSettings({ sessionDefaults: { thinkingOutputVisible: false } }),
    omp.set({ sessionDefaults: { thinkingLevel: null } }),
  ]);
  assert.deepEqual((await pi.get()).details.sessionDefaults, { model, thinkingLevel: null, thinkingOutputVisible: false });
  const future = JSON.stringify({ uiLayout: { version: 99, futureData: "preserve" } });
  await writeFile(file, future);
  await assert.rejects(pi.set({ layout: { fileViewerWidth: 500 }, expectedLayoutRevision: initial.details.layoutRevision }), /newer layout/);
  assert.equal(await readFile(file, "utf8"), future);
  await writeFile(file, "{ secret");
  for (const call of [pi.get, () => pi.set({ outputModeDefault: "normal" })]) {
    await assert.rejects(call(), (error) => !error.message.includes(root) && !error.message.includes("secret"));
  }
  assert.equal(await readFile(file, "utf8"), "{ secret");
} finally {
  if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
  else process.env.PI_WEBUI_SETTINGS_FILE = previous;
  await rm(root, { recursive: true, force: true });
}
