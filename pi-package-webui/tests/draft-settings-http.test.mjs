import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));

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

const root = await mkdtemp(join(tmpdir(), "pi-webui-draft-settings-http-"));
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
    "--no-session",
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

  // Close any initial tab so server has zero live tabs (pure draft state)
  const initialTabs = await requestJson("/api/tabs");
  assert.equal(initialTabs.status, 200);
  const initialIds = (initialTabs.json.data?.tabs || []).map((tab) => tab.id);
  if (initialIds.length) {
    const closed = await requestJson("/api/tabs/close", { method: "POST", body: { ids: initialIds, allowEmpty: true } });
    assert.equal(closed.status, 200);
  }
  const zeroTabs = await requestJson("/api/tabs");
  assert.equal((zeroTabs.json.data?.tabs || []).length, 0, "server should have zero tabs before draft settings requests");

  // 1. Draft GET /api/settings succeeds without starting a thread
  const getInitial = await requestJson(`/api/settings?draft=1&cwd=${encodeURIComponent(project)}`);
  assert.equal(getInitial.status, 200);
  assert.equal(getInitial.json.ok, true);
  assert.equal(typeof getInitial.json.data?.settings, "object");

  // 2. Normal draft POST /api/settings (non-reload setting) persists cleanly
  const normalSave = await requestJson(`/api/settings?draft=1&cwd=${encodeURIComponent(project)}`, {
    method: "POST",
    body: { settings: { doubleEscapeAction: "fork", autocompleteMaxVisible: 15 }, reload: false },
  });
  assert.equal(normalSave.status, 200, `normal draft save failed: ${JSON.stringify(normalSave.json)}`);
  assert.equal(normalSave.json.ok, true);
  assert.equal(normalSave.json.data.reloaded, false);
  assert.equal(normalSave.json.data.tab, null);
  assert.equal(normalSave.json.data.settings.doubleEscapeAction, "fork");
  assert.equal(normalSave.json.data.settings.autocompleteMaxVisible, 15);

  // 3. Reload-recommended draft POST /api/settings with reload:true persists cleanly without crashing or starting a tab
  const reloadSave = await requestJson(`/api/settings?draft=1&cwd=${encodeURIComponent(project)}`, {
    method: "POST",
    body: { settings: { transport: "websocket", blockImages: true }, reload: true },
  });
  assert.equal(reloadSave.status, 200, `reload-recommended draft save failed: ${JSON.stringify(reloadSave.json)}`);
  assert.equal(reloadSave.json.ok, true);
  assert.equal(reloadSave.json.data.reloaded, false);
  assert.equal(reloadSave.json.data.tab, null);
  assert.equal(reloadSave.json.data.settings.transport, "websocket");
  assert.equal(reloadSave.json.data.settings.blockImages, true);
  assert.ok(reloadSave.json.data.reloadRecommended.includes("Transport"));
  assert.ok(reloadSave.json.data.reloadRecommended.includes("Block images"));

  // 4. Persisted Pi settings reflect the draft writes and zero tabs were started
  const persisted = JSON.parse(await readFile(join(agent, "settings.json"), "utf8"));
  assert.equal(persisted.doubleEscapeAction, "fork");
  assert.equal(persisted.transport, "websocket");
  assert.equal(persisted.images?.blockImages ?? persisted.blockImages, true);

  const reread = await requestJson(`/api/settings?draft=1&cwd=${encodeURIComponent(project)}`);
  assert.equal(reread.status, 200);
  assert.equal(reread.json.data.settings.doubleEscapeAction, "fork");
  assert.equal(reread.json.data.settings.transport, "websocket");
  assert.equal(reread.json.data.settings.blockImages, true);

  const afterTabs = await requestJson("/api/tabs");
  assert.equal((afterTabs.json.data?.tabs || []).length, 0, "draft POST /api/settings must not start any thread");

  console.log("draft-settings-http.test.mjs passed");
} finally {
  await stopServer(child);
  await rm(root, { recursive: true, force: true });
}
