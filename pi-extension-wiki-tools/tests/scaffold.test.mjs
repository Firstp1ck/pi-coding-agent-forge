import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { after, test } from "node:test";
import wikiTools from "../index.ts";
import nativeWikiTools from "../omp.ts";

const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "wiki-scaffold-test-"));
after(() => fs.rm(scratch, { recursive: true, force: true }));
const fixture = (native = false) => {
  const commands = new Map(), tools = new Map(), notices = [], reviews = [];
  const api = { registerCommand: (n, c) => commands.set(n, c), registerTool: t => tools.set(t.name, t), sendUserMessage: (...v) => reviews.push(v) };
  (native ? nativeWikiTools : wikiTools)(api);
  const ctx = { cwd: scratch, hasUI: false, ui: { notify: (...v) => notices.push(v) }, isIdle: () => true };
  return { commands, tools, notices, reviews, ctx, call: (name, params) => tools.get(name).execute("fixture", params, undefined, undefined, ctx) };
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
  // Only the native catalog is a double; generated parsing, cache and lookup are real.
  registerHooks({ resolve(name, ctx, next) {
    if (name === "@oh-my-pi/pi-coding-agent") return { shortCircuit: true, url: "data:text/javascript,export const getActiveSkills=()=>[];" };
    if (name === "typebox") return { shortCircuit: true, url: typeboxUrl };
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
