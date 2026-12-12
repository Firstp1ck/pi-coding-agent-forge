import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const defaultModel = { provider: "fake", id: "fake-model" };
const alternateModel = { provider: "fake", id: "fake-model-alt" };

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function stopServer(child) {
  if (!child?.pid) return;
  const signalGroup = (signal) => {
    try { process.kill(-child.pid, signal); } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  let timer;
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => child.once("exit", resolve));
  try {
    signalGroup("SIGTERM");
    await Promise.race([exited, new Promise((resolve) => { timer = setTimeout(resolve, 3_000); })]);
  } finally {
    clearTimeout(timer);
    signalGroup("SIGKILL");
    await Promise.race([exited, delay(1_000)]);
  }
}

const root = await mkdtemp(join(tmpdir(), "pi-webui-defaults-http-"));
let child;
let output = "";
try {
  const project = join(root, "project");
  const agent = join(root, "agent");
  const sessions = join(root, "sessions");
  const settingsFile = join(root, "settings.json");
  for (const directory of [project, agent, sessions, join(root, "home")]) await mkdir(directory);
  await writeFile(settingsFile, "{}\n");

  const port = await freePort();
  const baseURL = `http://127.0.0.1:${port}`;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("PI_") && !key.startsWith("FAKE_PI_")));
  child = spawn(process.execPath, [
    join(packageRoot, "bin/pi-webui.mjs"),
    "--cwd", project,
    "--host", "127.0.0.1",
    "--port", String(port),
    "--pi", join(packageRoot, "tests/fixtures/fake-pi.mjs"),
    "--", "--session-dir", sessions,
  ], {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...env,
      NODE_ENV: "test",
      HOME: join(root, "home"),
      XDG_CONFIG_HOME: join(root, "config"),
      XDG_CACHE_HOME: join(root, "cache"),
      XDG_STATE_HOME: join(root, "state"),
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: "/dev/null",
      PI_CODING_AGENT_DIR: agent,
      PI_WEBUI_SETTINGS_FILE: settingsFile,
      FAKE_PI_SETTINGS_TOOLS: "1",
      PI_WEBUI_UPDATE_TEST_HOME: join(root, "update-coordination"),
      PI_WEBUI_RPC_SUPERVISOR: "0",
      FAKE_PI_SESSION_OWNERSHIP: "1",
    },
  });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { output = (output + chunk).slice(-32_000); });

  let ready = false;
  for (let attempt = 0; attempt < 80 && child.exitCode === null; attempt += 1) {
    try {
      if ((await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) })).ok) { ready = true; break; }
    } catch {}
    await delay(100);
  }
  assert.equal(ready, true, `server failed to start:\n${output}`);

  async function requestJson(pathname, { method = "GET", body } = {}) {
    const res = await fetch(`${baseURL}${pathname}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json() };
  }

  // 1. Initial defaults are unset
  const initialDefaults = await requestJson("/api/webui-defaults");
  assert.equal(initialDefaults.status, 200);
  assert.deepEqual(initialDefaults.json.data.persisted, {
    model: null,
    thinkingLevel: null,
    thinkingOutputVisible: null,
  });

  // 2. Validation rejects invalid fields
  assert.equal((await requestJson("/api/webui-defaults", { method: "PUT", body: {} })).status, 400);
  assert.equal((await requestJson("/api/webui-defaults", { method: "PUT", body: { model: { provider: "fake" } } })).status, 400);
  assert.equal((await requestJson("/api/webui-defaults", { method: "PUT", body: { thinkingLevel: "extreme" } })).status, 400);
  assert.equal((await requestJson("/api/webui-defaults", { method: "PUT", body: { thinkingOutputVisible: "yes" } })).status, 400);

  // 3. Create two open tabs; verify per-tab model & thinking remain independent
  const tabA = (await requestJson("/api/tabs")).json.data.tabs[0];
  const tabB = (await requestJson("/api/tabs", { method: "POST", body: {} })).json.data.tab;
  assert.notEqual(tabA.id, tabB.id);

  assert.equal((await requestJson(`/api/model?tab=${encodeURIComponent(tabA.id)}`, {
    method: "POST",
    body: { provider: alternateModel.provider, modelId: alternateModel.id },
  })).status, 200);
  assert.equal((await requestJson(`/api/thinking?tab=${encodeURIComponent(tabA.id)}`, {
    method: "POST",
    body: { level: "high" },
  })).status, 200);

  const stateA1 = (await requestJson(`/api/state?tab=${encodeURIComponent(tabA.id)}`)).json.data;
  const stateB1 = (await requestJson(`/api/state?tab=${encodeURIComponent(tabB.id)}`)).json.data;
  assert.deepEqual(stateA1.model, alternateModel);
  assert.equal(stateA1.thinkingLevel, "high");
  assert.deepEqual(stateB1.model, defaultModel);
  assert.equal(stateB1.thinkingLevel, "off");

  // Per-tab changes must NOT mutate WebUI defaults
  assert.deepEqual((await requestJson("/api/webui-defaults")).json.data.persisted, {
    model: null,
    thinkingLevel: null,
    thinkingOutputVisible: null,
  });

  // 4. Save WebUI defaults: open tabs MUST remain unchanged
  const maximum = await requestJson("/api/webui-defaults", { method: "PUT", body: { thinkingLevel: "max" } });
  assert.equal(maximum.status, 200);
  assert.equal(maximum.json.data.persisted.thinkingLevel, "max");
  const saved = await requestJson("/api/webui-defaults", {
    method: "PUT",
    body: {
      model: { provider: alternateModel.provider, modelId: alternateModel.id },
      thinkingLevel: "medium",
      thinkingOutputVisible: false,
    },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.data.persisted, {
    model: { provider: alternateModel.provider, modelId: alternateModel.id },
    thinkingLevel: "medium",
    thinkingOutputVisible: false,
  });

  const persistedFile = JSON.parse(await readFile(settingsFile, "utf8"));
  assert.deepEqual(persistedFile.sessionDefaults, {
    model: { provider: alternateModel.provider, modelId: alternateModel.id },
    thinkingLevel: "medium",
    thinkingOutputVisible: false,
  });

  const stateA2 = (await requestJson(`/api/state?tab=${encodeURIComponent(tabA.id)}`)).json.data;
  const stateB2 = (await requestJson(`/api/state?tab=${encodeURIComponent(tabB.id)}`)).json.data;
  assert.deepEqual(stateA2.model, alternateModel);
  assert.equal(stateA2.thinkingLevel, "high");
  assert.deepEqual(stateB2.model, defaultModel);
  assert.equal(stateB2.thinkingLevel, "off");

  // 5. Draft model catalog surfaces effective WebUI defaults
  const draftModels = (await requestJson("/api/models?draft=1")).json.data;
  assert.equal(draftModels.defaultProvider, alternateModel.provider);
  assert.equal(draftModels.defaultModel, alternateModel.id);
  assert.equal(draftModels.defaultThinkingLevel, "medium");

  // 6. Newly created tab inherits WebUI default model and thinking effort
  const tabC = (await requestJson("/api/tabs", { method: "POST", body: {} })).json.data.tab;
  const stateC = (await requestJson(`/api/state?tab=${encodeURIComponent(tabC.id)}`)).json.data;
  assert.deepEqual(stateC.model, alternateModel);
  assert.equal(stateC.thinkingLevel, "medium");

  // 7. Resetting WebUI defaults back to null inherits Pi defaults for subsequent new tabs
  const cleared = await requestJson("/api/webui-defaults", {
    method: "PUT",
    body: { model: null, thinkingLevel: null },
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.json.data.persisted, {
    model: null,
    thinkingLevel: null,
    thinkingOutputVisible: false,
  });
  const tabD = (await requestJson("/api/tabs", { method: "POST", body: {} })).json.data.tab;
  const stateD = (await requestJson(`/api/state?tab=${encodeURIComponent(tabD.id)}`)).json.data;
  assert.deepEqual(stateD.model, defaultModel);
  assert.equal(stateD.thinkingLevel, "off");

  const prompt = await requestJson(`/api/prompt?tab=${encodeURIComponent(tabD.id)}`, {
    method: "POST", body: { message: "fixture save Web UI preferences" },
  });
  assert.equal(prompt.status, 200, JSON.stringify(prompt.json));
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && (await requestJson("/api/webui-defaults")).json.data.persisted.thinkingLevel !== "low") await delay(50);
  assert.equal((await requestJson("/api/webui-output-mode")).json.data.persistedDefault, "compact-v1");
  assert.equal((await requestJson("/api/interface-preferences")).json.data.layout.sidePanel.placement, "left");
  assert.equal((await requestJson("/api/models?draft=1")).json.data.defaultThinkingLevel, "low");
  const tabE = (await requestJson("/api/tabs", { method: "POST", body: {} })).json.data.tab;
  assert.equal((await requestJson(`/api/state?tab=${encodeURIComponent(tabE.id)}`)).json.data.thinkingLevel, "low");
  assert.equal((await requestJson(`/api/state?tab=${encodeURIComponent(tabD.id)}`)).json.data.thinkingLevel, "off");

  console.log("webui-defaults-http.test.mjs passed");
} finally {
  await stopServer(child);
  await rm(root, { recursive: true, force: true });
}
