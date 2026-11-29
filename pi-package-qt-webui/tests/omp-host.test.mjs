import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { createPiSession } from "../lib/backend/pi-session.mjs";
import { agentHost, hostEnvironment } from "../lib/backend/agent-host.mjs";
import { parseLauncherArgs, prepareLaunch } from "../lib/launcher.mjs";
import { settingsDirectory } from "../lib/backend/settings.mjs";
import { stateDirectory } from "../lib/backend/store.mjs";
import { createSessionCatalog } from "../lib/backend/sessions-index.mjs";
import registerHelper, { RESPONSE_PREFIX } from "../lib/pi-extension/helper-core.mjs";
import { deniedSkillRead, filterOmpSkillPrompt, filterOmpToolPayload } from "@firstpick/pi-package-webui/lib/omp-resources.mjs";

test("the existing Pi launcher stays the default and OMP selection is explicit", () => {
  assert.deepEqual(parseLauncherArgs([]), { development: false });
  assert.deepEqual(parseLauncherArgs(["dev"]), { development: true });
  assert.deepEqual(parseLauncherArgs(["--agent", "omp"]), { development: false, agent: "omp" });
  assert.deepEqual(parseLauncherArgs(["dev", "--agent", "omp"]), { development: true, agent: "omp" });
  assert.throws(() => parseLauncherArgs(["--agent"]), /must be pi or omp/);
  assert.throws(() => agentHost("native"), /must be pi or omp/);
});

test("OMP defaults cannot reuse Pi agent, UI state, or resource settings", () => {
  const env = { HOME: "/private/home", XDG_CONFIG_HOME: "/private/config", XDG_STATE_HOME: "/private/state", QT_WEBUI_AGENT: "omp" };
  const native = hostEnvironment("omp", env);
  assert.equal(native.PI_CODING_AGENT_DIR, "/private/home/.omp/agent");
  assert.equal(native.PI_WEBUI_SETTINGS_FILE, "/private/home/.omp/agent/webui-settings.json");
  assert.equal(settingsDirectory(native), "/private/config/omp-qt-webui");
  assert.equal(stateDirectory(native), "/private/state/omp-qt-webui");
  const pi = hostEnvironment("pi", { ...env, QT_WEBUI_AGENT: "pi" });
  assert.equal(pi.PI_CODING_AGENT_DIR, undefined);
  assert.equal(settingsDirectory(pi), "/private/config/qt-webui");
  assert.equal(stateDirectory(pi), "/private/state/qt-webui");
  assert.equal(hostEnvironment("omp", { ...env, PI_CODING_AGENT_DIR: "/explicit/agent", PI_WEBUI_SETTINGS_FILE: "/explicit/profiles" }).PI_WEBUI_SETTINGS_FILE, "/explicit/profiles");
});

test("native launcher resolves Node on PATH without resolving a Pi CLI", async (t) => {
  const { chmod, symlink } = await import("node:fs/promises");
  const root = await mkdtemp(path.join(os.tmpdir(), "qt-omp-launch-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await symlink(process.execPath, path.join(root, "node"));
  await writeFile(path.join(root, "omp"), "#!/bin/sh\nexit 0\n");
  await chmod(path.join(root, "omp"), 0o700);
  const launch = prepareLaunch({ argv: ["--agent", "omp"], env: { PATH: root, HOME: root }, nodeExecutable: "/compiled/omp", resolvePiEntry: () => { throw new Error("Pi must not be resolved"); }, detectColorScheme: () => "unknown", detectGeometry: () => ({}) });
  assert.equal(launch.options.env.QT_WEBUI_AGENT, "omp");
  assert.equal(launch.options.env.QT_WEBUI_NODE_EXECUTABLE, path.join(root, "node"));
  assert.equal(launch.options.env.QT_WEBUI_OMP_EXECUTABLE, path.join(root, "omp"));
  assert.equal(launch.options.env.QT_WEBUI_PI_CLI_ENTRY, "");
});

test("native catalog reads OMP title slots and filters workspaces without Pi directory encoding", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "qt-omp-catalog-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const { mkdir } = await import("node:fs/promises");
  const directory = path.join(root, "sessions", "native-project-bucket");
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, "native.jsonl");
  await writeFile(file, [
    { type: "title", v: 1, title: "Native named session", updatedAt: "2026-01-01T00:00:00Z", pad: "" },
    { type: "session", version: 3, id: "native-id", cwd: "/fixture/project", timestamp: "2026-01-01T00:00:00Z" },
    { type: "message", message: { role: "user", content: [{ type: "text", text: "Native first input" }] } },
  ].map(JSON.stringify).join("\n") + "\n");
  const before = await readFile(file);
  const catalog = createSessionCatalog({ env: { QT_WEBUI_AGENT: "omp", PI_CODING_AGENT_DIR: root } });
  t.after(() => catalog.stop());
  const result = await catalog.list("/fixture/project", { scope: "workspace" });
  assert.equal(result.sessions.length, 1);
  assert.equal(result.sessions[0].name, "Native named session");
  assert.equal(result.sessions[0].id, "native-id");
  assert.equal(result.sessions[0].firstMessage, "Native first input");
  assert.deepEqual(await readFile(file), before);
  const other = await catalog.list("/other/project", { scope: "workspace" });
  assert.equal(other.sessions.length, 0);
});

test("native empty selection retains only built-in ambient tools and keeps system prompt blocks", async () => {
  const handlers = new Map(), commands = new Map(), notifications = [], entries = [];
  const catalog = [
    { name: "read", sourceInfo: { source: "builtin" } },
    { name: "bash", sourceInfo: { source: "builtin" } },
    { name: "report_issue", sourceInfo: { source: "builtin" } },
    { name: "propose", sourceInfo: { source: "extension" } },
  ];
  const skills = [{ name: "visible", description: "Visible skill", filePath: "/skills/visible/SKILL.md", baseDir: "/skills/visible" }, { name: "hidden", hide: true, filePath: "/skills/hidden/SKILL.md", baseDir: "/skills/hidden" }];
  let active = ["read", "bash"];
  const api = {
    on: (event, handler) => handlers.set(event, handler), registerCommand: (name, value) => commands.set(name, value),
    getAllTools: () => catalog, getActiveTools: () => active, setActiveTools: async (names) => { active = names; },
    getThinkingLevel: () => "off", appendEntry: (type, data) => entries.push({ type, data }),
  };
  registerHelper(api, { host: "omp", getSkills: () => skills, filterSkillPrompt: filterOmpSkillPrompt, filterToolPayload: filterOmpToolPayload, deniedSkillRead });
  const ctx = { model: { provider: "fixture", id: "one", api: "openai-completions" }, cwd: "/fixture/project", sessionManager: { getSessionFile: () => undefined, getBranch: () => [] }, ui: { notify: (message) => notifications.push(message) } };
  await handlers.get("session_start")({}, ctx);
  await commands.get("qt-webui-helper").handler(JSON.stringify({ requestId: "empty", action: "apply", payload: { session: { tools: [], skills: [] }, effective: { tools: [], skills: [] } } }), ctx);
  const result = JSON.parse(notifications.at(-1).slice(RESPONSE_PREFIX.length));
  assert.equal(result.ok, true);
  assert.deepEqual(result.data.tools.active, []);
  assert.deepEqual(active, ["report_issue"]);
  assert.deepEqual(result.data.skills.all.map((skill) => skill.name), ["visible"]);
  assert.deepEqual(result.data.skills.enabled, []);
  assert.equal(result.data.session.durability.durable, false);
  assert.deepEqual(entries, []);
  const blocks = ["FIRST EXACT BLOCK\n", "<skills><skill name=\"visible\">Visible skill</skill></skills>", "\nTHIRD EXACT BLOCK"];
  const filtered = await handlers.get("before_agent_start")({ systemPrompt: blocks }, ctx);
  assert.deepEqual(filtered.systemPrompt, ["FIRST EXACT BLOCK\n", "", "\nTHIRD EXACT BLOCK"]);
  const wire = await handlers.get("before_provider_request")({ payload: { tools: [{ type: "function", function: { name: "read" } }, { type: "function", function: { name: "report_issue" } }, { type: "function", function: { name: "propose" } }] } }, ctx);
  assert.deepEqual(wire.tools.map((tool) => tool.function.name), ["report_issue"]);
  assert.equal((await handlers.get("tool_call")({ toolName: "read", input: { path: "/fixture/file" } }, ctx)).block, true);
  assert.equal((await handlers.get("input")({ text: "/skill:hidden" }, ctx)).handled, true);
});


test("native startup waits for readiness and a closed queued tab never spawns", async (t) => {
  const children = [], sessions = [];
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  function spawnImpl(command) {
    assert.equal(command, "/native/omp");
    const child = new EventEmitter();
    Object.assign(child, { exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough(), commands: [] });
    child.stdin = new Writable({ write(chunk, _encoding, callback) { child.commands.push(JSON.parse(chunk)); callback(); } });
    children.push(child);
    return child;
  }
  function session() {
    const value = createPiSession({ agent: "omp", ompExecutable: "/native/omp", cwd: "/fixture/project", emit: () => {}, spawnImpl, helperExtensionPath: "" });
    sessions.push(value);
    return value;
  }
  function ready(child) {
    const request = child.commands.find((command) => command.type === "get_state");
    child.stdout.write(JSON.stringify({ type: "response", id: request.id, command: "get_state", success: true, data: { isStreaming: false } }) + "\n");
  }
  t.after(async () => {
    for (const child of children) { child.exitCode = 0; child.emit("exit", 0, null); }
    await Promise.all(sessions.map((value) => value.stop()));
  });
  const first = session(), second = session();
  assert.equal(first.start(), true);
  assert.equal(second.start(), true);
  await tick();
  assert.equal(children.length, 1, "a second cold host cannot race database initialization");
  ready(children[0]);
  await tick();
  assert.equal(children.length, 2);
  ready(children[1]);
  await tick();
  const third = session(), cancelled = session();
  third.start(); cancelled.start();
  await tick();
  assert.equal(children.length, 3);
  await cancelled.stop();
  ready(children[2]);
  await tick();
  assert.equal(children.length, 3, "closing a queued tab invalidates its pending launch");
});

test("native abort outcome survives settlement without helper or next-run contamination", async (t) => {
  const events = [], commands = [];
  const child = new EventEmitter();
  const frame = (record) => child.stdout.write(JSON.stringify(record) + "\n");
  Object.assign(child, { exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough() });
  child.stdin = new Writable({ write(chunk, _encoding, callback) {
    const command = JSON.parse(chunk);
    commands.push(command);
    queueMicrotask(() => {
      const data = command.type === "get_state" ? { isStreaming: false }
        : command.type === "get_available_commands" ? { commands: [{ name: "qt-webui-helper" }] } : undefined;
      frame({ type: "response", id: command.id, command: command.type, success: true, data });
      if (command.message?.startsWith("/qt-webui-helper ")) {
        const request = JSON.parse(command.message.slice("/qt-webui-helper ".length));
        frame({ type: "extension_ui_request", id: "helper-answer", method: "notify", message: RESPONSE_PREFIX + JSON.stringify({ requestId: request.requestId, ok: true, data: {} }), notifyType: "info" });
      }
    });
    callback();
  } });
  const session = createPiSession({ agent: "omp", ompExecutable: "/native/omp", cwd: "/fixture/project", emit: (type, data) => events.push({ type, ...data }), spawnImpl: () => child, helperExtensionPath: "" });
  t.after(async () => { child.exitCode = 0; child.emit("exit", 0, null); await session.stop(); });
  session.start();
  await new Promise((resolve) => setImmediate(resolve));
  await session.helperState();
  const helper = commands.find((command) => command.message?.startsWith("/qt-webui-helper "));

  await session.prompt({ message: "abort this run", mode: "send" });
  const prompt = commands.at(-1);
  frame({ type: "agent_start" });
  frame({ type: "prompt_result", id: helper.id, agentInvoked: false, status: "aborted", sessionSettled: true });
  frame({ type: "agent_end", isTerminal: true, yielded: true });
  frame({ type: "prompt_result", id: prompt.id, agentInvoked: true, status: "aborted", sessionSettled: true });
  assert.equal(events.filter((event) => event.type === "run.end").length, 0, "only final settlement ends a native agent run");
  frame({ type: "session_settled" });
  assert.deepEqual(events.filter((event) => event.type === "run.end"), [{ type: "run.end", ok: true, aborted: true }]);

  await session.prompt({ message: "a successful next run", mode: "send" });
  frame({ type: "agent_start" });
  frame({ type: "prompt_result", id: commands.at(-1).id, agentInvoked: true, status: "completed", sessionSettled: true });
  frame({ type: "session_settled" });
  assert.deepEqual(events.filter((event) => event.type === "run.end").map((event) => event.aborted), [true, false]);
});

async function nativeCommandReplay(t, state = { isStreaming: false }) {
  const events = [];
  const child = new EventEmitter();
  const frame = (record) => child.stdout.write(JSON.stringify(record) + "\n");
  Object.assign(child, { exitCode: null, signalCode: null, stdout: new PassThrough(), stderr: new PassThrough() });
  child.stdin = new Writable({ write(chunk, _encoding, callback) {
    const command = JSON.parse(chunk);
    queueMicrotask(() => frame({ type: "response", id: command.id, command: command.type, success: true,
      data: command.type === "get_state" ? state : undefined }));
    callback();
  } });
  const session = createPiSession({ agent: "omp", ompExecutable: "/native/omp", cwd: "/fixture/project", emit: (type, data) => events.push({ type, ...data }), spawnImpl: () => child, helperExtensionPath: "" });
  t.after(async () => { child.exitCode = 0; child.emit("exit", 0, null); await session.stop(); });
  session.start();
  await new Promise((resolve) => setImmediate(resolve));
  return { session, frame, events };
}

test("native built-in command answers remain visible after non-agent settlement", async (t) => {
  const { session, frame, events } = await nativeCommandReplay(t);
  await session.prompt({ message: "/model", mode: "send" });
  // Captured stock OMP emits the answer after the non-agent prompt result.
  frame({ type: "prompt_result", agentInvoked: false, status: "completed", sessionSettled: true });
  frame({ type: "command_output", text: "Current model: fixture/allowed" });
  assert.deepEqual(events.filter((e) => e.type === "notice"), [{ type: "notice", level: "info", message: "Current model: fixture/allowed" }]);
  assert.equal(events.find((e) => e.type === "run.end").ok, true);
});

test("native command failure belongs to the matching foreground command and resets for the next send", async (t) => {
  const { session, frame, events } = await nativeCommandReplay(t);
  await session.prompt({ message: "/qt-demo-error", mode: "send" });
  frame({ type: "extension_error", extensionPath: "command:qt-demo-error", event: "command", error: "ASTRA command could not finish" });
  frame({ type: "prompt_result", agentInvoked: false, status: "completed", sessionSettled: true });
  assert.equal(events.filter((e) => e.type === "run.end").at(-1).ok, false);
  await session.prompt({ message: "/model", mode: "send" });
  frame({ type: "extension_error", extensionPath: "command:background-command", event: "command", error: "Unrelated command failed" });
  frame({ type: "extension_error", extensionPath: "command:model", event: "session_start", error: "Unrelated lifecycle error" });
  frame({ type: "prompt_result", agentInvoked: false, status: "completed", sessionSettled: true });
  assert.deepEqual(events.filter((e) => e.type === "run.end").map((e) => e.ok), [false, true]);
});

test("native idle streaming state cannot settle a command still awaiting confirmation", async (t) => {
  const state = { isStreaming: false, isCompacting: false, isSettled: true };
  const { session, frame, events } = await nativeCommandReplay(t, state);
  await session.prompt({ message: "/qt-demo-error", mode: "send" });
  state.isSettled = false;
  await session.requestState();
  assert.equal(session.snapshot().active, true, "stock OMP reports an awaiting command as unsettled");
  assert.throws(() => session.assertPromptAllowed("send"), /already running/);
  frame({ type: "extension_error", extensionPath: "command:qt-demo-error", event: "command", error: "ASTRA command could not finish" });
  frame({ type: "prompt_result", agentInvoked: false, status: "completed", sessionSettled: true });
  assert.equal(events.filter((event) => event.type === "run.end").at(-1).ok, false);
  state.isSettled = true;
  await session.prompt({ message: "/model", mode: "send" });
  frame({ type: "command_output", text: "Current model: fixture/allowed" });
  await session.requestState();
  assert.equal(session.snapshot().active, false, "a completed built-in needs no terminal prompt frame");
  assert.equal(session.snapshot().statusKind, "ready");
});
