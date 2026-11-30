import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import wikiTools from "../index.ts";
import nativeWikiTools from "../omp.ts";

const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "wiki-scaffold-test-"));
after(() => fs.rm(scratch, { recursive: true, force: true }));
const fixture = (native = false) => {
  const commands = new Map(), tools = new Map(), notices = [], reviews = [], hooks = new Map();
  const api = { on: (n, h) => hooks.set(n, h), registerCommand: (n, c) => commands.set(n, c), registerTool: t => tools.set(t.name, t), sendUserMessage: (...v) => reviews.push(v) };
  (native ? nativeWikiTools : wikiTools)(api);
  const ctx = { cwd: scratch, hasUI: false, ui: { notify: (...v) => notices.push(v) }, isIdle: () => true };
  return { commands, tools, notices, reviews, hooks, ctx, call: (name, params) => tools.get(name).execute("fixture", params, undefined, undefined, ctx) };
};
const bytes = async dir => {
  const files = await fs.readdir(dir, { recursive: true });
  const result = {};
  for (const name of files.sort()) if ((await fs.stat(path.join(dir, name))).isFile()) result[name] = await fs.readFile(path.join(dir, name), "utf8");
  return result;
};

test("native entry retains four commands/tools and serializes native mutations", () => {
  const h = fixture(true);
  assert.deepEqual([...h.commands.keys()], ["wiki-templates", "wiki-create", "wiki-update", "wiki-validate"]);
  assert.deepEqual([...h.tools.keys()], ["list_wiki_templates", "create_wiki", "update_wiki", "validate_wiki"]);
  for (const tool of h.tools.values()) assert.equal(tool.concurrency, "exclusive");
});

test("dry run writes nothing; create refuses an existing directory; update previews then explicitly applies", async () => {
  const h = fixture(), targetDir = path.join(scratch, "safe-target");
  const spec = { topicName: "Amber", targetDir };
  const preview = (await h.call("create_wiki", { ...spec, dryRun: true })).details;
  assert.ok(preview.plan.some(p => p.target.endsWith("omp.ts")));
  await assert.rejects(fs.access(targetDir));
  await h.call("create_wiki", spec);
  const original = await bytes(targetDir);
  await assert.rejects(h.call("create_wiki", spec), /Target already exists/);
  assert.deepEqual(await bytes(targetDir), original);
  await fs.writeFile(path.join(targetDir, "README.md"), "custom bytes\n");
  const custom = await bytes(targetDir);
  assert.equal((await h.call("update_wiki", { ...spec, overwrite: true })).details.dryRun, true);
  assert.deepEqual(await bytes(targetDir), custom);
  await h.call("update_wiki", { ...spec, dryRun: false });
  assert.deepEqual(await bytes(targetDir), custom);
  await h.call("update_wiki", { ...spec, dryRun: false, overwrite: true });
  assert.deepEqual(await bytes(targetDir), original);
  assert.equal((await h.call("validate_wiki", { targetDir })).details.ok, true);
  const manifest = JSON.parse(original["package.json"]);
  assert.deepEqual(manifest.pi, { extensions: ["./index.ts"], skills: ["./skills"] });
  assert.deepEqual(manifest.omp, { extensions: ["./omp.ts"], skills: ["./skills"] });
  for (const name of ["omp.ts", "TECHNICAL.md", "DEVELOPMENT.md"]) assert.ok(manifest.files.includes(name));
  for (const name of ["skills/amber-local/SKILL.md", "references/scaffold-checklist.md", "references/evaluation.md"]) assert.ok(original[name]);
  await fs.rm(path.join(targetDir, "omp.ts"));
  const broken = (await h.call("validate_wiki", { targetDir })).details;
  assert.equal(broken.ok, false);
  assert.equal(broken.checks.find(c => c.name === "omp extension entries").ok, false);
});

test("command review is explicit for unattended creation and absent on dry runs/cancel", async () => {
  const h = fixture();
  const create = h.commands.get("wiki-create").handler;
  for (const [name, flags, reviews] of [["unattended", "--yes --no-agent-review", 0], ["dry", "--yes --agent-review --dry-run", 0], ["review", "--yes --agent-review", 1]]) {
    await create(`Amber --target-dir ${name} ${flags}`, h.ctx);
    assert.equal(h.reviews.length, reviews);
  }
  assert.match(h.reviews[0][0], /Actively inspect and finish/);
  const ui = { ...h.ctx.ui, input: async () => "Amber", select: async () => undefined };
  await create("", { ...h.ctx, hasUI: true, ui });
  assert.equal(h.reviews.length, 1);
  assert.match(h.notices.at(-1)[0], /cancelled/);
});

test("generated native routing preserves array blocks without Pi prompt options, and real lookup returns source text", async () => {
  const docsPath = path.join(scratch, "corpus"); await fs.mkdir(docsPath);
  const page = path.join(docsPath, "routing.md");
  await fs.writeFile(page, "# Amber routing\n\n## Recovery\nThe amber relay uses port 7319.\n");
  const h = fixture(), targetDir = path.join(scratch, "generated");
  await h.call("create_wiki", { topicName: "Amber", targetDir, docsPath });
  const typeboxUrl = import.meta.resolve("typebox");
  const resourceUrl = import.meta.resolve("@firstpick/pi-utils/resource-management");
  // Only the native catalog is a double; generated parsing, cache and lookup are real.
  registerHooks({ resolve(name, ctx, next) {
    if (name === "@oh-my-pi/pi-coding-agent") return { shortCircuit: true, url: "data:text/javascript,export const getActiveSkills=()=>globalThis.__wikiActiveSkills??[];" };
    if (name === "typebox") return { shortCircuit: true, url: typeboxUrl };
    if (name === "@firstpick/pi-utils/resource-management") return { shortCircuit: true, url: resourceUrl };
    return next(name, ctx);
  } });
  const { default: native } = await import(path.join(targetDir, "omp.ts"));
  const hooks = new Map(), tools = new Map();
  const api = { on: (n, f) => hooks.set(n, f), registerTool: t => tools.set(t.name, t), registerCommand() {}, sendMessage() {} };
  const ctx = { hasUI: false, abort() { throw Error("Unexpected abort"); }, ui: { notify() {} } };
  native(api);
  const blocks = ["STATIC A", "STATIC B"];
  const result = await hooks.get("before_agent_start")({ prompt: "Amber relay?", systemPrompt: blocks }, ctx);
  assert.deepEqual(result.systemPrompt.slice(0, 2), blocks);
  assert.equal(result.systemPrompt.length, 3);
  assert.deepEqual(blocks, ["STATIC A", "STATIC B"]);
  assert.match(result.systemPrompt[2], /amber_wiki_search/);
  assert.equal(await hooks.get("before_agent_start")({ prompt: "unrelated", systemPrompt: blocks }, ctx), undefined);
  const search = await tools.get("amber_wiki_search").execute("s", { query: "relay" });
  assert.match(search.content[0].text, /routing.md/);
  const extract = await tools.get("amber_wiki_extract").execute("e", { page: "Amber routing", section: "Recovery" });
  assert.match(extract.content[0].text, /port 7319/);
  assert.ok(extract.content[0].text.includes(page));
  await fs.rm(docsPath, { recursive: true });
  assert.deepEqual(await hooks.get("input")({ text: "Amber relay?", source: "interactive" }, ctx), { handled: true });
  assert.equal(await hooks.get("input")({ text: "/amber-wiki-local-setup", source: "interactive" }, ctx), undefined);
  const { default: piEntry } = await import(path.join(targetDir, "index.ts"));
  piEntry(api);
  await fs.mkdir(docsPath); await fs.writeFile(page, "# Amber routing\n\n## Recovery\nThe amber relay uses port 7319.\n");
  const pi = await hooks.get("before_agent_start")({ prompt: "Amber?", systemPrompt: "PI BASE", systemPromptOptions: { skills: [] } }, ctx);
  assert.match(pi.systemPrompt, /^PI BASE\n\nAmber Wiki local documentation routing:/);
});

test("native lifecycle invalidates an open create dialog before files or a review can be written", async () => {
  for (const event of ["session_switch", "session_tree", "session_branch", "session_clear", "session_shutdown"]) {
    const h = fixture(true), targetDir = path.join(scratch, "stale-" + event);
    let answer, opened;
    const ready = new Promise(resolve => { opened = resolve; });
    const ui = { ...h.ctx.ui, select: async () => { opened(); return new Promise(resolve => { answer = resolve; }); } };
    const pending = h.commands.get("wiki-create").handler(`Amber --target-dir ${targetDir}`, { ...h.ctx, hasUI: true, ui });
    await ready;
    h.hooks.get(event)?.();
    answer("Create + queue agent review");
    await pending;
    await assert.rejects(fs.access(targetDir), { code: "ENOENT" });
    assert.equal(h.reviews.length, 0);
    assert.match(h.notices.at(-1)[0], /cancelled/);
  }
});

test("native manifest entries must be nonempty files contained in the generated package", async () => {
  const h = fixture(), targetDir = path.join(scratch, "entry-validation");
  await h.call("create_wiki", { topicName: "Amber", targetDir });
  const manifestPath = path.join(targetDir, "package.json"), manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  const outside = path.join(scratch, "outside-entry.ts");
  await fs.writeFile(outside, "export default function() {}\n");
  await fs.symlink(outside, path.join(targetDir, "escape.ts"));
  for (const entry of ["", " ", ".", "./skills", "../outside-entry.ts", "./escape.ts", "./missing.ts"]) {
    manifest.omp.extensions = [entry];
    await fs.writeFile(manifestPath, JSON.stringify(manifest));
    const result = (await h.call("validate_wiki", { targetDir })).details;
    assert.equal(result.checks.find(c => c.name === "omp extension entries").ok, false, entry);
    assert.equal(result.ok, false, entry);
  }
  manifest.omp.extensions = ["./omp.ts"];
  await fs.writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal((await h.call("validate_wiki", { targetDir })).details.ok, true);
  assert.equal(await fs.readFile(outside, "utf8"), "export default function() {}\n");
});

test("generated routing respects global, model, branch and unreadable TUI skill selections", async () => {
  const h = fixture(), targetDir = path.join(scratch, "selection"), docsPath = path.join(scratch, "selection-docs");
  await fs.mkdir(docsPath); await fs.writeFile(path.join(docsPath, "page.md"), "# Amber\n\nLocal fixture.\n");
  await h.call("create_wiki", { topicName: "Amber", targetDir, docsPath });
  const { default: native } = await import(path.join(targetDir, "omp.ts"));
  const hooks = new Map(), branch = [];
  const api = { on: (n, f) => hooks.set(n, f), registerTool() {}, registerCommand() {}, sendMessage() {}, getCommands: () => [{ name: "firstpick-skills", source: "extension" }] };
  const ctx = { mode: "tui", hasUI: true, model: { provider: "fixture", id: "selected" }, sessionManager: { getBranch: () => branch }, ui: { notify() {}, setWidget() {} }, abort() {} };
  globalThis.__wikiActiveSkills = [{ name: "amber-local", hide: false }];
  const previous = process.env.PI_WEBUI_SETTINGS_FILE;
  process.env.PI_WEBUI_SETTINGS_FILE = path.join(scratch, "profiles.json");
  native(api);
  try {
    for (const config of [
      { resourceDefaults: { skills: { enabledSkills: [] } } },
      { resourceDefaults: { modelProfiles: [{ provider: "fixture", modelId: "selected", skills: { enabledSkills: [] } }] } },
    ]) {
      await fs.writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify(config));
      assert.equal(await hooks.get("before_agent_start")({ prompt: "Explain JSON serialization", systemPrompt: ["BASE"] }, ctx), undefined);
    }
    await fs.writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{}");
    branch.push({ type: "custom", customType: "webui-skills-config", data: { enabledSkills: [] } });
    assert.equal(await hooks.get("before_agent_start")({ prompt: "Explain JSON serialization", systemPrompt: ["BASE"] }, ctx), undefined);
    branch[0].data.enabledSkills = ["amber-local"];
    await fs.writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{broken");
    assert.equal(await hooks.get("before_agent_start")({ prompt: "Explain JSON serialization", systemPrompt: ["BASE"] }, ctx), undefined);
    assert.ok(await hooks.get("before_agent_start")({ prompt: "Amber docs", systemPrompt: ["BASE"] }, ctx));
    await fs.rm(docsPath, { recursive: true });
    assert.equal(await hooks.get("input")({ text: "Explain JSON serialization", source: "interactive" }, ctx), undefined);
  } finally {
    delete globalThis.__wikiActiveSkills;
    if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE; else process.env.PI_WEBUI_SETTINGS_FILE = previous;
  }
});

test("successful local setup clears a missing-docs widget only after readable docs exist", async () => {
  const h = fixture(), targetDir = path.join(scratch, "recovery"), docsPath = path.join(scratch, "recovery-docs"), repo = path.join(scratch, "local-repo");
  await fs.mkdir(repo);
  const git = args => execFileSync("git", args, { cwd: repo, env: { ...process.env, GIT_ALLOW_PROTOCOL: "file" }, stdio: "pipe" });
  git(["init", "-q"]); git(["-c", "user.name=Fixture", "-c", "user.email=fixture@local", "commit", "--allow-empty", "-qm", "Empty docs"]);
  await h.call("create_wiki", { topicName: "Amber", targetDir, docsPath, repoUrl: `file://${repo}` });
  const { default: native } = await import(path.join(targetDir, "omp.ts"));
  const hooks = new Map(), commands = new Map(), widgets = [];
  native({ on: (n, f) => hooks.set(n, f), registerTool() {}, registerCommand: (n, c) => commands.set(n, c), sendMessage() {} });
  const ctx = { hasUI: true, abort() {}, ui: { notify() {}, setWidget: (...v) => widgets.push(v), setStatus() {} } };
  await hooks.get("before_agent_start")({ prompt: "Amber docs", systemPrompt: ["BASE"] }, ctx);
  assert.ok(widgets.at(-1)[1]);
  const previous = process.env.GIT_ALLOW_PROTOCOL; process.env.GIT_ALLOW_PROTOCOL = "file";
  const setup = [...commands.entries()].find(([name]) => name.endsWith("-wiki-local-setup"))[1];
  try {
    await setup.handler("", ctx);
    assert.ok(widgets.at(-1)[1], "An empty checkout must keep the warning");
    await fs.writeFile(path.join(repo, "page.md"), "# Amber\n\nReadable local corpus.\n");
    git(["add", "page.md"]); git(["-c", "user.name=Fixture", "-c", "user.email=fixture@local", "commit", "-qm", "Add docs"]);
    await setup.handler("", ctx);
    assert.equal(widgets.at(-1)[1], undefined);
  } finally {
    if (previous === undefined) delete process.env.GIT_ALLOW_PROTOCOL; else process.env.GIT_ALLOW_PROTOCOL = previous;
  }
});

test("npm archive excludes contributor fixture scripts", async () => {
  const manifest = JSON.parse(await fs.readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.files.includes("tests"), false);
});
