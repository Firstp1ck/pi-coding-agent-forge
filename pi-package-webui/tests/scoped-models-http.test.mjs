import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { enforceRoutePolicyPreamble, matchRoutePolicy } from "../lib/server/route-policy.mjs";

const packageRoot = fileURLToPath(new URL("../", import.meta.url));
const STARTUP_TIMEOUT_MS = 90_000;

// Route policy: reads work for both backends, writes never touch OMP settings.
assert.equal(matchRoutePolicy("GET", "/api/scoped-models")?.tab, "draft-ok");
assert.equal(matchRoutePolicy("PUT", "/api/scoped-models")?.tab, "draft-ok");
assert.equal(matchRoutePolicy("POST", "/api/scoped-models/resolve")?.tab, "draft-ok");
// The preview writes nothing, so it also works under OMP.
assert.doesNotThrow(() => enforceRoutePolicyPreamble({ method: "POST", socket: { remoteAddress: "127.0.0.1" } }, "/api/scoped-models/resolve", { agent: "omp" }));
assert.doesNotThrow(() => enforceRoutePolicyPreamble({ method: "GET", socket: { remoteAddress: "127.0.0.1" } }, "/api/scoped-models", { agent: "omp" }));
assert.throws(
  () => enforceRoutePolicyPreamble({ method: "PUT", socket: { remoteAddress: "127.0.0.1" } }, "/api/scoped-models", { agent: "omp" }),
  (error) => error.statusCode === 501,
);
assert.doesNotThrow(() => enforceRoutePolicyPreamble({ method: "PUT", socket: { remoteAddress: "10.0.0.2" } }, "/api/scoped-models", { agent: "pi" }));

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
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => child.once("exit", resolve));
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

const root = await mkdtemp(join(tmpdir(), "pi-webui-scoped-models-http-"));
let child;
let events;
let output = "";
try {
  const project = join(root, "project");
  const agent = join(root, "agent");
  const sessions = join(root, "sessions");
  const webuiSettings = join(root, "webui", "settings.json");
  for (const directory of [project, agent, sessions, join(root, "home"), join(root, "webui"), join(project, ".pi")]) await mkdir(directory, { recursive: true });
  await writeFile(webuiSettings, "{}\n");
  await writeFile(join(agent, "settings.json"), `${JSON.stringify({ defaultProvider: "fake", defaultModel: "fake-model", theme: "dark" }, null, 2)}\n`);
  // The launch folder has a project scope; drafts without a project must not see it.
  await writeFile(join(project, ".pi", "settings.json"), `${JSON.stringify({ quietStartup: true }, null, 2)}\n`);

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
      PI_CODING_AGENT_DIR: agent,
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

  // Collect server events for the tab so the save broadcast can be checked.
  let eventText = "";
  const eventsController = new AbortController();
  events = fetch(`${baseURL}/api/events?tab=${encodeURIComponent(tabId)}`, { signal: eventsController.signal })
    .then(async (res) => {
      for await (const chunk of res.body) eventText += Buffer.from(chunk).toString("utf8");
    })
    .catch(() => {});
  events.abort = () => eventsController.abort();

  // 1. No scope: empty models, every layer absent.
  const initial = await requestJson(tabPath);
  assert.equal(initial.status, 200, JSON.stringify(initial.json));
  assert.deepEqual(
    { ...initial.json.data, revision: undefined, rpcRunning: undefined },
    {
      models: [], patterns: [], source: "none", scopeState: "unconfigured",
      globalPatterns: null, projectPatterns: null, globalState: "ok", projectState: "ok", projectAvailable: true,
      revision: undefined, editable: true, rpcRunning: undefined,
    },
  );
  assert.equal(typeof initial.json.data.revision, "string");

  // 2. Project save keeps order, unknown and manual patterns, and resolves only matches.
  const projectSave = await requestJson(tabPath, {
    method: "PUT",
    body: { target: "project", patterns: ["fake/fake-model-alt", "gone/model:high", "fake/fake-model"], revision: initial.json.data.revision },
  });
  assert.equal(projectSave.status, 200, JSON.stringify(projectSave.json));
  assert.equal(projectSave.json.data.source, "project");
  assert.equal(projectSave.json.data.scopeState, "matched");
  assert.deepEqual(projectSave.json.data.projectPatterns, ["fake/fake-model-alt", "gone/model:high", "fake/fake-model"]);
  assert.deepEqual(projectSave.json.data.models.map((model) => `${model.provider}/${model.id}`), ["fake/fake-model-alt", "fake/fake-model"]);
  assert.notEqual(projectSave.json.data.revision, initial.json.data.revision);
  assert.deepEqual(JSON.parse(await readFile(join(project, ".pi", "settings.json"), "utf8")), {
    quietStartup: true,
    enabledModels: ["fake/fake-model-alt", "gone/model:high", "fake/fake-model"],
  });
  assert.deepEqual(await readdir(join(project, ".pi")), ["settings.json"], "backups stay out of the project");
  const backupRoot = join(root, "webui", "settings-backups");
  assert.equal((await readdir(backupRoot)).filter((name) => name.startsWith("project-")).length, 1);

  // 3. The save is broadcast to open clients.
  const broadcastDeadline = Date.now() + 5_000;
  while (!eventText.includes("scoped_models_changed") && Date.now() < broadcastDeadline) await delay(50);
  assert.match(eventText, /"type":"scoped_models_changed","target":"project"/);

  // 4. WebUI cycling follows the saved scope order.
  const cycled = await requestJson(`/api/model-cycle?tab=${encodeURIComponent(tabId)}`, { method: "POST", body: { direction: "forward" } });
  assert.equal(cycled.status, 200, JSON.stringify(cycled.json));
  assert.equal(cycled.json.data.scoped, true);
  assert.equal(cycled.json.data.scopeSource, "project");
  assert.equal(cycled.json.data.count, 2);

  // 5. A stale revision is rejected without writing.
  const stale = await requestJson(tabPath, { method: "PUT", body: { target: "project", patterns: ["fake/fake-model"], revision: initial.json.data.revision } });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.ok, false);
  assert.equal(stale.json.code, "CONFLICT");
  assert.match(stale.json.error, /changed since it was loaded/);
  assert.deepEqual(JSON.parse(await readFile(join(project, ".pi", "settings.json"), "utf8")).enabledModels[0], "fake/fake-model-alt");

  // 6. Invalid input is rejected.
  for (const body of [
    { target: "runtime", patterns: ["a/b"], revision: projectSave.json.data.revision },
    { target: "project", patterns: "fake/*", revision: projectSave.json.data.revision },
    { target: "project", patterns: [42], revision: projectSave.json.data.revision },
    { target: "project", patterns: ["a/b"] },
  ]) {
    const rejected = await requestJson(tabPath, { method: "PUT", body });
    assert.equal(rejected.status, 400, `${JSON.stringify(body)} -> ${JSON.stringify(rejected.json)}`);
  }

  // 7. Unmatched scope is reported distinctly.
  const unmatched = await requestJson(tabPath, { method: "PUT", body: { target: "project", patterns: ["nobody/*"], revision: projectSave.json.data.revision } });
  assert.equal(unmatched.status, 200, JSON.stringify(unmatched.json));
  assert.equal(unmatched.json.data.scopeState, "unmatched");
  assert.deepEqual(unmatched.json.data.models, []);
  const fallbackCycle = await requestJson(`/api/model-cycle?tab=${encodeURIComponent(tabId)}`, { method: "POST", body: { direction: "forward" } });
  assert.equal(fallbackCycle.status, 200, JSON.stringify(fallbackCycle.json));
  assert.equal(fallbackCycle.json.data.scoped, false, "an unmatched scope keeps the all-models cycle fallback");

  // 8. A draft without a project has only the global layer and never reads the launch folder.
  const noProject = await requestJson("/api/scoped-models?draft=1");
  assert.equal(noProject.status, 200, JSON.stringify(noProject.json));
  assert.equal(noProject.json.data.projectAvailable, false);
  assert.equal(noProject.json.data.projectPatterns, null);
  assert.equal(noProject.json.data.source, "none");
  const noProjectProjectSave = await requestJson("/api/scoped-models", {
    method: "PUT",
    body: { draft: true, target: "project", patterns: ["fake/fake-model"], revision: noProject.json.data.revision },
  });
  assert.equal(noProjectProjectSave.status, 400);
  const globalSave = await requestJson("/api/scoped-models", {
    method: "PUT",
    body: { draft: true, target: "global", patterns: ["fake/*"], revision: noProject.json.data.revision },
  });
  assert.equal(globalSave.status, 200, JSON.stringify(globalSave.json));
  assert.equal(globalSave.json.data.source, "global");
  assert.deepEqual(globalSave.json.data.globalPatterns, ["fake/*"]);
  assert.deepEqual(JSON.parse(await readFile(join(agent, "settings.json"), "utf8")), {
    defaultProvider: "fake", defaultModel: "fake-model", theme: "dark", enabledModels: ["fake/*"],
  });

  // 9. A project draft sees both layers; the project layer wins.
  const projectDraft = await requestJson(`/api/scoped-models?draft=1&cwd=${encodeURIComponent(project)}`);
  assert.equal(projectDraft.status, 200, JSON.stringify(projectDraft.json));
  assert.equal(projectDraft.json.data.projectAvailable, true);
  assert.equal(projectDraft.json.data.source, "project");
  assert.deepEqual(projectDraft.json.data.projectPatterns, ["nobody/*"]);
  assert.deepEqual(projectDraft.json.data.globalPatterns, ["fake/*"]);

  // 10. Project [] masks global; removing the project layer falls back to global.
  const explicitAll = await requestJson("/api/scoped-models", {
    method: "PUT",
    body: { draft: true, cwd: project, target: "project", patterns: [], revision: projectDraft.json.data.revision },
  });
  assert.equal(explicitAll.status, 200, JSON.stringify(explicitAll.json));
  assert.deepEqual(explicitAll.json.data.projectPatterns, []);
  assert.equal(explicitAll.json.data.source, "project");
  assert.equal(explicitAll.json.data.scopeState, "unconfigured");
  const inherited = await requestJson(tabPath, { method: "PUT", body: { target: "project", patterns: null, revision: explicitAll.json.data.revision } });
  assert.equal(inherited.status, 200, JSON.stringify(inherited.json));
  assert.equal(inherited.json.data.projectPatterns, null);
  assert.equal(inherited.json.data.source, "global");
  assert.deepEqual(inherited.json.data.models.map((model) => `${model.provider}/${model.id}`), ["fake/fake-model", "fake/fake-model-alt"]);
  assert.deepEqual(JSON.parse(await readFile(join(project, ".pi", "settings.json"), "utf8")), { quietStartup: true });

  // 11. Unknown tabs fail; draft revisions from another workspace conflict.
  assert.equal((await requestJson("/api/scoped-models?tab=missing-tab")).status, 404);
  const crossWorkspace = await requestJson(tabPath, { method: "PUT", body: { target: "global", patterns: ["fake/fake-model"], revision: noProject.json.data.revision } });
  assert.equal(crossWorkspace.status, 409);

  // 12. The resolve preview uses Pi's matching on the tab catalog and writes nothing.
  const resolvePath = `/api/scoped-models/resolve?tab=${encodeURIComponent(tabId)}`;
  const settingsBeforePreview = await Promise.all([readFile(join(agent, "settings.json"), "utf8"), readFile(join(project, ".pi", "settings.json"), "utf8")]);
  const eventsBeforePreview = eventText.split("scoped_models_changed").length;
  const preview = async (body, pathname = resolvePath) => requestJson(pathname, { method: "POST", body });
  const wildcard = await preview({ patterns: ["fake/*"] });
  assert.equal(wildcard.status, 200, JSON.stringify(wildcard.json));
  assert.deepEqual(wildcard.json.data.models.map((model) => `${model.provider}/${model.id}`), ["fake/fake-model", "fake/fake-model-alt"]);
  const withEffort = await preview({ patterns: ["fake/fake-model-alt:high", "gone/model", " fake/fake-model "] });
  assert.equal(withEffort.status, 200, JSON.stringify(withEffort.json));
  assert.deepEqual(withEffort.json.data.models.map((model) => model.scopePattern), ["fake/fake-model-alt:high", "fake/fake-model"]);
  assert.deepEqual(withEffort.json.data.models.map((model) => `${model.provider}/${model.id}`), ["fake/fake-model-alt", "fake/fake-model"]);
  assert.deepEqual((await preview({ patterns: [] })).json, { ok: true, data: { models: [], matchedPatterns: [] } });
  // Pi matches provider/model prefixes, so fake/fake-model-al names fake-model-alt. The
  // preview reports it as matched even when an earlier wildcard already claimed the model.
  const fuzzy = await preview({ patterns: ["fake/*", "fake/fake-model-al", "gone/model"] });
  assert.equal(fuzzy.status, 200, JSON.stringify(fuzzy.json));
  assert.deepEqual(fuzzy.json.data.matchedPatterns, ["fake/*", "fake/fake-model-al"]);
  assert.deepEqual(fuzzy.json.data.models.map((model) => model.scopePattern), ["fake/*", "fake/*"]);
  const fuzzyAlone = await preview({ patterns: ["fake/fake-model-al"] });
  assert.deepEqual(fuzzyAlone.json.data.models.map((model) => `${model.provider}/${model.id}:${model.scopePattern}`), ["fake/fake-model-alt:fake/fake-model-al"]);
  assert.deepEqual((await preview({ patterns: ["nobody/*"] })).json.data.models, []);
  for (const body of [{ patterns: null }, { patterns: "fake/*" }, { patterns: [42] }, { patterns: ["a\nb"] }, {}]) {
    assert.equal((await preview(body)).status, 400, JSON.stringify(body));
  }
  const draftPreview = await preview({ draft: true, cwd: project, patterns: ["fake/*"] }, "/api/scoped-models/resolve");
  assert.equal(draftPreview.status, 200, JSON.stringify(draftPreview.json));
  assert.ok(Array.isArray(draftPreview.json.data.models));
  assert.equal((await preview({ patterns: ["fake/*"] }, "/api/scoped-models/resolve?tab=missing-tab")).status, 404);
  assert.deepEqual(await Promise.all([readFile(join(agent, "settings.json"), "utf8"), readFile(join(project, ".pi", "settings.json"), "utf8")]), settingsBeforePreview);
  await delay(200);
  assert.equal(eventText.split("scoped_models_changed").length, eventsBeforePreview, "a preview broadcasts nothing");

  // 13. A malformed enabledModels value is reported on read and refused on save with a machine code.
  const invalidProjectText = JSON.stringify({ quietStartup: true, enabledModels: "fake/*" });
  await writeFile(join(project, ".pi", "settings.json"), invalidProjectText);
  const invalidRead = await requestJson(tabPath);
  assert.equal(invalidRead.status, 200, JSON.stringify(invalidRead.json));
  assert.equal(invalidRead.json.data.projectState, "invalid");
  const invalidSave = await requestJson(tabPath, { method: "PUT", body: { target: "project", patterns: ["fake/fake-model"], revision: invalidRead.json.data.revision } });
  assert.equal(invalidSave.status, 409, JSON.stringify(invalidSave.json));
  assert.equal(invalidSave.json.code, "MALFORMED");
  assert.match(invalidSave.json.error, /enabledModels.*not a list of model patterns/);
  assert.equal(await readFile(join(project, ".pi", "settings.json"), "utf8"), invalidProjectText);

  console.log("scoped-models-http.test.mjs passed");
} finally {
  events?.abort?.();
  await stopServer(child);
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
