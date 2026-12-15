import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { forwardedPiAgentDir, piProfileAgentDir } from "../lib/agent-backend.mjs";
import { noProjectPiArgs } from "../lib/server/no-project-workspaces.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const STARTUP_TIMEOUT_MS = 90_000;

// Pi reads `--agent-dir <dir>` itself: the last one before `--` wins, `~` is the
// home directory and a relative value is relative to the directory Pi runs in.
const home = resolve("/home/user");
const spawnCwd = resolve("/work/project");
const urlProfile = resolve("/profiles/with spaces #1");
const profilePaths = [[pathToFileURL(urlProfile).href, urlProfile]];
if (process.platform === "win32") {
  for (const prefix of ["/c", "/mnt/c", "/cygdrive/c"]) profilePaths.push([prefix + "/profiles/x", "C:\\profiles\\x"]);
}
for (const [value, expected] of profilePaths) {
  const cwd = process.platform === "win32" ? "D:\\work\\project" : spawnCwd;
  const args = ["--agent-dir", value];
  assert.equal(forwardedPiAgentDir(args, cwd), expected);
  assert.equal(piProfileAgentDir({ piArgs: [], spawnCwd: cwd, env: { PI_CODING_AGENT_DIR: value } }), expected);
  assert.equal(forwardedPiAgentDir(noProjectPiArgs(args, cwd), resolve("/private/tab")), expected);
}
const forwarded = noProjectPiArgs(["--agent-dir", "../shared", "--", "ignored"], spawnCwd);
assert.equal(forwardedPiAgentDir(forwarded, resolve("/private/new-tab")), resolve(spawnCwd, "../shared"));
assert.deepEqual(noProjectPiArgs(["--agent-dir", "~/shared"], spawnCwd), ["--agent-dir", "~/shared"]);
assert.equal(forwardedPiAgentDir([], spawnCwd, home), "");
assert.equal(forwardedPiAgentDir(["--agent-dir=x"], spawnCwd, home), "", "Pi has no --agent-dir=value form");
assert.equal(forwardedPiAgentDir(["--agent-dir", "first", "--model", "m", "--agent-dir", "../second"], spawnCwd, home), resolve("/work/second"));
assert.equal(forwardedPiAgentDir(["--agent-dir", "a", "--", "--agent-dir", "b"], spawnCwd, home), resolve(spawnCwd, "a"), "arguments after -- are messages");
assert.equal(forwardedPiAgentDir(["--agent-dir", "~/profiles/work"], spawnCwd, home), join(home, "profiles", "work"));
assert.equal(forwardedPiAgentDir(["--agent-dir", "~"], spawnCwd, home), home);
assert.equal(piProfileAgentDir({ piArgs: ["--agent-dir", "p"], spawnCwd, env: { PI_CODING_AGENT_DIR: resolve("/env/agent") }, home }), resolve(spawnCwd, "p"), "the flag overrides the environment");
assert.equal(piProfileAgentDir({ piArgs: [], spawnCwd, env: { PI_CODING_AGENT_DIR: resolve("/env/agent") }, home }), resolve("/env/agent"));
assert.equal(piProfileAgentDir({ piArgs: [], spawnCwd, env: {}, home }), join(home, ".pi", "agent"));

async function freePort() {
  const server = createServer();
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", done);
  });
  const { port } = server.address();
  await new Promise((done, reject) => server.close((error) => error ? reject(error) : done()));
  return port;
}

async function stopServer(child) {
  if (!child?.pid) return;
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((done) => child.once("exit", done));
  const signal = (name) => {
    try {
      if (process.platform === "win32") child.kill(name);
      else process.kill(-child.pid, name);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  signal("SIGTERM");
  await Promise.race([exited, delay(3_000)]);
  signal("SIGKILL");
  await Promise.race([exited, delay(1_000)]);
}

const root = await mkdtemp(join(tmpdir(), "pi-webui-scoped-models-agent-dir-"));
let child;
let output = "";
try {
  const project = join(root, "project");
  const envAgent = join(root, "env-agent");
  const forwardedAgent = join(root, "forwarded-agent");
  const sessions = join(root, "sessions");
  const webuiSettings = join(root, "webui", "settings.json");
  for (const directory of [project, envAgent, forwardedAgent, sessions, join(root, "home"), join(root, "webui")]) await mkdir(directory, { recursive: true });
  await writeFile(webuiSettings, "{}\n");
  const envSettingsText = `${JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-model", enabledModels: ["fake/fake-model"] }, null, 2)}\n`;
  await writeFile(join(envAgent, "settings.json"), envSettingsText);
  await writeFile(join(forwardedAgent, "settings.json"), `${JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-model-alt", enabledModels: ["fake/fake-model-alt"], theme: "light" }, null, 2)}\n`);

  const port = await freePort();
  const baseURL = `http://127.0.0.1:${port}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PI_") && !key.startsWith("FAKE_PI_")));
  child = spawn(process.execPath, [
    join(packageRoot, "bin/pi-webui.mjs"),
    "--cwd", project,
    "--host", "127.0.0.1",
    "--port", String(port),
    "--no-session",
    "--pi", join(packageRoot, "tests/fixtures/fake-pi.mjs"),
    // The first value is overridden; the second is relative to the tab's cwd.
    "--", "--session-dir", sessions, "--agent-dir", "ignored-agent", "--agent-dir", "../forwarded-agent",
  ], {
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...env,
      NODE_ENV: "test",
      HOME: join(root, "home"),
      USERPROFILE: join(root, "home"),
      XDG_CONFIG_HOME: join(root, "config"),
      XDG_CACHE_HOME: join(root, "cache"),
      XDG_STATE_HOME: join(root, "state"),
      GIT_CONFIG_NOSYSTEM: "1",
      PI_CODING_AGENT_DIR: envAgent,
      PI_WEBUI_SETTINGS_FILE: webuiSettings,
      PI_WEBUI_UPDATE_TEST_HOME: join(root, "update-coordination"),
      PI_WEBUI_RPC_SUPERVISOR: "0",
      FAKE_PI_SESSION_OWNERSHIP: "1",
    },
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output = (output + chunk).slice(-32_000); });

  let ready = false;
  const startupDeadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < startupDeadline && child.exitCode === null) {
    try {
      if ((await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok) { ready = true; break; }
    } catch {}
    await delay(200);
  }
  assert.equal(ready, true, `server failed to start:\n${output}`);

  async function requestJson(pathname, { method = "GET", body } = {}) {
    const res = await fetch(`${baseURL}${pathname}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    return { status: res.status, json: await res.json() };
  }

  const tabs = await requestJson("/api/tabs");
  const tabId = tabs.json.data?.tabs?.[0]?.id;
  assert.ok(tabId, `expected an initial tab: ${JSON.stringify(tabs.json)}`);
  const tabPath = `/api/scoped-models?tab=${encodeURIComponent(tabId)}`;
  const draftPath = `/api/scoped-models?draft=1&cwd=${encodeURIComponent(project)}`;

  // 1. Live and draft scopes read the forwarded profile, not PI_CODING_AGENT_DIR.
  const live = await requestJson(tabPath);
  assert.equal(live.status, 200, JSON.stringify(live.json));
  assert.deepEqual(live.json.data.globalPatterns, ["fake/fake-model-alt"]);
  assert.equal(live.json.data.source, "global");
  const draft = await requestJson(draftPath);
  assert.equal(draft.status, 200, JSON.stringify(draft.json));
  assert.deepEqual(draft.json.data.globalPatterns, ["fake/fake-model-alt"]);

  // 2. The draft catalog and WebUI defaults show the forwarded profile's Pi defaults.
  const draftModels = await requestJson(`/api/models?draft=1&cwd=${encodeURIComponent(project)}`);
  assert.equal(draftModels.status, 200, JSON.stringify(draftModels.json));
  assert.equal(draftModels.json.data.defaultModel, "fake-model-alt");
  assert.deepEqual(draftModels.json.data.enabledModels, ["fake/fake-model-alt"]);
  assert.equal(draftModels.json.data.webuiDefaults.piDefaults.model.modelId, "fake-model-alt");
  const defaults = await requestJson("/api/webui-defaults");
  assert.equal(defaults.status, 200, JSON.stringify(defaults.json));
  assert.equal(defaults.json.data.piDefaults.model.modelId, "fake-model-alt");

  // 3. A Global save writes the forwarded profile, keeps its other settings and leaves the environment's profile alone.
  const saved = await requestJson(tabPath, {
    method: "PUT",
    body: { target: "global", patterns: ["fake/fake-model-alt", "fake/fake-model"], revision: live.json.data.revision },
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(JSON.parse(await readFile(join(forwardedAgent, "settings.json"), "utf8")), {
    defaultProvider: "fake", defaultModel: "fake-model-alt", enabledModels: ["fake/fake-model-alt", "fake/fake-model"], theme: "light",
  });
  assert.equal(await readFile(join(envAgent, "settings.json"), "utf8"), envSettingsText);

  // 4. The draft editor and WebUI cycling see the same saved list.
  assert.deepEqual((await requestJson(draftPath)).json.data.globalPatterns, ["fake/fake-model-alt", "fake/fake-model"]);
  const cycled = await requestJson(`/api/model-cycle?tab=${encodeURIComponent(tabId)}`, { method: "POST", body: { direction: "forward" } });
  assert.equal(cycled.status, 200, JSON.stringify(cycled.json));
  assert.equal(cycled.json.data.scopeSource, "global");
  assert.equal(cycled.json.data.count, 2, "cycling uses the forwarded profile's two models, not the environment's one");

  await mkdir(join(project, ".pi"), { recursive: true });
  await writeFile(join(project, ".pi", "settings.json"), JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-model" }));
  const launchDraft = await requestJson(`/api/models?draft=1&cwd=${encodeURIComponent(project)}`);
  assert.equal(launchDraft.json.data.defaultModel, "fake-model");
  const privateDraft = await requestJson("/api/models?draft=1");
  assert.equal(privateDraft.json.data.defaultModel, "fake-model-alt", "No Project ignores the launch folder's project settings and cached defaults");
  const noProjectDraft = await requestJson("/api/scoped-models?draft=1");
  const created = await requestJson("/api/tabs", { method: "POST", body: { workspaceKind: "no-project" } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const noProject = await requestJson(`/api/scoped-models?tab=${encodeURIComponent(created.json.data.tab.id)}`);
  assert.equal(noProject.json.data.projectAvailable, false);
  assert.deepEqual(noProjectDraft.json.data.globalPatterns, ["fake/fake-model-alt", "fake/fake-model"]);
  assert.deepEqual(noProject.json.data.globalPatterns, noProjectDraft.json.data.globalPatterns);
  console.log("scoped-models-agent-dir.test.mjs passed");
} finally {
  await stopServer(child);
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
