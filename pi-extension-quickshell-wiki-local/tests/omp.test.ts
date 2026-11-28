import { mock, test } from "bun:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createWiki, quickshellStart } from "../index.ts";
import { writeCorpus } from "./corpus.mjs";

const skills: { name: string; hide?: boolean }[] = [];
mock.module("@oh-my-pi/pi-coding-agent", () => ({ getActiveSkills: () => skills }));
const { default: extension } = await import("../omp.ts");

test("native prompt blocks, skill admission, selector boundaries and custom starts", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quickshell-native-"));
  const previous = process.env.PI_WEBUI_SETTINGS_FILE;
  process.env.PI_WEBUI_SETTINGS_FILE = path.join(root, "profiles.json");
  let start: any;
  const commands = new Map();
  const branch: any[] = [];
  const ctx = { mode: "tui", hasUI: true, model: { provider: "fixture", id: "fixture" }, sessionManager: { getBranch: () => branch }, ui: { notify() {} } };
  extension({ on(name: string, handler: any) { if (name === "before_agent_start") start = handler; }, registerTool() {}, registerCommand(name: string, def: any) { commands.set(name, def); }, getCommands: () => [...commands.keys()].map((name) => ({ name, source: "extension" })) } as any);
  const blocks = ["Original A\nbytes", "Original B\n\nbytes"];
  const event = { prompt: "Explain JSON", systemPrompt: blocks };
  try {
    assert.equal(commands.size, 3);
    assert.equal(await start(event, ctx), undefined);
    skills.push({ name: "quickshell-local", hide: true });
    assert.equal(await start(event, ctx), undefined);
    skills[0].hide = false;
    assert.deepEqual((await start(event, ctx)).systemPrompt.slice(0, 2), blocks);
    commands.set("firstpick-skills", {});
    await fs.writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ resourceDefaults: { skills: { enabledSkills: [] } } }));
    assert.equal(await start(event, ctx), undefined);
    assert.equal((await start({ ...event, prompt: "Quickshell anchors" }, ctx)).systemPrompt.length, 3);
    await fs.writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{broken");
    assert.equal(await start(event, ctx), undefined);
    assert.equal((await start({ ...event, prompt: "PanelWindow" }, ctx)).systemPrompt.length, 3);
    branch.push({ type: "custom", customType: "webui-skills-config", data: { enabledSkills: ["quickshell-local"] } });
    assert.equal(await start(event, ctx), undefined);
    assert.equal((await start({ ...event, prompt: "PanelWindow" }, ctx)).systemPrompt.length, 3);
    await fs.writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ resourceDefaults: { skills: { enabledSkills: [] } } }));
    assert.equal((await start(event, ctx)).systemPrompt.length, 3);
    branch[0].data = { enabledSkills: [] };
    assert.equal(await start(event, ctx), undefined);
    assert.equal((await start(event, { ...ctx, mode: "print" })).systemPrompt.length, 3);
    assert.equal(await start({ ...event, prompt: "Quickshell", messageType: "custom" }, ctx), undefined);
    assert.deepEqual(blocks, ["Original A\nbytes", "Original B\n\nbytes"]);
  } finally {
    skills.splice(0);
    if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
    else process.env.PI_WEBUI_SETTINGS_FILE = previous;
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("missing docs guide the continuing turn; legacy docs stay readable with coverage warning", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "quickshell-routing-"));
  try {
    const base = path.join(root, "docs");
    const missing = await quickshellStart("Quickshell", false, createWiki(base));
    assert.match(missing!.warning!, /quickshell-wiki-local-setup/);
    assert.match(missing!.guidance, /Do not claim local evidence/);
    await writeCorpus(base, true);
    const wiki = createWiki(base);
    const legacy = await quickshellStart("PanelWindow", false, wiki);
    assert.match(legacy!.warning!, /Legacy usage guides only/);
    assert.match((await wiki.read({ page: "introduction" })).text, /cobalt panel/);
    assert.equal(await quickshellStart("generic QML", false, wiki), undefined);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
