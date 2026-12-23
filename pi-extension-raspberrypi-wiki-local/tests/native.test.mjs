import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const scratch = await mkdtemp(path.join(os.tmpdir(), "raspberrypi-native-"));
const state = { home: scratch, skills: [{ name: "raspberrypi-local", hide: false }] };
globalThis.__raspberryPiNativeTest = state;
const dataModule = (text) => "data:text/javascript," + encodeURIComponent(text);
registerHooks({ resolve(name, context, next) {
  if (name === "@oh-my-pi/pi-coding-agent") return { shortCircuit: true, url: dataModule("export const getActiveSkills = () => globalThis.__raspberryPiNativeTest.skills;") };
  // Keep corpus/cache writes private while using the real engine and profile reader.
  if (name === "node:os") return { shortCircuit: true, url: dataModule('import os from "os"; export default { ...os, homedir: () => globalThis.__raspberryPiNativeTest.home }; export const homedir = () => globalThis.__raspberryPiNativeTest.home;') };
  return next(name, context);
} });
const previous = process.env.PI_WEBUI_SETTINGS_FILE;
process.env.PI_WEBUI_SETTINGS_FILE = path.join(scratch, "profiles.json");
const { default: extension, raspberryPiSkillEnabled } = await import("../omp.ts");
const { default: piExtension } = await import("../index.ts");
after(async () => {
  if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
  else process.env.PI_WEBUI_SETTINGS_FILE = previous;
  delete globalThis.__raspberryPiNativeTest;
  await rm(scratch, { recursive: true, force: true });
});

function fixture() {
  const hooks = new Map(), widgets = [], messages = [], commands = new Map(), notices = [];
  let aborts = 0;
  const pi = { on: (name, hook) => hooks.set(name, hook), registerTool() {}, registerCommand: (name, command) => commands.set(name, command),
    getCommands: () => [{ source: "extension", name: "firstpick-skills" }], sendMessage: (message) => messages.push(message) };
  const branch = [];
  const ctx = { mode: "tui", hasUI: true, model: { provider: "fixture", id: "selected" },
    sessionManager: { getBranch: () => branch }, abort: () => { aborts++; },
    ui: { notify: (...args) => notices.push(args), setWidget: (...args) => widgets.push(args) } };
  extension(pi);
  return { pi, ctx, branch, hooks, widgets, messages, commands, notices, get aborts() { return aborts; } };
}
const defaults = (resourceDefaults) => writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ version: 8, resourceDefaults }));

test("native admission and TUI selections gate skill triggers without suppressing hardware topics", async () => {
  const h = fixture();
  await defaults({ skills: { enabledSkills: [] } });
  assert.equal(await raspberryPiSkillEnabled(h.pi, h.ctx), false);
  assert.equal(await raspberryPiSkillEnabled(h.pi, { ...h.ctx, mode: "rpc" }), true);
  assert.equal(await raspberryPiSkillEnabled({ ...h.pi, getCommands: () => [] }, h.ctx), true);
  await defaults({ skills: { enabledSkills: [] }, modelProfiles: [{ provider: "fixture", modelId: "selected", skills: { enabledSkills: ["raspberrypi-local"] } }] });
  assert.equal(await raspberryPiSkillEnabled(h.pi, h.ctx), true);
  for (const data of [{ enabledSkills: [] }, { disabledSkills: ["raspberrypi-local"] }]) {
    h.branch.splice(0, h.branch.length, { type: "custom", customType: "webui-skills-config", data });
    assert.equal(await raspberryPiSkillEnabled(h.pi, h.ctx), false);
  }
  h.branch[0].data = { enabledSkills: ["raspberrypi-local"] };
  assert.equal(await raspberryPiSkillEnabled(h.pi, h.ctx), true);
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{broken json");
  assert.equal(await raspberryPiSkillEnabled(h.pi, h.ctx), false);
  assert.equal(await h.hooks.get("before_agent_start")({ prompt: "Explain Pi coding agent extensions", systemPrompt: ["BASE"] }, h.ctx), undefined);
  assert.ok((await h.hooks.get("before_agent_start")({ prompt: "Enable SSH on Raspberry Pi OS", systemPrompt: ["BASE"] }, h.ctx)).message);
  await defaults({});
  for (const skills of [[], [{ name: "raspberrypi-local", hide: true }]]) {
    state.skills = skills;
    assert.equal(await raspberryPiSkillEnabled(h.pi, h.ctx), false);
  }
  state.skills = [{ name: "raspberrypi-local", hide: false }];
});

test("missing corpus leaves commands and shell input for native dispatch and visibly refuses lookups", async () => {
  await defaults({});
  const h = fixture();
  for (const text of ["/raspberrypi-wiki-local-setup", "/raspberrypi_wiki-status", "/raspberrypi-wiki-smoke-test", "/raspberrypi_wiki-smoke-test", "/exit", "!echo raspberrypi", "!!echo raspberrypi", "$ print('raspberrypi')", "$$ print('raspberrypi')"]) {
    assert.equal(await h.hooks.get("input")({ source: "interactive", text }, h.ctx), undefined, text);
  }
  assert.equal(await h.hooks.get("input")({ source: "extension", get text() { throw Error("custom continuation read"); } }, h.ctx), undefined);
  assert.equal(h.messages.length, 0);
  assert.deepEqual(await h.hooks.get("input")({ source: "interactive", text: "Raspberry Pi SSH" }, h.ctx), { handled: true });
  assert.match(h.messages.at(-1).content, /\/raspberrypi-wiki-local-setup/);
  const result = await h.hooks.get("before_agent_start")({ prompt: "Raspberry Pi SSH", systemPrompt: ["BASE"] }, h.ctx);
  assert.equal(h.aborts, 1);
  assert.match(result.message.content, /Aborting/);
  assert.match(h.widgets.at(-1)[1].join("\n"), /\/raspberrypi-wiki-local-setup/);
});

test("native arrays stay byte exact, custom/revive and unrelated turns stay inert; Pi keeps its string contract", async () => {
  await defaults({ skills: { enabledSkills: [] } });
  const docs = path.join(scratch, ".raspberrypiwiki");
  await mkdir(docs);
  await writeFile(path.join(docs, "ssh.adoc"), "= SSH fixture\n\n== Enable SSH\nAmber key unlocks the fixture.\n");
  const h = fixture(), blocks = [" FIRST\n\n\t", "<static>SECOND, comma</static>\n"];
  const original = blocks.slice();
  const hook = h.hooks.get("before_agent_start");
  const result = await hook({ reason: "prompt", prompt: "Raspberry Pi SSH", systemPrompt: blocks }, h.ctx);
  assert.deepEqual(result.systemPrompt.slice(0, -1), original);
  assert.deepEqual(blocks, original);
  assert.match(result.systemPrompt.at(-1), /^Raspberry Pi Documentation local documentation routing:/);
  assert.equal(await hook({ reason: "revive", get prompt() { throw Error("revival read"); } }, h.ctx), undefined);
  assert.equal(await hook({ messageType: "custom", get prompt() { throw Error("custom read"); } }, h.ctx), undefined);
  assert.equal(await hook({ prompt: "Explain JSON serialization", systemPrompt: blocks }, h.ctx), undefined);
  const piHooks = new Map();
  piExtension({ on: (n, fn) => piHooks.set(n, fn), registerTool() {}, registerCommand() {} });
  const piHook = piHooks.get("before_agent_start");
  assert.equal(await piHook({ messageType: "custom", get prompt() { throw Error("Pi custom read"); } }, h.ctx), undefined);
  assert.equal(await piHook({ prompt: "Explain Pi coding agent", systemPrompt: "EXACT\n" }, h.ctx), undefined);
  assert.equal((await piHook({ prompt: "Raspberry Pi SSH", systemPrompt: "EXACT\n" }, h.ctx)).systemPrompt, "EXACT\n\n\n" + result.systemPrompt.at(-1));
});
