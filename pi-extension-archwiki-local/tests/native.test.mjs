import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const state = { skills: [{ name: "arch-linux-local", hide: false }], available: false };
globalThis.__archNativeTest = state;
const dataModule = (text) => "data:text/javascript," + encodeURIComponent(text);
registerHooks({ resolve(name, context, next) {
  if (name === "@oh-my-pi/pi-coding-agent") return { shortCircuit: true, url: dataModule("export const getActiveSkills = () => globalThis.__archNativeTest.skills;") };
  // Fixed system corpus and package managers are exercised separately in private mount namespaces.
  if (name === "@firstpick/pi-utils") return { shortCircuit: true, url: dataModule(`
    export const createLocalWikiEngine = () => ({ available: async () => globalThis.__archNativeTest.available });
    export const commandExists = () => { throw new Error("Unexpected package manager call"); };
    export const runCommand = commandExists, pathExists = commandExists, jsonToolResult = commandExists;
  `) };
  return next(name, context);
} });
const scratch = await mkdtemp(path.join(os.tmpdir(), "arch-native-"));
const previous = process.env.PI_WEBUI_SETTINGS_FILE;
process.env.PI_WEBUI_SETTINGS_FILE = path.join(scratch, "profiles.json");
const { default: extension, archSkillIsEnabled } = await import("../omp.ts");
after(async () => {
  if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
  else process.env.PI_WEBUI_SETTINGS_FILE = previous;
  delete globalThis.__archNativeTest;
  await rm(scratch, { recursive: true, force: true });
});

function fixture() {
  const hooks = new Map(), widgets = [], messages = [];
  let aborts = 0;
  const pi = { on: (name, hook) => hooks.set(name, hook), registerTool() {}, registerCommand() {},
    getCommands: () => [{ source: "extension", name: "firstpick-skills" }], sendMessage: (message) => messages.push(message) };
  const branch = [];
  const ctx = { mode: "tui", hasUI: true, model: { provider: "fixture", id: "selected" },
    sessionManager: { getBranch: () => branch }, abort: () => { aborts++; },
    ui: { notify() {}, setWidget: (...args) => widgets.push(args) } };
  extension(pi);
  return { pi, ctx, branch, hooks, widgets, messages, get aborts() { return aborts; } };
}

test("missing docs leave slash commands, shell escapes and Python input for native dispatch", async () => {
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({}));
  const h = fixture();
  for (const text of ["/archwiki-local-setup", "/archwiki-status", "/exit", "!pacman --version", "!!pacman --version", "$ print('pacman')", "$$ print('Arch Linux')"]) {
    assert.equal(await h.hooks.get("input")({ source: "interactive", text }, h.ctx), undefined, text);
  }
  assert.equal(h.messages.length, 0);
  assert.equal((await h.hooks.get("input")({ source: "interactive", text: "Arch Linux pacman error" }, h.ctx)).handled, true);
});

test("an unreadable profile cannot activate a pinned skill; topics still refuse missing docs", async () => {
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{broken json");
  const h = fixture();
  h.branch.push({ type: "custom", customType: "webui-skills-config", data: { enabledSkills: ["arch-linux-local"] } });
  assert.equal(await archSkillIsEnabled(h.pi, h.ctx), false);
  assert.equal(await h.hooks.get("before_agent_start")({ prompt: "Explain JSON serialization", systemPrompt: ["BASE"] }, h.ctx), undefined);
  assert.ok((await h.hooks.get("before_agent_start")({ prompt: "Arch Linux pacman error", systemPrompt: ["BASE"] }, h.ctx)).message);
});

test("extension-submitted topic refusals retain setup guidance and clear it after recovery", async () => {
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({}));
  const h = fixture();
  assert.equal(await h.hooks.get("input")({ source: "extension", text: "Arch Linux pacman error" }, h.ctx), undefined);
  const result = await h.hooks.get("before_agent_start")({ prompt: "Arch Linux pacman error", systemPrompt: ["BASE"] }, h.ctx);
  assert.equal(h.aborts, 1);
  assert.match(result.message.content, /\/archwiki-local-setup/);
  assert.match(h.widgets.at(-1)?.[1]?.join("\n") ?? "", /\/archwiki-local-setup/);
  state.available = true;
  await h.hooks.get("before_agent_start")({ prompt: "Arch Linux pacman error", systemPrompt: ["BASE"] }, h.ctx);
  assert.equal(h.widgets.at(-1)[1], undefined);
});
