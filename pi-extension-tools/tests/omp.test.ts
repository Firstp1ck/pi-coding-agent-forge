import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { filterOmpToolPayload } from "../src/omp-tool-payload.ts";
import { registerToolsExtension, toolSourceLabel } from "../src/tools-extension.ts";

const previous = process.env.PI_WEBUI_SETTINGS_FILE;
let directory: string;
afterEach(async () => {
  if (previous === undefined) delete process.env.PI_WEBUI_SETTINGS_FILE;
  else process.env.PI_WEBUI_SETTINGS_FILE = previous;
  if (directory) await rm(directory, { recursive: true, force: true });
});

test("OMP uses its own command and provenance labels", () => {
  let command = "";
  registerToolsExtension({ on() {} } as never, {
    host: "OMP", commandName: "firstpick-tools",
    registerCommand: (_api, config) => { command = config.commandName; },
  });
  expect(command).toBe("firstpick-tools");
  expect(toolSourceLabel({ sourceInfo: { source: "builtin" } } as never, "OMP")).toBe("OMP built-in");
  expect(toolSourceLabel({ sourceInfo: { source: "extension", path: "/fixture/example.ts" } } as never, "OMP")).toBe("/fixture/example.ts");
});

test("filters supported provider declarations without changing tool history or unnamed host directives", () => {
  const messages = [{ role: "tool", name: "denied", content: "historical result" }];
  const payload = { tools: [{ function: { name: "read" } }, { function: { name: "denied" } },
    { type: "web_search" }, { name: "denied" }], messages };
  const original = structuredClone(payload);
  expect(filterOmpToolPayload(payload, (name) => name === "read")).toEqual({
    tools: [{ function: { name: "read" } }, { type: "web_search" }], messages,
  });
  expect(payload).toEqual(original);
  expect(filterOmpToolPayload({ request: { tools: [{ functionDeclarations: [{ name: "read" }, { name: "denied" }] }] } },
    (name) => name === "read")).toEqual({ request: { tools: [{ functionDeclarations: [{ name: "read" }] }] } });
  expect(filterOmpToolPayload({ config: { tools: [{ functionDeclarations: [{ name: "denied" }] }] } },
    () => false)).toEqual({ config: { tools: [] } });
});

test("awaits OMP activation, retains ambient tools and last-good policy, and blocks ordinary reactivation", async () => {
  directory = await mkdtemp(path.join(tmpdir(), "omp-tools-"));
  process.env.PI_WEBUI_SETTINGS_FILE = path.join(directory, "settings.json");
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ resourceDefaults: { tools: { enabledTools: ["read", "late"] } } }));
  const handlers = new Map<string, Function>();
  const available = new Map(["read", "denied", "report_issue"].map((name) => [name, "builtin"]));
  let active = [...available.keys()];
  let errors = 0;
  registerToolsExtension({
    on: (event: string, handler: Function) => handlers.set(event, handler),
    getAllTools: () => [...available].map(([name, source]) => ({ name, sourceInfo: { source } })),
    getActiveTools: () => [...active],
    setActiveTools: async (names: string[]) => {
      await Bun.sleep(1);
      active = [...new Set([...names, "report_issue"])];
    },
  } as never, { host: "OMP", commandName: "firstpick-tools", registerCommand() {}, filterRequest: filterOmpToolPayload });
  const ctx = { mode: "tui", model: { provider: "fixture", id: "a" }, sessionManager: { getBranch: () => [] }, ui: { notify: () => errors++ } };
  const emit = (event: string, data = {}) => handlers.get(event)?.(data, ctx);
  await emit("session_start");
  expect(active).toEqual(["read", "report_issue"]);
  available.set("late", "extension"); active.push("late", "denied");
  const result = await emit("before_provider_request", { payload: { tools: ["read", "late", "denied", "report_issue"].map((name) => ({ name })) } });
  expect(result.tools.map((tool: { name: string }) => tool.name)).toEqual(["read", "late", "report_issue"]);
  expect(active).toEqual(["read", "report_issue", "late"]);
  active = active.filter((name) => name !== "late");
  await emit("context");
  expect(active).not.toContain("late");
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, "invalid JSON");
  await emit("session_tree");
  expect(errors).toBe(1);
  expect(await emit("tool_call", { toolName: "denied" })).toMatchObject({ block: true, reason: expect.stringContaining("/firstpick-tools") });
  expect(await emit("tool_call", { toolName: "report_issue" })).toBeUndefined();
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ resourceDefaults: {
    tools: { enabledTools: ["read"] }, modelProfiles: [{ provider: "fixture", modelId: "b", tools: { enabledTools: [] } }],
  } }));
  ctx.model = { provider: "fixture", id: "b" };
  const systemPrompt = ["static host instructions", "<project-context>fixture</project-context>"];
  expect(await emit("before_agent_start", { systemPrompt })).toEqual({ systemPrompt });
  expect(active).toEqual(["report_issue"]);
  ctx.model = { provider: "fixture", id: "a" };
  expect(await emit("before_agent_start", { systemPrompt })).toEqual({ systemPrompt });
  expect(active).toEqual(["read", "report_issue"]);
  active = ["report_issue"];
  expect(await emit("before_agent_start", { systemPrompt })).toBeUndefined();
  expect(active).toEqual(["report_issue"]);
  // An extension lookalike has no ambient exception.
  available.set("resolve", "extension"); active.push("resolve");
  expect(await emit("tool_call", { toolName: "resolve" })).toMatchObject({ block: true });
  await emit("session_shutdown");
  expect(await emit("tool_call", { toolName: "denied" })).toBeUndefined();
});


test("OMP branch navigation restores the selection from the active branch", async () => {
  directory = await mkdtemp(path.join(tmpdir(), "omp-tools-branch-"));
  process.env.PI_WEBUI_SETTINGS_FILE = path.join(directory, "profiles.json");
  await writeFile(process.env.PI_WEBUI_SETTINGS_FILE, JSON.stringify({ resourceDefaults: { tools: { enabledTools: ["read", "bash"] } } }));
  let active = ["read", "bash"];
  let branch = [{ type: "custom", customType: "webui-tools-config", data: { enabledTools: ["read"] } }];
  const handlers = new Map<string, Function>();
  const api = { on: (name, handler) => handlers.set(name, handler), getActiveTools: () => active,
    getAllTools: () => ["read", "bash"].map(name => ({ name, sourceInfo: { source: "builtin" } })),
    setActiveTools: async names => { active = [...names]; } };
  registerToolsExtension(api as never, { host: "OMP", commandName: "firstpick-tools", registerCommand() {} });
  const ctx = { mode: "tui", model: { provider: "fixture", id: "same" }, sessionManager: { getBranch: () => branch }, ui: { notify() {} } };
  await handlers.get("session_start")?.({}, ctx);
  expect(active).toEqual(["read"]);
  branch = [];
  await handlers.get("session_branch")?.({}, ctx);
  await handlers.get("before_agent_start")?.({ systemPrompt: ["native prompt"] }, ctx);
  expect(active).toEqual(["read", "bash"]);
  expect(await handlers.get("tool_call")?.({ toolName: "bash" }, ctx)).toBeUndefined();
  await handlers.get("session_shutdown")?.({}, ctx);
  active = [];
  await handlers.get("session_switch")?.({}, ctx);
  expect(active).toEqual([]);
});
