import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { setSkills } from "./omp-host.mjs";
import { writeCorpus } from "./corpus.mjs";

const scratch = await mkdtemp(path.join(os.tmpdir(), "hyprwiki-test-"));
const previousHome = process.env.HOME;
const previousSettings = process.env.PI_WEBUI_SETTINGS_FILE;
process.env.HOME = path.join(scratch, "home");
process.env.PI_WEBUI_SETTINGS_FILE = path.join(scratch, "settings.json");
await mkdir(process.env.HOME);
const { default: piExtension } = await import("../index.ts");
const { default: ompExtension } = await import("../omp.ts");
after(async () => {
  if (previousHome === undefined) delete process.env.HOME; else process.env.HOME = previousHome;
  if (previousSettings === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE; else process.env.PI_WEBUI_SETTINGS_FILE = previousSettings;
  await rm(scratch, { recursive: true, force: true });
});

function fixture(extension, mode = "tui", commands = []) {
  const handlers = new Map(), tools = new Map(), notifications = [], widgets = [], registeredCommands = new Map();
  let aborts = 0;
  const branch = [];
  extension({ on: (name, handler) => handlers.set(name, handler), registerTool: (tool) => tools.set(tool.name, tool), registerCommand: (name, command) => registeredCommands.set(name, command), getCommands: () => commands });
  const ctx = {
    mode, hasUI: mode === "tui", model: { provider: "fixture", id: "probe" },
    sessionManager: { getBranch: () => branch },
    ui: { notify: (...args) => notifications.push(args), setWidget: (...args) => widgets.push(args) }, abort: () => { aborts++; },
  };
  return { tools, notifications, widgets, branch, get aborts() { return aborts; },
    start: (event) => handlers.get("before_agent_start")(event, ctx),
    command: (name) => registeredCommands.get(name).handler("", ctx),
  };
}
const blocks = ["STATIC first\nbyte boundary", "STATIC second, with comma\n\n", ""];
const event = (prompt = "Explain JSON serialization") => ({ prompt, systemPrompt: [...blocks] });

test("OMP preserves every original prompt block and detects topics without a skill", async () => {
  setSkills([]);
  await writeCorpus(path.join(process.env.HOME, ".hyprwiki"));
  const h = fixture(ompExtension);
  const input = event("Hyprland monitor resolution");
  const result = await h.start(input);
  assert.deepEqual(result.systemPrompt.slice(0, -1), blocks);
  assert.deepEqual(input.systemPrompt, blocks);
  assert.match(result.systemPrompt.at(-1), /Use hyprwiki_search before web sources/);
  assert.equal(h.aborts, 0);
  assert.equal(await h.start(event()), undefined);
});

test("custom starts do not inspect prompt or catalog and unrelated starts remain no-ops", async () => {
  setSkills([{ name: "hyprland-local" }]);
  for (const extension of [piExtension, ompExtension]) {
    const h = fixture(extension);
    assert.equal(await h.start({ messageType: "custom", get prompt() { throw new Error("custom prompt read"); }, systemPromptOptions: { skills: [{ name: "hyprland-local" }] } }), undefined);
    assert.equal(h.notifications.length, 0);
    assert.equal(h.aborts, 0);
  }
  setSkills([]);
  assert.equal(await fixture(ompExtension).start(event()), undefined);
});

test("OMP respects admitted skills and active selector global, model and branch settings", async () => {
  const h = fixture(ompExtension, "tui", [{ source: "extension", name: "firstpick-skills" }]);
  const save = (names, profiles = []) => writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ resourceDefaults: { skills: { enabledSkills: names }, modelProfiles: profiles } }));
  setSkills([{ name: "hyprland-local" }]);
  await save([]);
  assert.equal(await h.start(event()), undefined);
  await save(["hyprland-local"]);
  assert.ok(await h.start(event()));
  await save(["hyprland-local"], [{ provider: "fixture", modelId: "probe", skills: { enabledSkills: [] } }]);
  assert.equal(await h.start(event()), undefined);
  h.branch.push({ type: "custom", customType: "webui-skills-config", data: { enabledSkills: ["hyprland-local"] } });
  assert.ok(await h.start(event()));
  h.branch.push({ type: "custom", customType: "webui-skills-config", data: { enabledSkills: [] } });
  assert.equal(await h.start(event()), undefined);
  assert.ok(await h.start(event("hyprctl monitors")), "topic detection survives disabled skill");
  setSkills([]);
  h.branch.length = 0;
  await save(["hyprland-local"]);
  assert.equal(await h.start(event()), undefined, "settings cannot rediscover a native-excluded skill");
  setSkills([{ name: "hyprland-local" }]);
  await save([]);
  assert.ok(await fixture(ompExtension, "rpc", [{ source: "extension", name: "firstpick-skills" }]).start(event()));
  assert.ok(await fixture(ompExtension).start(event()), "inactive selector settings do not filter native catalog");
});

test("Pi retains its string prompt and all six schemas match the OMP entry", async () => {
  const pi = fixture(piExtension), omp = fixture(ompExtension);
  assert.equal(pi.tools.size, 6);
  assert.deepEqual([...omp.tools.keys()], [...pi.tools.keys()]);
  for (const [name, tool] of pi.tools) assert.deepEqual(omp.tools.get(name).parameters, tool.parameters);
  const result = await pi.start({ prompt: "hyprpm plugins", systemPrompt: "PI BASE", systemPromptOptions: { skills: [] } });
  assert.match(result.systemPrompt, /^PI BASE\n\nHyprland local documentation routing:/);
  assert.equal(await pi.start({ prompt: "Explain JSON serialization", systemPrompt: "PI BASE", systemPromptOptions: { skills: [] } }), undefined);
});

test("OMP hidden skills do not route unrelated prompts, while topic detection still works", async () => {
  await writeCorpus(path.join(process.env.HOME, ".hyprwiki"));
  setSkills([{ name: "hyprland-local", hide: true }]);
  const h = fixture(ompExtension);
  assert.equal(await h.start(event()), undefined);
  assert.ok(await h.start(event("Hyprland monitors")));
});

test("an unreadable selector profile disables the skill trigger without losing topic routing", async () => {
  await writeCorpus(path.join(process.env.HOME, ".hyprwiki"));
  setSkills([{ name: "hyprland-local" }]);
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{broken json");
  const h = fixture(ompExtension, "tui", [{ source: "extension", name: "firstpick-skills" }]);
  assert.equal(await h.start(event()), undefined);
  assert.ok(await h.start(event("Hyprland monitors")));
  await rm(path.join(process.env.HOME, ".hyprwiki"), { recursive: true });
  assert.match((await h.start(event("Hyprland monitors"))).message.content, /Run \/hyprwiki-local-setup/);
  assert.equal(h.aborts, 1);
});

test("JSON mode writes missing-corpus setup guidance to stderr", async () => {
  await rm(path.join(process.env.HOME, ".hyprwiki"), { recursive: true, force: true });
  setSkills([]);
  const h = fixture(ompExtension, "json");
  let stderr = "";
  const write = process.stderr.write;
  process.stderr.write = (chunk) => { stderr += chunk; return true; };
  try {
    await h.start(event("Hyprland monitors"));
  } finally {
    process.stderr.write = write;
  }
  assert.equal(h.aborts, 1);
  assert.match(stderr, /Run \/hyprwiki-local-setup/);
});

test("a successful Git update without Markdown does not clear the missing-corpus warning", async () => {
  await rm(path.join(process.env.HOME, ".hyprwiki"), { recursive: true, force: true });
  setSkills([]);
  const git = promisify(execFile);
  const remote = path.join(scratch, "remote");
  await mkdir(remote);
  for (const args of [["init", "-b", "main"], ["config", "user.name", "Fixture"], ["config", "user.email", "fixture@invalid"]]) await git("git", ["-C", remote, ...args]);
  await writeFile(path.join(remote, "README.txt"), "No Markdown corpus.\n");
  await git("git", ["-C", remote, "add", "."]);
  await git("git", ["-C", remote, "commit", "-m", "fixture"]);
  await git("git", ["clone", remote, path.join(process.env.HOME, ".hyprwiki")]);
  const h = fixture(ompExtension);
  await h.start(event("Hyprland monitors"));
  await h.command("hyprwiki-local-setup");
  assert.match(h.notifications.at(-1)[0], /Updated Hyprland Wiki/);
  assert.ok(h.widgets.length > 0);
  assert.ok(h.widgets.every(([, content]) => content !== undefined));
  await writeCorpus(path.join(process.env.HOME, ".hyprwiki"));
  await h.command("hyprwiki-local-setup");
  assert.deepEqual(h.widgets.at(-1), ["hyprland-wiki-local-missing-docs", undefined]);
  await rm(path.join(process.env.HOME, ".hyprwiki"), { recursive: true });
});

test("both hosts warn and abort with explicit setup guidance when the corpus is missing", async () => {
  await rm(path.join(process.env.HOME, ".hyprwiki"), { recursive: true, force: true });
  setSkills([]);
  for (const extension of [piExtension, ompExtension]) {
    const h = fixture(extension);
    const native = extension === ompExtension;
    const result = await h.start({ prompt: "hyprland monitor", systemPrompt: native ? blocks : "PI BASE", systemPromptOptions: { skills: [] } });
    assert.equal(h.aborts, 1);
    assert.equal(h.notifications.length, 1);
    assert.equal(h.notifications[0][1], "warning");
    assert.match(result.message.content, /Run \/hyprwiki-local-setup/);
    if (native) {
      assert.deepEqual(result.systemPrompt.slice(0, -1), blocks);
      assert.equal(h.widgets[0][0], "hyprland-wiki-local-missing-docs");
      assert.match(h.widgets[0][1][0], /Run \/hyprwiki-local-setup/);
      await writeCorpus(path.join(process.env.HOME, ".hyprwiki"));
      await h.start(event("hyprctl monitors"));
      assert.deepEqual(h.widgets.at(-1), ["hyprland-wiki-local-missing-docs", undefined]);
    }
    assert.match(native ? result.systemPrompt.at(-1) : result.systemPrompt, /Do not continue with Hyprland troubleshooting/);
  }
  assert.equal((await readFile(new URL("../skills/hyprland-local/SKILL.md", import.meta.url), "utf8")).includes("Use the local official Hyprland Wiki clone before web sources."), true);
});
