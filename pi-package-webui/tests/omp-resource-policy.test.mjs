import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import registerHelper from "../lib/webui-helper-core.mjs";
import { deniedSkillRead, filterOmpSkillPrompt, filterOmpToolPayload } from "../lib/omp-resources.mjs";

async function fixture({ skills = [], samplingParams = {} } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "omp-policy-"));
  const previousSettings = process.env.PI_WEBUI_SETTINGS_FILE;
  process.env.PI_WEBUI_SETTINGS_FILE = path.join(root, "settings.json");
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "{}");
  const handlers = new Map();
  const commands = new Map();
  const entries = [
    { type: "custom", customType: "webui-tools-config", data: { version: 2, mode: "explicit", enabledTools: ["read"] } },
    { type: "custom", customType: "webui-session-sampling-params-v1", data: { version: 1, samplingParams } },
  ];
  let active = ["read", "write"];
  let aborts = 0;
  const notices = [];
  const pi = {
    events: { on: () => () => {}, emit() {} },
    on(name, handler) { handlers.set(name, [...(handlers.get(name) || []), handler]); },
    registerCommand(name, command) { commands.set(name, command); },
    registerTool() {},
    getAllTools: () => ["read", "write"].map((name) => ({ name })),
    getActiveTools: () => active,
    async setActiveTools(names) { active = names; },
    appendEntry(customType, data) { entries.push({ type: "custom", customType, data }); },
    getCommands: () => [],
  };
  const ctx = {
    mode: "rpc", cwd: root, hasUI: true,
    model: { provider: "fixture", id: "fixture", api: "anthropic-messages", reasoning: true },
    thinkingLevel: "high",
    sessionManager: { getBranch: () => entries },
    isIdle: () => true,
    abort() { aborts += 1; },
    ui: { notify: (message) => notices.push(message), setStatus() {} },
  };
  registerHelper(pi, { host: "omp", getSkills: () => skills,
    filterSkillPrompt: filterOmpSkillPrompt, filterToolPayload: filterOmpToolPayload, deniedSkillRead });
  const fire = async (name, event = {}) => {
    let result;
    for (const handler of handlers.get(name) || []) result = await handler(event, ctx);
    return result;
  };
  await fire("session_start");
  return { ctx, notices, fire, aborts: () => aborts,
    refresh: () => commands.get("webui-helper").handler(JSON.stringify({ requestId: "poll", action: "tools-state", payload: {} }), ctx),
    async close() {
      await fire("session_shutdown");
      if (previousSettings === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
      else process.env.PI_WEBUI_SETTINGS_FILE = previousSettings;
      await rm(root, { recursive: true, force: true });
    },
  };
}

await test("unsupported saved sampling retains the OMP tool declaration filter", async () => {
  const f = await fixture({ samplingParams: { top_p: 0.9 } });
  try {
    const payload = { tools: [{ name: "read" }, { name: "write" }], messages: [] };
    const result = await f.fire("before_provider_request", { payload });
    assert.deepEqual(result?.tools, [{ name: "read" }]);
    assert.deepEqual(payload.tools, [{ name: "read" }, { name: "write" }], "provider input is immutable");
  } finally { await f.close(); }
});

await test("hidden OMP skills stay out of the agent prompt and contextual notices", async () => {
  const f = await fixture({ skills: [
    { name: "hidden", description: "Hidden skill", filePath: "/fixture/hidden/SKILL.md", hide: true },
    { name: "visible", description: "Visible skill", filePath: "/fixture/visible/SKILL.md" },
  ] });
  try {
    const prompt = await f.fire("before_agent_start", { systemPrompt: ["Static head", "<skills></skills>"] });
    assert.deepEqual(prompt.systemPrompt, ["Static head", "<skills>\n<skill name=\"visible\">\nVisible skill\n</skill>\n</skills>"]);
    const context = await f.fire("context", { messages: [{ role: "custom", customType: "skill-notice", content: "old catalog" }] });
    assert.doesNotMatch(context.messages[0].content, /hidden/);
    assert.equal(filterOmpSkillPrompt("<skills></skills>", [{ name: "hidden", hide: true }]), "");
  } finally { await f.close(); }
});

await test("resource polling can overlap provider preparation without aborting valid work", async () => {
  const f = await fixture();
  try {
    const [result] = await Promise.all([
      f.fire("before_provider_request", { payload: { tools: [{ name: "read" }, { name: "write" }] } }),
      f.refresh(),
    ]);
    assert.equal(f.aborts(), 0);
    assert.deepEqual(result.tools, [{ name: "read" }]);
    assert.ok(f.notices.some((notice) => notice.includes('"requestId":"poll","ok":true')));
  } finally { await f.close(); }
});

await test("concurrent enabled tool calls do not invalidate each other's policy refresh", async () => {
  const f = await fixture();
  try {
    const results = await Promise.all([1, 2].map(() => f.fire("tool_call", { toolName: "read", input: { path: "/fixture/ordinary.txt" } })));
    assert.ok(results.every((result) => result?.block !== true), JSON.stringify(results));
    assert.equal(f.aborts(), 0);
  } finally { await f.close(); }
});
