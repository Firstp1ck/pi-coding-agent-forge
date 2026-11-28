import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filterOmpSkillPrompt, loadedOmpSkills, setupOmpSkills, skillForRead } from "../omp-skills";

const roots: string[] = [];
const original = process.env.PI_WEBUI_SETTINGS_FILE;
afterEach(() => {
  if (original === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
  else process.env.PI_WEBUI_SETTINGS_FILE = original;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

async function fixture(selection: string[] | null = ["alpha"], mode = "tui", initialFailure = false, targets?: (input: string, cwd: string) => Promise<string[]>) {
  const root = mkdtempSync(join(tmpdir(), "omp-skills-policy-"));
  roots.push(root);
  const settings = join(root, "profiles.json");
  process.env.PI_WEBUI_SETTINGS_FILE = settings;
  const defaults = (names: string[] | null, profiles = []) => writeFileSync(settings, JSON.stringify({ resourceDefaults: {
    skills: { enabledSkills: names }, modelProfiles: profiles,
  } }));
  defaults(selection);
  if (initialFailure) writeFileSync(settings, "{bad json");
  let skills = ["alpha", "beta", "manual"].map((name) => {
    const baseDir = join(root, name);
    mkdirSync(baseDir);
    const filePath = join(baseDir, "SKILL.md");
    writeFileSync(filePath, `${name} instructions`);
    return { name, description: `${name} skill`, baseDir, filePath, source: "native:user", hide: name === "manual" };
  });
  const hooks = new Map<string, Function>();
  const notices: string[] = [];
  let config;
  let branch = [];
  const ctx = { mode, cwd: root, model: { provider: "fixture", id: "one" },
    sessionManager: { getBranch: () => branch, getSessionId: () => "fixture-session" },
    ui: { notify: (message) => notices.push(message) } };
  const api = { on: (name, handler) => hooks.set(name, handler),
    getCommands: () => skills.map((skill) => ({ name: `skill:${skill.name}`, path: skill.filePath, source: "skill" })),
  };
  setupOmpSkills(api as never, () => skills, (_pi, value) => { config = value; }, targets);
  const emit = (name: string, event = {}) => hooks.get(name)?.(event, ctx);
  const prompt = async () => (await emit("before_agent_start", { systemPrompt: ["prefix\n<skills>\n- alpha\n- beta\n</skills>\nother policy"] }))?.systemPrompt.join("\n");
  await emit("session_start");
  return { root, settings, skills, config, ctx, emit, prompt, defaults, notices,
    setSkills: (next) => { skills = next; }, setBranch: (next) => { branch = next; } };
}

test("reads OMP command.path without Pi sourceInfo and retains native hide metadata", () => {
  const existing = { name: "manual", hide: true, filePath: "/manual/SKILL.md", baseDir: "/manual", source: "native", description: "Hidden" };
  const loaded = loadedOmpSkills([existing], [
    { source: "skill", name: "skill:linked", path: "/package/skills/SKILL.md", description: "Linked skill" },
    { source: "skill", name: "skill:manual", path: existing.filePath },
  ] as never);
  expect(loaded.map((skill) => skill.name)).toEqual(["linked", "manual"]);
  expect(loaded[1].hide).toBe(true);
});

test("only host-admitted catalog is visible, and explicit selection cannot rediscover missing skills", async () => {
  const h = await fixture(["alpha", "unavailable"]);
  h.setSkills([h.skills[0]]);
  expect(await h.config.getVisibleNames(h.ctx)).toEqual(["alpha"]);
  expect(await h.config.getEnabledNames(h.ctx)).toEqual(["alpha", "unavailable"]);
  for (const name of ["beta", "unavailable"]) {
    expect(await h.emit("input", { text: `/skill:${name}` })).toEqual({ handled: true });
    expect(await h.emit("tool_call", { toolName: "read", input: { path: `skill://${name}` } })).toMatchObject({ block: true });
  }
});

test("filter preserves prompt parts, escapes metadata, and removes disabled names", async () => {
  const h = await fixture();
  const value = await h.prompt();
  expect(value).toContain('<skill name="alpha">');
  expect(value).not.toContain("beta");
  expect(value).toContain("other policy");
  expect(filterOmpSkillPrompt("<skills>old</skills>", [{ name: "a", description: "<policy>&", } as never])).toContain("&lt;policy&gt;&amp;");
});

test("session explicit empty wins over model/global; inherit restores exact-model selection", async () => {
  const h = await fixture();
  h.defaults(["alpha"], [{ provider: "fixture", modelId: "one", skills: { enabledSkills: ["beta"] } }] as never);
  expect(await h.prompt()).toContain('name="beta"');
  h.setBranch([{ type: "custom", customType: "webui-skills-config", data: { version: 2, mode: "explicit", enabledSkills: [] } }]);
  expect(await h.prompt()).not.toContain("<skills>");
  h.setBranch([{ type: "custom", customType: "webui-skills-config", data: { version: 2, mode: "inherit" } }]);
  expect(await h.prompt()).toContain('name="beta"');
  h.ctx.model.id = "two";
  expect(await h.prompt()).toContain('name="alpha"');
});

test("legacy disabled pins inherit runtime growth and manual skills stay explicitly accessible", async () => {
  const h = await fixture(null);
  h.setBranch([{ type: "custom", customType: "webui-skills-config", data: { disabledSkills: ["beta"] } }]);
  const prompt = await h.prompt();
  expect(prompt).toContain('name="alpha"');
  expect(prompt).not.toContain('name="beta"');
  expect(prompt).not.toContain('name="manual"');
  expect(await h.emit("input", { text: "/skill:manual" })).toBeUndefined();
  h.setSkills([...h.skills, { ...h.skills[0], name: "new" }]);
  expect(await h.prompt()).toContain('name="new"');
});

test("blocks initial and inline disabled commands while leaving local execution alone", async () => {
  const h = await fixture();
  for (const text of ["/skill:beta", "Please apply /skill:beta now"])
    expect(await h.emit("input", { text })).toEqual({ handled: true });
  for (const text of ["/skill:alpha arguments", "! echo /skill:beta", "/other /skill:beta"])
    expect(await h.emit("input", { text })).toBeUndefined();
});

test("disabled skill URI, raw paths, symlinks and references are denied; selected references work", async () => {
  const h = await fixture();
  const link = join(h.root, "alias");
  symlinkSync(h.skills[1].baseDir, link, "dir");
  for (const path of ["skill://beta", "SKILL://beta", "skill://beta/references/guide.md", h.skills[1].filePath, join(link, "SKILL.md")])
    expect(await h.emit("tool_call", { toolName: "read", input: { path } })).toMatchObject({ block: true });
  expect(await h.emit("tool_call", { toolName: "read", input: { path: "skill://alpha/references/guide.md" } })).toBeUndefined();
  expect(await h.emit("tool_call", { toolName: "read", input: { path: join(h.root, "ordinary.txt") } })).toBeUndefined();
  expect(skillForRead("skill://pkg/beta/guide.md", [{ ...h.skills[1], name: "pkg/beta" }], h.root)).toMatchObject({ name: "pkg/beta" });
});

test("read failure retains matching last-good policy and fails closed after a model change", async () => {
  const h = await fixture();
  writeFileSync(h.settings, "{bad json");
  expect(await h.prompt()).toContain('name="alpha"');
  expect(await h.emit("input", { text: "/skill:beta" })).toEqual({ handled: true });
  h.ctx.model.id = "two";
  expect(await h.prompt()).not.toContain("<skills>");
  expect(await h.emit("input", { text: "/skill:alpha" })).toEqual({ handled: true });
  expect(h.notices.join(" ")).toContain("could not be read");
  h.defaults(["beta"]);
  expect(await h.prompt()).toContain('name="beta"');
});

test("OMP RPC ownership stays inactive and no profile draft writes occur", async () => {
  const h = await fixture([], "rpc");
  const before = readFileSync(h.settings, "utf8");
  expect(await h.emit("before_agent_start", { systemPrompt: ["<skills>unchanged</skills>"] })).toBeUndefined();
  expect(await h.emit("input", { text: "/skill:alpha" })).toBeUndefined();
  expect(readFileSync(h.settings, "utf8")).toBe(before);
  expect(h.config.commandName).toBe("firstpick-skills");
});

test("host skill notices obey current selection without erasing historical explicit instruction bodies", async () => {
  const h = await fixture();
  const historical = { role: "custom", customType: "skill-prompt", content: "Previously invoked beta instructions" };
  const event = { messages: [historical, { role: "custom", customType: "skill-notice", content: "Now available: beta" },
    { role: "custom", customType: "skillful-notice", content: "<skills>beta</skills>" }] };
  const result = await h.emit("context", event);
  expect(result.messages[0]).toBe(historical);
  for (const message of result.messages.slice(1)) {
    expect(message.content).toContain('name="alpha"');
    expect(message.content).not.toContain("beta");
  }
});

test("read failure cannot reuse last-good selection after context changes inside error reporting", async () => {
  const h = await fixture();
  writeFileSync(h.settings, "{bad json");
  h.ctx.ui.notify = () => { h.ctx.model = { provider: "fixture", id: "changed" }; };
  expect(await h.prompt()).not.toContain("<skills>");
});


test("an unreadable first policy denies native skill filesystem reads before any last-good selection exists", async () => {
  const h = await fixture(["alpha"], "tui", true);
  expect(await h.prompt()).not.toContain("<skills>");
  expect(await h.emit("tool_call", { toolName: "read", input: { path: h.skills[0].filePath } })).toMatchObject({ block: true });
  expect(await h.emit("tool_call", { toolName: "read", input: { path: "skill://alpha/references/guide.md" } })).toMatchObject({ block: true });
});


test("a model change during native read-target parsing blocks stale authorization", async () => {
  let changeModel = () => {};
  const h = await fixture(["alpha"], "tui", false, async (input) => { changeModel(); return [input]; });
  changeModel = () => { h.ctx.model = { provider: "fixture", id: "different" }; };
  expect(await h.emit("tool_call", { toolName: "read", input: { path: "skill://alpha" } })).toMatchObject({ block: true, reason: expect.stringContaining("selection changed") });
});


test("session selector refreshes the current model before seeding its draft", async () => {
  const h = await fixture();
  h.defaults(["alpha"], [{ provider: "fixture", modelId: "two", skills: { enabledSkills: ["beta"] } }] as never);
  h.ctx.model.id = "two";
  await h.config.getVisibleNames(h.ctx);
  expect(await h.config.getEnabledNames(h.ctx)).toEqual(["beta"]);
});
