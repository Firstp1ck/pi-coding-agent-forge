import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { computeCatalogId, sidebarStoreFile } from "../lib/server/sidebar-identity.mjs";
import { stopProcessTree } from "../lib/process-tree.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");
const isWindows = process.platform === "win32";
const gitAvailable = spawnSync("git", ["--version"], { encoding: "utf8" }).status === 0;

async function freePort() {
  const srv = createServer();
  await new Promise((resolve, reject) => {
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", resolve);
  });
  const { port } = srv.address();
  await new Promise((resolve, reject) => srv.close((err) => (err ? reject(err) : resolve())));
  return port;
}

async function waitFor(label, predicate, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(60);
  }
  throw new Error(`${label} timed out${lastError ? `: ${lastError.message}` : ""}`);
}

function buildStubPiSource({ commandLog, argvLog, failLaunchFile, delayStateFile, compactingFile }) {
  return `#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";

const cmdLog = ${JSON.stringify(commandLog)};
const launchArgvLog = ${JSON.stringify(argvLog || "")};
const failFile = ${JSON.stringify(failLaunchFile)};
const delayFile = ${JSON.stringify(delayStateFile)};
const compactFile = ${JSON.stringify(compactingFile)};

if (launchArgvLog) {
  appendFileSync(launchArgvLog, JSON.stringify({ pid: process.pid, cwd: process.cwd(), args: process.argv.slice(2) }) + "\\n");
}

if (failFile && existsSync(failFile)) {
  process.stderr.write("simulated launch failure\\n");
  process.exit(42);
}

const sessDirIdx = process.argv.indexOf("--session-dir");
const sessDir = sessDirIdx !== -1 ? process.argv[sessDirIdx + 1] : process.cwd();
const sessionIdx = process.argv.indexOf("--session");
const explicitSessionFile = sessionIdx !== -1 ? process.argv[sessionIdx + 1] : "";
let seq = 1;
let currentId = "sess-" + process.pid + "-" + seq;
let currentFile = path.join(sessDir, currentId + ".jsonl");
if (explicitSessionFile) {
  currentFile = explicitSessionFile;
  try {
    const firstLine = readFileSync(explicitSessionFile, "utf8").split("\\n")[0];
    const header = JSON.parse(firstLine);
    if (header?.type === "session" && typeof header.id === "string" && header.id.trim()) {
      currentId = header.id.trim();
    }
  } catch {}
}
let isStreaming = false;
let isCompacting = false;
let selectedModel = { provider: "fake", id: "fake-model" };
let thinkingLevel = "off";
let sessionName = "";
const cwd = process.cwd();
const transcript = [
  { role: "user", content: "baseline user", timestamp: 1700000000000 },
  { role: "assistant", content: [{ type: "text", text: "baseline assistant" }], timestamp: 1700000001000 },
];

function logCmd(cmd) {
  if (!cmdLog) return;
  appendFileSync(cmdLog, JSON.stringify({ pid: process.pid, cwd, type: cmd.type, parentSession: cmd.parentSession || null }) + "\\n");
}

function writeSessionFile(file, id) {
  const now = new Date().toISOString();
  const lines = [
    JSON.stringify({ type: "session", version: 3, id, timestamp: now, cwd }),
    JSON.stringify({ type: "message", id: id + "-u", parentId: null, timestamp: now, message: { role: "user", content: "hello", timestamp: Date.now() } }),
    JSON.stringify({ type: "message", id: id + "-a", parentId: id + "-u", timestamp: now, message: { role: "assistant", content: [{ type: "text", text: "world" }], timestamp: Date.now() } }),
  ];
  writeFileSync(file, lines.join("\\n") + "\\n");
}

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\\n");
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  let cmd;
  try { cmd = JSON.parse(line); } catch { return; }
  logCmd(cmd);
  const base = { type: "response", id: cmd.id, command: cmd.type, success: true };

  if (cmd.type === "get_state") {
    if (delayFile && existsSync(delayFile)) {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const compactingNow = isCompacting || (compactFile && existsSync(compactFile));
    send({
      ...base,
      data: {
        isStreaming,
        isCompacting: compactingNow,
        pendingMessageCount: 0,
        sessionFile: currentFile,
        sessionId: currentId,
        sessionName: sessionName || undefined,
        model: selectedModel,
        thinkingLevel,
        messageCount: transcript.length,
      },
    });
    return;
  }

  if (cmd.type === "get_messages") {
    send({ ...base, data: { messages: transcript } });
    return;
  }

  if (cmd.type === "get_available_models") {
    send({
      ...base,
      data: {
        models: [
          { provider: "fake", id: "fake-model", name: "Fake Model" },
          { provider: "fake", id: "fake-model-alt", name: "Fake Alt Model" },
        ],
      },
    });
    return;
  }

  if (cmd.type === "get_commands") {
    send({ ...base, data: { commands: [] } });
    return;
  }

  if (cmd.type === "set_model") {
    selectedModel = { provider: cmd.provider, id: cmd.modelId };
    send({ ...base, data: selectedModel });
    return;
  }

  if (cmd.type === "set_thinking_level") {
    thinkingLevel = cmd.level;
    send({ ...base, data: { level: thinkingLevel } });
    return;
  }

  if (cmd.type === "set_session_name") {
    sessionName = String(cmd.name || "");
    send({ ...base, data: { name: sessionName } });
    return;
  }

  if (cmd.type === "new_session") {
    seq += 1;
    currentId = "sess-" + process.pid + "-" + seq;
    currentFile = path.join(sessDir, currentId + ".jsonl");
    send({ ...base, data: { cancelled: false, sessionId: currentId, sessionFile: currentFile } });
    return;
  }

  if (cmd.type === "prompt") {
    const msg = String(cmd.message || "").trim();
    if (msg === "save-now") {
      writeSessionFile(currentFile, currentId);
      send({ ...base, data: { output: "saved" } });
      send({ type: "agent_start" });
      send({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "saved" }] } });
      send({ type: "agent_end", messages: [{ role: "assistant", stopReason: "end_turn" }] });
      send({ type: "agent_settled" });
      return;
    }
    if (msg === "start-work") {
      isStreaming = true;
      send({ ...base, data: { output: "working" } });
      send({ type: "agent_start" });
      return;
    }
    if (msg === "stop-work") {
      isStreaming = false;
      send({ ...base, data: { output: "idle" } });
      send({ type: "agent_end", messages: [{ role: "assistant", stopReason: "end_turn" }] });
      send({ type: "agent_settled" });
      return;
    }
    if (msg === "start-compacting") {
      isCompacting = true;
      send({ ...base, data: { output: "compacting" } });
      send({ type: "auto_compaction_start", reason: "threshold" });
      return;
    }
    if (msg === "stop-compacting") {
      isCompacting = false;
      send({ ...base, data: { output: "compacted" } });
      send({ type: "auto_compaction_end", result: null, aborted: false, willRetry: false });
      return;
    }
    send({ ...base, data: { output: "ok" } });
    return;
  }

  if (cmd.type === "abort") {
    isStreaming = false;
    send({ ...base, data: {} });
    send({ type: "agent_end", messages: [] });
    return;
  }

  send({ ...base, data: {} });
});
rl.on("close", () => process.exit(0));
`;
}

async function startTestServer(t, {
  agent = "pi",
  corruptSidebarStore = false,
  initialSettings = {},
  extraArgs = [],
  forwardedPiArgs = [],
  setupProject = null,
} = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "webui-new-session-"));
  let child = null;
  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      if (child) {
        await stopProcessTree(child, { graceMs: 1_500, killTimeoutMs: 2_000, waitForClose: true });
      }
    } catch {
      if (!isWindows && child?.pid > 1) {
        try { process.kill(-child.pid, "SIGKILL"); } catch {}
      }
    } finally {
      child?.stdout?.destroy();
      child?.stderr?.destroy();
      await rm(root, { recursive: true, force: true }).catch(() => {});
    }
  };
  t.after(stop);
  const project = path.join(root, "project");
  const agentDir = path.join(root, "agent");
  const sessions = path.join(root, "sessions");
  const home = path.join(root, "home");
  const coordDir = path.join(root, "coord");
  const configDir = path.join(root, "config");
  const settingsFile = path.join(root, "settings.json");
  const workspacesFile = path.join(configDir, "workspaces.json");
  const commandLog = path.join(root, "commands.jsonl");
  const argvLog = path.join(root, "argv.jsonl");
  const failLaunchFile = path.join(root, "fail-launch");
  const delayStateFile = path.join(root, "delay-state");
  const compactingFile = path.join(root, "compacting");
  const stubPi = path.join(root, "stub-pi.mjs");

  for (const dir of [project, agentDir, sessions, home, coordDir, configDir, path.join(root, "cache"), path.join(root, "state")]) {
    await mkdir(dir, { recursive: true });
  }
  await writeFile(settingsFile, `${JSON.stringify(initialSettings)}\n`);
  await writeFile(stubPi, buildStubPiSource({ commandLog, argvLog, failLaunchFile, delayStateFile, compactingFile }), { mode: 0o755 });

  if (corruptSidebarStore) {
    const catalogId = computeCatalogId({
      sessionRoot: sessions,
      customDir: sessions,
      agent: "pi",
      profileDir: agentDir,
    });
    const storePath = sidebarStoreFile({ agentDir, catalogId });
    await mkdir(path.dirname(storePath), { recursive: true });
    await writeFile(storePath, "{corrupt json\n");
  }

  const projectInfo = setupProject ? await setupProject({ root, project, sessions, agentDir }) : {};
  const extraForwarded = typeof forwardedPiArgs === "function"
    ? forwardedPiArgs({ root, project, sessions, agentDir, projectInfo })
    : forwardedPiArgs;

  const port = await freePort();
  const args = [
    serverScript,
    "--cwd", project,
    "--host", "127.0.0.1",
    "--port", String(port),
    "--pi", stubPi,
    ...(agent !== "pi" ? ["--agent", agent] : []),
    ...extraArgs,
    ...(agent === "omp" ? [] : ["--", "--session-dir", sessions, ...extraForwarded]),
  ];
  const cleanEnv = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith("PI_") && !key.startsWith("FAKE_PI_")),
  );
  child = spawn(process.execPath, args, {
    detached: !isWindows,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...cleanEnv,
      NODE_ENV: "test",
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: configDir,
      XDG_CACHE_HOME: path.join(root, "cache"),
      XDG_STATE_HOME: path.join(root, "state"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      PI_OFFLINE: "1",
      PI_CODING_AGENT_DIR: agentDir,
      PI_SESSION_SUMMARY_CONFIG_FILE: path.join(root, "session-summary.json"),
      PI_WEBUI_SETTINGS_FILE: settingsFile,
      PI_WEBUI_WORKSPACES_FILE: workspacesFile,
      PI_WEBUI_UPDATE_TEST_HOME: coordDir,
      PI_WEBUI_RPC_SUPERVISOR: "0",
    },
  });

  let logs = "";
  child.stdout.on("data", (chunk) => { logs = (logs + chunk).slice(-16_000); });
  child.stderr.on("data", (chunk) => { logs = (logs + chunk).slice(-16_000); });

  const baseURL = `http://127.0.0.1:${port}`;
  await waitFor("webui server health", async () => {
    if (child.exitCode !== null) throw new Error(`server exited early (${child.exitCode}):\n${logs}`);
    const res = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(1_500) });
    if (!res.ok) return false;
    const body = await res.json();
    return body?.ok && body?.optionalFeatures?.ready !== false ? body : false;
  }, 20_000);

  async function api(pathname, { method = "GET", body } = {}) {
    const res = await fetch(`${baseURL}${pathname}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: res.status, json, text };
  }

  async function readCommands() {
    const raw = await readFile(commandLog, "utf8").catch(() => "");
    return raw.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  }

  async function readArgvLog() {
    const raw = await readFile(argvLog, "utf8").catch(() => "");
    return raw.split("\n").filter(Boolean).map((line) => JSON.parse(line));
  }

  return {
    root,
    project,
    agentDir,
    sessions,
    baseURL,
    failLaunchFile,
    delayStateFile,
    compactingFile,
    projectInfo,
    api,
    readCommands,
    readArgvLog,
    getLogs: () => logs,
  };
}

function connectSse(url) {
  const controller = new AbortController();
  const events = [];
  let connectedResolve;
  const connected = new Promise((resolve) => { connectedResolve = resolve; });
  const done = (async () => {
    try {
      const res = await fetch(url, { signal: controller.signal });
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done: ended } = await reader.read();
        if (ended) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of frame.split("\n")) {
            if (!line.startsWith("data:")) continue;
            try {
              const evt = JSON.parse(line.slice(5).trim());
              events.push(evt);
              if (evt.type === "webui_connected") connectedResolve(evt);
            } catch {}
          }
        }
      }
    } catch {
      // Expected on abort during cleanup.
    }
  })();
  return {
    events,
    connected,
    close: async () => {
      controller.abort();
      await done.catch(() => {});
    },
  };
}

function findOrgRecord(records, target) {
  if (!Array.isArray(records) || !target) return null;
  if (target.kind === "saved") {
    return records.find((r) => r.kind === "saved" && r.sessionId === target.sessionId && r.path === target.path) || null;
  }
  if (target.kind === "transient") {
    return records.find((r) => r.kind === "transient" && r.token === target.token) || null;
  }
  return null;
}

test("POST /api/new-session and /new open separate unpinned Top threads in source cwd/worktree, apply defaults, preserve source cache/pin/SSE, and promote on first save", { skip: isWindows, timeout: 60_000 }, async (t) => {
  const srv = await startTestServer(t, {
    initialSettings: {
      sessionDefaults: {
        model: { provider: "fake", modelId: "fake-model-alt" },
        thinkingLevel: "medium",
      },
    },
    setupProject: async ({ root, project }) => {
      if (!gitAvailable) {
        const secondary = path.join(root, "secondary-folder");
        await mkdir(secondary, { recursive: true });
        return { secondaryCwd: secondary, hasGit: false };
      }
      const git = (...args) => {
        const res = spawnSync("git", args, { cwd: project, encoding: "utf8" });
        if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`);
        return res.stdout.trim();
      };
      git("init", "-b", "main");
      git("config", "user.email", "test@example.com");
      git("config", "user.name", "Test");
      await writeFile(path.join(project, "README.md"), "# repo\n");
      git("add", "README.md");
      git("commit", "-m", "init");
      const worktreeDir = path.join(root, "wt-feature");
      git("worktree", "add", "-b", "feat/worktree", worktreeDir);
      return { secondaryCwd: worktreeDir, hasGit: true };
    },
  });

  // Open a source tab in the secondary/worktree cwd (different from server --cwd).
  let sourceTab;
  if (srv.projectInfo.hasGit) {
    const opened = await srv.api("/api/git-worktrees/open", {
      method: "POST",
      body: { path: srv.projectInfo.secondaryCwd },
    });
    assert.equal(opened.status, 200, `worktree open should succeed: ${opened.text}`);
    sourceTab = opened.json.data.tab;
    assert.ok(sourceTab?.gitWorkspace, "source worktree tab should carry gitWorkspace metadata");
  } else {
    const opened = await srv.api("/api/tabs", {
      method: "POST",
      body: { cwd: srv.projectInfo.secondaryCwd },
    });
    assert.equal(opened.status, 201, opened.text);
    sourceTab = opened.json.data.tab;
  }
  assert.equal(sourceTab.cwd, srv.projectInfo.secondaryCwd);

  // Give source distinct per-session settings (different from WebUI defaults) and save its session.
  assert.equal((await srv.api(`/api/model?tab=${encodeURIComponent(sourceTab.id)}`, { method: "POST", body: { provider: "fake", modelId: "fake-model" } })).status, 200);
  assert.equal((await srv.api(`/api/thinking?tab=${encodeURIComponent(sourceTab.id)}`, { method: "POST", body: { level: "low" } })).status, 200);
  const savedSourcePrompt = await srv.api(`/api/prompt?tab=${encodeURIComponent(sourceTab.id)}`, {
    method: "POST",
    body: { message: "save-now" },
  });
  assert.equal(savedSourcePrompt.status, 200, savedSourcePrompt.text);

  // Wait for first-save promotion on source tab so source has a verified saved identity.
  const promotedTabs = await waitFor("source tab saved identity", async () => {
    const r = await srv.api("/api/tabs");
    const tab = r.json?.data?.tabs?.find((item) => item.id === sourceTab.id);
    return tab?.organizationTarget?.kind === "saved" ? { tab, org: r.json.data.organization } : null;
  });
  const sourceBefore = promotedTabs.tab;
  const orgBeforePin = promotedTabs.org;

  // Pin source tab in shared sidebar organization.
  const orgSnapBefore = await srv.api("/api/session-organization");
  assert.equal(orgSnapBefore.status, 200, orgSnapBefore.text);
  const sourceRecBefore = findOrgRecord(orgSnapBefore.json.data.records, sourceBefore.organizationTarget);
  const pinRes = await srv.api("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgBeforePin.boot,
      catalogId: orgBeforePin.catalogId,
      workspaceId: orgBeforePin.workspaceId,
      activationGeneration: orgBeforePin.activationGeneration,
      actions: [{ action: "pin", target: sourceBefore.organizationTarget, expectedRevision: sourceRecBefore?.revision ?? 0 }],
    },
  });
  assert.equal(pinRes.status, 200, pinRes.text);
  const sourcePinOrder = pinRes.json.data.results[0].record.pinOrder;
  assert.ok(Number.isFinite(sourcePinOrder) && sourcePinOrder > 0, "source tab should be pinned");

  // Warm source tab's server messagesCache and attach SSE stream to source tab.
  const firstMessages = await srv.api(`/api/messages?tab=${encodeURIComponent(sourceTab.id)}`);
  assert.equal(firstMessages.status, 200);
  const getMessagesBefore = (await srv.readCommands()).filter((c) => c.pid === sourceBefore.pid && c.type === "get_messages").length;
  const sse = connectSse(`${srv.baseURL}/api/events?tab=${encodeURIComponent(sourceTab.id)}`);
  t.after(() => sse.close());
  await sse.connected;

  // 1) POST /api/new-session (without parentSession)
  const newViaButton = await srv.api("/api/new-session", {
    method: "POST",
    body: { tab: sourceTab.id },
  });
  assert.equal(newViaButton.status, 200, `POST /api/new-session should succeed: ${newViaButton.text}`);
  assert.equal(newViaButton.json.command, "new_session");
  assert.equal(newViaButton.json.success, true);
  assert.equal(newViaButton.json.tab.id, sourceTab.id, "outer compatibility tab stays source");
  assert.ok(newViaButton.json.data.nextTabId, "must return data.nextTabId for separate thread");
  assert.notEqual(newViaButton.json.data.nextTabId, sourceTab.id);
  assert.equal(newViaButton.json.data.tab.id, newViaButton.json.data.nextTabId);
  assert.equal(newViaButton.json.data.sourceTab.id, sourceTab.id);
  assert.ok(newViaButton.json.data.tabs.some((tab) => tab.id === sourceTab.id));
  assert.ok(newViaButton.json.data.tabs.some((tab) => tab.id === newViaButton.json.data.nextTabId));
  assert.ok(newViaButton.json.data.organization, "response should carry organization context");
  assert.ok(newViaButton.json.data.historyBoot, "response should carry historyBoot");

  const nextTab1 = newViaButton.json.data.tab;
  assert.equal(nextTab1.cwd, sourceBefore.cwd, "new thread must inherit source actual cwd/worktree");
  if (srv.projectInfo.hasGit) {
    assert.deepEqual(nextTab1.gitWorkspace, sourceBefore.gitWorkspace, "new thread must preserve worktree metadata");
  }
  assert.equal(nextTab1.titleSource, "default");
  assert.equal(nextTab1.conversationStarted, false);
  assert.equal(nextTab1.organizationTarget?.kind, "transient");

  // New tab inherits saved WebUI defaults (not source's overrides).
  const nextState1 = await srv.api(`/api/state?tab=${encodeURIComponent(nextTab1.id)}`);
  assert.equal(nextState1.status, 200);
  assert.deepEqual(nextState1.json.data.model, { provider: "fake", id: "fake-model-alt" });
  assert.equal(nextState1.json.data.thinkingLevel, "medium");

  // New tab is recorded as fresh unpinned Top; source keeps its pin & identity.
  const orgAfter1 = await srv.api("/api/session-organization");
  const nextRec1 = findOrgRecord(orgAfter1.json.data.records, nextTab1.organizationTarget);
  const sourceRecAfter1 = findOrgRecord(orgAfter1.json.data.records, sourceBefore.organizationTarget);
  assert.equal(nextRec1?.place, "top", "new thread should start at Top");
  assert.equal(nextRec1?.pinOrder ?? null, null, "new thread must start unpinned");
  assert.equal(sourceRecAfter1?.place, "top");
  assert.equal(sourceRecAfter1?.pinOrder, sourcePinOrder, "source pin must remain intact");

  // Source messages cache, RPC, settings, title, and SSE stream remain completely untouched!
  const cachedMessages = await srv.api(`/api/messages?tab=${encodeURIComponent(sourceTab.id)}&since=0`);
  assert.equal(cachedMessages.status, 200);
  const cmdsAfter1 = await srv.readCommands();
  assert.equal(
    cmdsAfter1.filter((c) => c.type === "new_session").length,
    0,
    "normal project POST /api/new-session must never send RPC new_session to source",
  );
  assert.equal(
    cmdsAfter1.filter((c) => c.pid === sourceBefore.pid && c.type === "get_messages").length,
    getMessagesBefore,
    "source messagesCache must remain warm (no cache invalidation)",
  );
  const sourceStateAfter1 = await srv.api(`/api/state?tab=${encodeURIComponent(sourceTab.id)}`);
  assert.equal(sourceStateAfter1.json.data.sessionId, sourceBefore.sessionId);
  assert.deepEqual(sourceStateAfter1.json.data.model, { provider: "fake", id: "fake-model" });
  assert.equal(sourceStateAfter1.json.data.thinkingLevel, "low");
  assert.equal(newViaButton.json.data.sourceTab.title, sourceBefore.title);
  assert.equal(newViaButton.json.data.sourceTab.conversationStarted, true);
  assert.equal(
    sse.events.filter((evt) => evt.type === "response" && evt.command === "new_session").length,
    0,
    "source SSE stream must not receive a new_session reset event",
  );

  // 2) Native /new in POST /api/prompt uses the exact same path!
  const newViaSlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(sourceTab.id)}`, {
    method: "POST",
    body: { message: "/new" },
  });
  assert.equal(newViaSlash.status, 200, `POST /api/prompt /new should succeed: ${newViaSlash.text}`);
  assert.equal(newViaSlash.json.command, "native_slash_command");
  assert.equal(newViaSlash.json.data.command, "new");
  assert.equal(newViaSlash.json.data.status, "succeeded");
  assert.ok(newViaSlash.json.data.nextTabId, "/new must return data.nextTabId");
  assert.notEqual(newViaSlash.json.data.nextTabId, sourceTab.id);
  assert.notEqual(newViaSlash.json.data.nextTabId, nextTab1.id);
  assert.equal(newViaSlash.json.data.tab.id, newViaSlash.json.data.nextTabId);
  assert.equal(newViaSlash.json.data.sourceTab.id, sourceTab.id);
  assert.equal(newViaSlash.json.data.tab.cwd, sourceBefore.cwd);
  assert.ok(newViaSlash.json.data.organization);
  if (srv.projectInfo.hasGit) {
    assert.deepEqual(newViaSlash.json.data.tab.gitWorkspace, sourceBefore.gitWorkspace);
  }
  const nextTab2 = newViaSlash.json.data.tab;
  const nextState2 = await srv.api(`/api/state?tab=${encodeURIComponent(nextTab2.id)}`);
  assert.deepEqual(nextState2.json.data.model, { provider: "fake", id: "fake-model-alt" });
  assert.equal(nextState2.json.data.thinkingLevel, "medium");

  const cmdsAfter2 = await srv.readCommands();
  assert.equal(cmdsAfter2.filter((c) => c.type === "new_session").length, 0, "/new must never send RPC new_session");

  // 3) First save promotion on both newly created threads keeps them distinct from source!
  // Pin nextTab1 before its first save, leave nextTab2 unpinned Top.
  const orgBeforePinNext = (await srv.api("/api/tabs")).json.data.organization;
  const orgSnap2 = await srv.api("/api/session-organization");
  const next1RecBefore = findOrgRecord(orgSnap2.json.data.records, nextTab1.organizationTarget);
  assert.equal(next1RecBefore?.place, "top");
  const pinNext1 = await srv.api("/api/session-organization", {
    method: "PUT",
    body: {
      boot: orgBeforePinNext.boot,
      catalogId: orgBeforePinNext.catalogId,
      workspaceId: orgBeforePinNext.workspaceId,
      activationGeneration: orgBeforePinNext.activationGeneration,
      actions: [{ action: "pin", target: nextTab1.organizationTarget, expectedRevision: next1RecBefore.revision }],
    },
  });
  assert.equal(pinNext1.status, 200, pinNext1.text);
  const next1PinOrder = pinNext1.json.data.results[0].record.pinOrder;

  assert.equal((await srv.api(`/api/prompt?tab=${encodeURIComponent(nextTab1.id)}`, { method: "POST", body: { message: "save-now" } })).status, 200);
  assert.equal((await srv.api(`/api/prompt?tab=${encodeURIComponent(nextTab2.id)}`, { method: "POST", body: { message: "save-now" } })).status, 200);

  const promotedPair = await waitFor("new threads first-save promotion", async () => {
    const r = await srv.api("/api/tabs");
    const t1 = r.json?.data?.tabs?.find((item) => item.id === nextTab1.id);
    const t2 = r.json?.data?.tabs?.find((item) => item.id === nextTab2.id);
    return t1?.organizationTarget?.kind === "saved" && t2?.organizationTarget?.kind === "saved" ? { t1, t2 } : null;
  });
  assert.notEqual(promotedPair.t1.organizationTarget.sessionId, sourceBefore.organizationTarget.sessionId);
  assert.notEqual(promotedPair.t2.organizationTarget.sessionId, sourceBefore.organizationTarget.sessionId);
  assert.notEqual(promotedPair.t1.organizationTarget.sessionId, promotedPair.t2.organizationTarget.sessionId);

  const orgAfterSave = await srv.api("/api/session-organization");
  const promotedRec1 = findOrgRecord(orgAfterSave.json.data.records, promotedPair.t1.organizationTarget);
  const promotedRec2 = findOrgRecord(orgAfterSave.json.data.records, promotedPair.t2.organizationTarget);
  const sourceRecFinal = findOrgRecord(orgAfterSave.json.data.records, sourceBefore.organizationTarget);
  assert.equal(promotedRec1?.place, "top");
  assert.equal(promotedRec1?.pinOrder, next1PinOrder, "promoted pinned new thread keeps its pin");
  assert.equal(promotedRec2?.place, "top");
  assert.equal(promotedRec2?.pinOrder ?? null, null, "promoted unpinned new thread stays unpinned Top");
  assert.equal(sourceRecFinal?.pinOrder, sourcePinOrder, "source thread pin stays intact");

  // 4) Explicit parentSession still uses in-place replacement semantics!
  const explicitParent = await srv.api("/api/new-session", {
    method: "POST",
    body: { tab: sourceTab.id, parentSession: sourceBefore.sessionFile },
  });
  assert.equal(explicitParent.status, 200, explicitParent.text);
  assert.equal(explicitParent.json.data?.nextTabId, undefined, "explicit parentSession must replace in place");
  assert.equal(explicitParent.json.tab.id, sourceTab.id);
  assert.equal(explicitParent.json.tab.titleSource, "default");
  assert.equal(explicitParent.json.tab.conversationStarted, false);
  const sourceStateReplaced = await srv.api(`/api/state?tab=${encodeURIComponent(sourceTab.id)}`);
  assert.notEqual(sourceStateReplaced.json.data.sessionId, sourceBefore.sessionId);
  const cmdsFinal = await srv.readCommands();
  assert.equal(
    cmdsFinal.filter((c) => c.type === "new_session" && c.parentSession === sourceBefore.sessionFile).length,
    1,
    "explicit parentSession must forward RPC new_session",
  );
});

test("concurrency, busy/compacting guards, source close mid-flight, and launch failure cleanup on POST /api/new-session and /new", { skip: isWindows, timeout: 60_000 }, async (t) => {
  const srv = await startTestServer(t);
  const initialTabs = (await srv.api("/api/tabs")).json.data.tabs;
  const source = initialTabs[0];

  // Slow down get_state so concurrent calls overlap deterministically.
  await writeFile(srv.delayStateFile, "1");
  const [dupA, dupB] = await Promise.all([
    srv.api("/api/new-session", { method: "POST", body: { tab: source.id } }),
    srv.api("/api/new-session", { method: "POST", body: { tab: source.id } }),
  ]);
  assert.deepEqual([dupA.status, dupB.status].sort(), [200, 409], `duplicate POST /api/new-session should return [200, 409], got ${dupA.status}/${dupB.status}`);

  const [crossA, crossB] = await Promise.all([
    srv.api("/api/new-session", { method: "POST", body: { tab: source.id } }),
    srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, { method: "POST", body: { message: "/new" } }),
  ]);
  assert.deepEqual([crossA.status, crossB.status].sort(), [200, 409], `cross-route concurrent new-session and /new should return [200, 409], got ${crossA.status}/${crossB.status}`);

  // Busy (streaming) source must reject both routes with 409.
  await rm(srv.delayStateFile, { force: true });
  assert.equal((await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, { method: "POST", body: { message: "start-work" } })).status, 200);
  const tabsBeforeBusy = (await srv.api("/api/tabs")).json.data.tabs.map((item) => item.id);
  const busyButton = await srv.api("/api/new-session", { method: "POST", body: { tab: source.id } });
  const busySlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, { method: "POST", body: { message: "/new" } });
  assert.equal(busyButton.status, 409);
  assert.equal(busySlash.status, 409);
  assert.deepEqual((await srv.api("/api/tabs")).json.data.tabs.map((item) => item.id), tabsBeforeBusy);
  assert.equal((await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, { method: "POST", body: { message: "stop-work" } })).status, 200);

  // Compacting source must reject both routes with 409.
  await writeFile(srv.compactingFile, "1");
  const compactButton = await srv.api("/api/new-session", { method: "POST", body: { tab: source.id } });
  const compactSlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, { method: "POST", body: { message: "/new" } });
  assert.equal(compactButton.status, 409);
  assert.equal(compactSlash.status, 409);
  await rm(srv.compactingFile, { force: true });

  // Source closed mid-flight (while delayed get_state is running) must reject 409 and never spawn an orphan tab.
  const victim = (await srv.api("/api/tabs", { method: "POST", body: { cwd: srv.project } })).json.data.tab;
  const tabCountBeforeVictim = (await srv.api("/api/tabs")).json.data.tabs.length;
  await writeFile(srv.delayStateFile, "1");
  const inFlightNew = srv.api("/api/new-session", { method: "POST", body: { tab: victim.id } });
  await delay(40);
  const closedVictim = await srv.api("/api/tabs/close", { method: "POST", body: { ids: [victim.id] } });
  assert.equal(closedVictim.status, 200);
  const victimNewResult = await inFlightNew;
  assert.equal(victimNewResult.status, 409, `closed source mid-flight should return 409, got ${victimNewResult.status}: ${victimNewResult.text}`);
  await rm(srv.delayStateFile, { force: true });
  assert.equal((await srv.api("/api/tabs")).json.data.tabs.length, tabCountBeforeVictim - 1, "no orphan tab should be created after source closes mid-flight");

  // Launch failure must clean up failed tab and release transition lock so retries work.
  const tabsBeforeFailure = (await srv.api("/api/tabs")).json.data.tabs.map((item) => item.id);
  await writeFile(srv.failLaunchFile, "1");
  const failButton = await srv.api("/api/new-session", { method: "POST", body: { tab: source.id } });
  const failSlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, { method: "POST", body: { message: "/new" } });
  assert.equal(failButton.status, 500, failButton.text);
  assert.equal(failSlash.status, 500, failSlash.text);
  assert.deepEqual((await srv.api("/api/tabs")).json.data.tabs.map((item) => item.id), tabsBeforeFailure, "failed launches must leave tab list clean");
  await rm(srv.failLaunchFile, { force: true });

  const recovered = await srv.api("/api/new-session", { method: "POST", body: { tab: source.id } });
  assert.equal(recovered.status, 200, `retry after failed launch should succeed: ${recovered.text}`);
  assert.ok(recovered.json.data.nextTabId);
});

test("degraded read-only sidebar store still permits separate New session and /new with readOnly context", { skip: isWindows, timeout: 45_000 }, async (t) => {
  const srv = await startTestServer(t, { corruptSidebarStore: true });
  const tabsRes = await srv.api("/api/tabs");
  assert.equal(tabsRes.status, 200);
  assert.equal(tabsRes.json.data.organization.readOnly, true);
  assert.equal(tabsRes.json.data.organization.status, "degraded");
  const source = tabsRes.json.data.tabs[0];

  const viaButton = await srv.api("/api/new-session", { method: "POST", body: { tab: source.id } });
  assert.equal(viaButton.status, 200, viaButton.text);
  assert.ok(viaButton.json.data.nextTabId);
  assert.notEqual(viaButton.json.data.nextTabId, source.id);
  assert.equal(viaButton.json.data.organization.readOnly, true);

  const viaSlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, {
    method: "POST",
    body: { message: "/new" },
  });
  assert.equal(viaSlash.status, 200, viaSlash.text);
  assert.ok(viaSlash.json.data.nextTabId);
  assert.notEqual(viaSlash.json.data.nextTabId, source.id);
  assert.equal(viaSlash.json.data.organization.readOnly, true);
});

test("OMP backend preserves in-place replacement semantics for POST /api/new-session and /new", { skip: isWindows, timeout: 45_000 }, async (t) => {
  const srv = await startTestServer(t, { agent: "omp" });
  const source = (await srv.api("/api/tabs")).json.data.tabs[0];
  const stateBefore = (await srv.api(`/api/state?tab=${encodeURIComponent(source.id)}`)).json.data;

  const viaButton = await srv.api("/api/new-session", { method: "POST", body: { tab: source.id } });
  assert.equal(viaButton.status, 200, viaButton.text);
  assert.equal(viaButton.json.data?.nextTabId, undefined, "OMP POST /api/new-session must replace in place");
  const stateAfter1 = (await srv.api(`/api/state?tab=${encodeURIComponent(source.id)}`)).json.data;
  assert.notEqual(stateAfter1.sessionId, stateBefore.sessionId);

  const viaSlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, {
    method: "POST",
    body: { message: "/new" },
  });
  assert.equal(viaSlash.status, 200, viaSlash.text);
  assert.equal(viaSlash.json.data?.nextTabId, undefined, "OMP /new must replace in place");
  const stateAfter2 = (await srv.api(`/api/state?tab=${encodeURIComponent(source.id)}`)).json.data;
  assert.notEqual(stateAfter2.sessionId, stateAfter1.sessionId);
  assert.equal((await srv.api("/api/tabs")).json.data.tabs.length, 1);
});

test("POST /api/new-session and /new strip forwarded session selectors and initial input while retaining model, extension flags, session dir, and profile", { skip: isWindows, timeout: 45_000 }, async (t) => {
  let inheritedSessionFile = "";
  let customExtensionFile = "";
  const srv = await startTestServer(t, {
    setupProject: async ({ root, project, sessions }) => {
      inheritedSessionFile = path.join(sessions, "inherited-startup.jsonl");
      customExtensionFile = path.join(root, "custom-ext.mjs");
      await writeFile(customExtensionFile, "export default function () {}\n");
      await writeFile(
        inheritedSessionFile,
        `${JSON.stringify({ type: "session", version: 3, id: "inherited-startup-id", timestamp: new Date().toISOString(), cwd: project })}\n`,
      );
      return { inheritedSessionFile, customExtensionFile };
    },
    forwardedPiArgs: ({ agentDir }) => [
      "--session", inheritedSessionFile,
      "--session-id", "explicit-old-id",
      "--continue",
      "--resume",
      "--fork", "fork-source",
      "--prompt", "forwarded prompt",
      "--model", "fake/fake-model",
      "--thinking", "off",
      "--extension", customExtensionFile,
      "--custom-extension-flag", "kept-value",
      "--agent-dir", agentDir,
      "initial inherited input",
      "@inherited.txt",
    ],
  });

  const source = (await srv.api("/api/tabs")).json.data.tabs[0];
  const sourceStateBefore = (await srv.api(`/api/state?tab=${encodeURIComponent(source.id)}`)).json.data;
  assert.equal(sourceStateBefore.sessionId, "inherited-startup-id", "original startup must retain forwarded --session");
  assert.equal(sourceStateBefore.sessionFile, inheritedSessionFile);

  const argvEntries = await srv.readArgvLog();
  const startupLaunch = argvEntries.find((entry) => entry.pid === source.pid);
  assert.ok(startupLaunch, "original startup launch should be recorded");
  assert.ok(startupLaunch.args.includes("--session"), "original startup preserves --session");
  assert.ok(startupLaunch.args.includes("--continue"), "original startup preserves --continue");
  assert.ok(startupLaunch.args.includes("initial inherited input"), "original startup preserves positional input");

  const viaButton = await srv.api("/api/new-session", {
    method: "POST",
    body: { tab: source.id },
  });
  assert.equal(viaButton.status, 200, viaButton.text);
  const buttonTab = viaButton.json.data.tab;
  const buttonState = (await srv.api(`/api/state?tab=${encodeURIComponent(buttonTab.id)}`)).json.data;
  const buttonLaunch = (await srv.readArgvLog()).find((entry) => entry.pid === buttonTab.pid);
  assert.ok(buttonLaunch, "POST /api/new-session launch should be recorded");

  const viaSlash = await srv.api(`/api/prompt?tab=${encodeURIComponent(source.id)}`, {
    method: "POST",
    body: { message: "/new" },
  });
  assert.equal(viaSlash.status, 200, viaSlash.text);
  const slashTab = viaSlash.json.data.tab;
  const slashState = (await srv.api(`/api/state?tab=${encodeURIComponent(slashTab.id)}`)).json.data;
  const slashLaunch = (await srv.readArgvLog()).find((entry) => entry.pid === slashTab.pid);
  assert.ok(slashLaunch, "/new launch should be recorded");

  for (const [label, state, launch] of [
    ["POST /api/new-session", buttonState, buttonLaunch],
    ["/new", slashState, slashLaunch],
  ]) {
    assert.notEqual(state.sessionId, sourceStateBefore.sessionId, `${label} must start with a distinct sessionId`);
    assert.notEqual(state.sessionFile, sourceStateBefore.sessionFile, `${label} must start with a distinct sessionFile`);
    assert.equal(launch.cwd, srv.project);
    for (const removed of ["--session", "--session-id", "--continue", "--resume", "--fork", "--prompt", "initial inherited input", "@inherited.txt"]) {
      assert.equal(launch.args.includes(removed), false, `${label} must strip ${removed}`);
    }
    assert.equal(launch.args[launch.args.indexOf("--model") + 1], "fake/fake-model", `${label} retains --model`);
    assert.equal(launch.args[launch.args.indexOf("--thinking") + 1], "off", `${label} retains --thinking`);
    assert.equal(launch.args[launch.args.indexOf("--session-dir") + 1], srv.sessions, `${label} retains --session-dir`);
    assert.ok(launch.args.includes(customExtensionFile), `${label} retains --extension`);
    assert.equal(launch.args[launch.args.indexOf("--custom-extension-flag") + 1], "kept-value", `${label} retains custom extension flag`);
    assert.equal(launch.args[launch.args.indexOf("--agent-dir") + 1], srv.agentDir, `${label} retains --agent-dir`);
  }
  assert.notEqual(buttonState.sessionId, slashState.sessionId);
  assert.notEqual(buttonState.sessionFile, slashState.sessionFile);

  const sourceStateAfter = (await srv.api(`/api/state?tab=${encodeURIComponent(source.id)}`)).json.data;
  assert.equal(sourceStateAfter.sessionId, sourceStateBefore.sessionId, "source sessionId stays stable");
  assert.equal(sourceStateAfter.sessionFile, sourceStateBefore.sessionFile, "source sessionFile stays stable");
});
