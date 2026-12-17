import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import path, { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
  LOCALHOST_ONLY_POST_ROUTES as POLICY_LOCALHOST_POST_ROUTES,
  OMP_UNSUPPORTED_MESSAGE,
  ROUTE_POLICIES,
  enforceRoutePolicyPreamble,
  matchRoutePolicy,
} from "../lib/server/route-policy.mjs";
import {
  LOCALHOST_ONLY_POST_ROUTES as TRUST_LOCALHOST_POST_ROUTES,
  isLocalRequest,
  requireLocalhostRoute,
} from "../lib/trust-boundaries.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const serverScript = join(root, "bin", "pi-webui.mjs");
const fakePi = join(root, "tests", "fixtures", "fake-pi.mjs");

// 1. Single source of truth & declarative table integrity checks.
assert.equal(
  POLICY_LOCALHOST_POST_ROUTES,
  TRUST_LOCALHOST_POST_ROUTES,
  "trust-boundaries.mjs must re-export the exact canonical LOCALHOST_ONLY_POST_ROUTES instance from route-policy.mjs",
);

const VALID_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const VALID_GROUPS = new Set(["files", "tabs", "updates", "system-network"]);
const VALID_TABS = new Set(["required", "draft-ok", "none"]);

function concretePathForPolicy(entry) {
  if (typeof entry.path === "string") return entry.path;
  if (entry.patternLabel === "/api/tabs/:id/sampling-parameters") return "/api/tabs/tab-1/sampling-parameters";
  if (entry.patternLabel === "/api/tabs/:id") return "/api/tabs/tab-1";
  if (entry.patternLabel === "/api/workspaces/:id/load") return "/api/workspaces/ws-1/load";
  if (entry.patternLabel === "/api/workspaces/:id") return "/api/workspaces/ws-1";
  if (entry.patternLabel === "/api/update/transactions/:id") return "/api/update/transactions/tx-1";
  throw new Error(`No concrete sample path defined for pattern policy ${entry.patternLabel}`);
}

const seenExact = new Set();
const groupCounts = new Map();
for (const entry of ROUTE_POLICIES) {
  assert.ok(VALID_METHODS.has(entry.method), `invalid method ${entry.method}`);
  assert.ok(typeof entry.path === "string" || entry.path instanceof RegExp, `invalid path for ${entry.patternLabel}`);
  assert.ok(VALID_GROUPS.has(entry.group), `invalid group ${entry.group}`);
  assert.ok(VALID_TABS.has(entry.tab), `invalid tab mode ${entry.tab}`);
  assert.equal(typeof entry.localhostOnly, "boolean");
  assert.equal(typeof entry.ompUnsupported, "boolean");
  groupCounts.set(entry.group, (groupCounts.get(entry.group) || 0) + 1);

  if (entry.localhostOnly) {
    assert.ok(typeof entry.localhostMessage === "string" && entry.localhostMessage.length > 0, `missing localhostMessage for ${entry.method} ${entry.patternLabel}`);
  } else {
    assert.equal(entry.localhostMessage, null);
  }
  if (entry.ompUnsupported) {
    assert.equal(entry.ompMessage, OMP_UNSUPPORTED_MESSAGE);
  } else {
    assert.equal(entry.ompMessage, null);
  }
  if (typeof entry.path === "string") {
    const key = `${entry.method} ${entry.path}`;
    assert.ok(!seenExact.has(key), `duplicate exact policy entry: ${key}`);
    seenExact.add(key);
    if (entry.localhostOnly && entry.method !== "GET") {
      assert.equal(
        POLICY_LOCALHOST_POST_ROUTES.get(entry.path),
        entry.localhostMessage,
        `LOCALHOST_ONLY_POST_ROUTES must match ROUTE_POLICIES for ${entry.method} ${entry.path}`,
      );
    }
    if (entry.method === "GET" && entry.localhostOnly && !ROUTE_POLICIES.some((other) => other.path === entry.path && other.method !== "GET" && other.localhostOnly)) {
      assert.equal(
        POLICY_LOCALHOST_POST_ROUTES.has(entry.path),
        false,
        `GET-only localhost route ${entry.path} must not leak into LOCALHOST_ONLY_POST_ROUTES`,
      );
    }
  }

  const samplePath = concretePathForPolicy(entry);
  const matched = matchRoutePolicy(entry.method, samplePath);
  assert.equal(matched, entry, `matchRoutePolicy must resolve ${entry.method} ${samplePath}`);

  // Unit verification of enforceRoutePolicyPreamble for every single table row.
  const localReq = { method: entry.method, socket: { remoteAddress: "127.0.0.1" } };
  const remoteReq = { method: entry.method, socket: { remoteAddress: "192.168.1.99" } };
  const sampleUrl = new URL(`http://127.0.0.1:8787${samplePath}`);

  assert.doesNotThrow(
    () => enforceRoutePolicyPreamble(localReq, sampleUrl, { agent: "pi", isLocalRequest, startupProbeEnabled: true }),
    `localhost Pi request must pass preamble for ${entry.method} ${samplePath}`,
  );
  if (entry.localhostOnly) {
    assert.throws(
      () => enforceRoutePolicyPreamble(remoteReq, sampleUrl, { agent: "pi", isLocalRequest, startupProbeEnabled: true }),
      (error) => error.statusCode === 403 && error.message === entry.localhostMessage,
      `remote Pi request must fail with exact 403 message for ${entry.method} ${samplePath}`,
    );
    if (entry.requiresStartupProbe) {
      assert.equal(
        enforceRoutePolicyPreamble(remoteReq, sampleUrl, { agent: "pi", isLocalRequest, startupProbeEnabled: false }),
        null,
        "startup probe returns null when startupProbeEnabled is false so the route falls through to 404",
      );
    }
  } else {
    assert.doesNotThrow(
      () => enforceRoutePolicyPreamble(remoteReq, sampleUrl, { agent: "pi", isLocalRequest, startupProbeEnabled: true }),
      `non-localhost-only route ${entry.method} ${samplePath} must pass preamble for remote clients`,
    );
  }
  if (entry.ompUnsupported) {
    for (const req of [localReq, remoteReq]) {
      assert.throws(
        () => enforceRoutePolicyPreamble(req, sampleUrl, { agent: "omp", isLocalRequest, startupProbeEnabled: true }),
        (error) => error.statusCode === 501 && error.message === OMP_UNSUPPORTED_MESSAGE,
        `OMP request must fail with exact 501 message for ${entry.method} ${samplePath}`,
      );
    }
  } else if (!samplePath.startsWith("/api/update") && !samplePath.startsWith("/api/optional-feature")) {
    assert.doesNotThrow(
      () => enforceRoutePolicyPreamble(localReq, sampleUrl, { agent: "omp", isLocalRequest, startupProbeEnabled: true }),
      `OMP-supported route ${entry.method} ${samplePath} must pass preamble locally`,
    );
  }
}

for (const group of VALID_GROUPS) {
  assert.ok((groupCounts.get(group) || 0) >= 8, `expected substantial policy coverage in group ${group}`);
}
assert.throws(() => requireLocalhostRoute({ socket: { remoteAddress: "127.0.0.1" } }, "/api/update/startup-probe"), /not registered/);
assert.throws(
  () => enforceRoutePolicyPreamble({ method: "GET", socket: { remoteAddress: "127.0.0.1" } }, new URL("http://127.0.0.1:8787/api/update/unknown-subpath"), { agent: "omp", isLocalRequest }),
  (error) => error.statusCode === 501 && error.message === OMP_UNSUPPORTED_MESSAGE,
);

// 2. Real-HTTP local-vs-remote matrix verification against disposable Pi and OMP servers.
async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function lanAddress() {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal && !entry.address.startsWith("127.")) {
        return entry.address;
      }
    }
  }
  return null;
}

async function httpJson(host, port, pathname, { method = "GET", body, headers = {} } = {}) {
  const response = await fetch(`http://${host}:${port}${pathname}`, {
    method,
    headers: body !== undefined ? { "content-type": "application/json", ...headers } : headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5_000),
  });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* non-JSON */ }
  return { status: response.status, body: parsed, text };
}

// Windows has no process groups, and a cold server start there (SDK import)
// measured 15-35 s on a busy host versus about 8 s elsewhere. It gets a longer,
// still bounded startup budget and a tree kill so fake-Pi children never leak.
const isWindows = process.platform === "win32";
const WINDOWS_STARTUP_BUDGET_MS = 90_000;
const POSIX_STARTUP_ATTEMPTS = 80;

function killWindowsTree(pid) {
  return new Promise((resolve) => {
    execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 10_000 }, () => resolve());
  });
}

async function stopChild(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  if (isWindows) await killWindowsTree(child.pid);
  else child.kill("SIGTERM");
  await Promise.race([exited, delay(10_000, undefined, { ref: false })]);
}

async function startServer({ cwd, port, host = "0.0.0.0", agent = "pi", piBin = fakePi, extraEnv = {} }) {
  const args = [serverScript, "--cwd", cwd, "--host", host, "--port", String(port), "--pi", piBin];
  if (agent !== "pi") args.push("--agent", agent);
  const child = spawn(process.execPath, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      HOME: cwd,
      PI_WEBUI_RPC_SUPERVISOR: "0",
      PI_CODING_AGENT_DIR: join(cwd, "agent"),
      PI_WEBUI_SETTINGS_FILE: join(cwd, "settings.json"),
      NODE_ENV: "test",
      PI_WEBUI_UPDATE_TEST_HOME: cwd,
      ...extraEnv,
    },
  });
  let output = "";
  let spawnError;
  child.on("error", (error) => { spawnError = error; });
  child.stdout.on("data", (chunk) => { output += String(chunk); });
  child.stderr.on("data", (chunk) => { output += String(chunk); });
  let ready = false;
  const startupDeadline = Date.now() + WINDOWS_STARTUP_BUDGET_MS;
  const keepWaiting = (attempt) => (isWindows ? Date.now() < startupDeadline : attempt < POSIX_STARTUP_ATTEMPTS);
  for (let attempt = 0; keepWaiting(attempt); attempt += 1) {
    if (child.exitCode !== null || spawnError) break;
    try {
      const health = await httpJson("127.0.0.1", port, "/api/health");
      if (health.status === 200) {
        ready = true;
        break;
      }
    } catch { /* wait for bind */ }
    await delay(100);
  }
  if (!ready) {
    // A failed start must not leave the server or its Pi children behind.
    await stopChild(child);
    assert.fail(`server (${agent}) should start: ${spawnError?.message || ""}\n${output}`);
  }
  return {
    child,
    getOutput: () => output,
    stop: () => stopChild(child),
  };
}

const tempRoot = await mkdtemp(path.join(tmpdir(), "pi-webui-route-policy-"));
const piPort = await freePort();
const ompPort = await freePort();
const lan = lanAddress();
let piServer = null;
let ompServer = null;

try {
  piServer = await startServer({
    cwd: tempRoot,
    port: piPort,
    host: lan ? "0.0.0.0" : "127.0.0.1",
    extraEnv: { PI_WEBUI_STARTUP_PROBE: "1" },
  });
  const tabsRes = await httpJson("127.0.0.1", piPort, "/api/tabs");
  const tabId = tabsRes.body?.data?.tabs?.[0]?.id;
  assert.ok(tabId, "initial tab should exist");

  // Local HTTP expectations for localhost-only routes (excluding destructive restart/shutdown/rebind).
  const localSafeCases = [
    { method: "GET", path: "/api/workflow-policy", expectedStatus: 200 },
    { method: "GET", path: "/api/network/qr", expectedStatus: 200 },
    { method: "GET", path: "/api/update/startup-probe", expectedStatus: 200 },
    { method: "GET", path: "/api/update/transactions/nonexistent-tx", expectedStatus: 404 },
    { method: "GET", path: `/api/append-system-files?tab=${encodeURIComponent(tabId)}`, expectedStatus: 200 },
    { method: "POST", path: "/api/append-system-selection", body: {}, expectedStatus: 400 },
    { method: "POST", path: "/api/update/plan", body: { targets: [] }, expectedStatus: 409 },
    { method: "POST", path: "/api/update/apply", body: {}, expectedStatus: 409 },
    { method: "POST", path: "/api/update/rollback", body: {}, expectedStatus: 410 },
    { method: "POST", path: "/api/update", body: {}, expectedStatus: 410 },
    { method: "POST", path: "/api/component-update", body: {}, expectedStatus: 410 },
    { method: "POST", path: "/api/recovery/plan", body: {}, expectedStatus: 401 },
    { method: "POST", path: "/api/remote-auth/settings", body: {}, expectedStatus: 400 },
    { method: "POST", path: "/api/workflow-policy", body: {}, expectedStatus: 400 },
    { method: "POST", path: "/api/subagents/config", body: { tab: tabId }, expectedStatus: 400 },
    { method: "POST", path: "/api/subagents/cancel", body: { tab: tabId }, expectedStatus: 400 },
    { method: "POST", path: "/api/subagents/dismiss", body: { tab: tabId }, expectedStatus: 400 },
    { method: "POST", path: "/api/optional-feature-install", body: { tab: tabId, featureId: "unknown-feature" }, expectedStatus: 409 },
    { method: "POST", path: "/api/optional-feature-install-batch", body: { tab: tabId, featureIds: [] }, expectedStatus: 409 },
    { method: "POST", path: "/api/optional-feature-migration/recheck", body: {}, expectedStatus: 200 },
    { method: "POST", path: "/api/optional-feature-migration/dismiss", body: { revision: "" }, expectedStatus: 409 },
    { method: "POST", path: "/api/skill-file", body: { tab: tabId }, expectedStatus: 400 },
    { method: "DELETE", path: "/api/files", body: { tab: tabId }, expectedStatus: 409 },
    { method: "POST", path: "/api/files/content", body: { tab: tabId }, expectedStatus: 400 },
    { method: "POST", path: "/api/files/create", body: { tab: tabId }, expectedStatus: 400 },
    { method: "POST", path: "/api/files/move", body: { tab: tabId }, expectedStatus: 409 },
    { method: "GET", path: "/api/files/workspace-editors", expectedStatus: 200 },
    { method: "POST", path: "/api/files/open-workspace", body: {}, expectedStatus: 400 },
    { method: "POST", path: "/api/files/open-workspace", body: { tab: tabId, expectedCwd: "stale" }, expectedStatus: 409 },
    { method: "POST", path: "/api/files/open-default", body: { tab: tabId }, expectedStatus: 400 },
    { method: "POST", path: "/api/session-delete", body: { tab: tabId }, expectedStatus: 409 },
    // Saved-session actions are admitted locally and then validate their body.
    { method: "POST", path: "/api/tabs/history/delete", body: {}, expectedStatus: 409 },
    { method: "POST", path: "/api/tabs/history/rename", body: {}, expectedStatus: 400 },
    { method: "POST", path: "/api/tabs/history/suggest-title", body: {}, expectedStatus: 400 },
    { method: "POST", path: "/api/auth-logout", body: {}, expectedStatus: 409 },
    { method: "POST", path: "/api/themes/custom", body: {}, expectedStatus: 400 },
    { method: "DELETE", path: "/api/git-worktrees", body: { tab: tabId }, expectedStatus: 200 },
  ];
  for (const item of localSafeCases) {
    const res = await httpJson("127.0.0.1", piPort, item.path, { method: item.method, body: item.body });
    assert.equal(
      res.status,
      item.expectedStatus,
      `local ${item.method} ${item.path} expected ${item.expectedStatus}, got ${res.status} (${res.body?.error || res.text})`,
    );
  }

  if (lan) {
    // Real-HTTP remote matrix across EVERY localhost-only row in ROUTE_POLICIES!
    const localhostOnlyPolicies = ROUTE_POLICIES.filter((entry) => entry.localhostOnly);
    assert.ok(localhostOnlyPolicies.length >= 30, `expected >= 30 localhost-only policy rows, found ${localhostOnlyPolicies.length}`);
    for (const entry of localhostOnlyPolicies) {
      const samplePath = concretePathForPolicy(entry);
      const body = entry.method === "GET" ? undefined : {};
      const res = await httpJson(lan, piPort, samplePath, { method: entry.method, body });
      assert.equal(
        res.status,
        403,
        `remote ${entry.method} ${samplePath} must return 403, got ${res.status} (${res.body?.error || res.text})`,
      );
      assert.equal(
        res.body?.error,
        entry.localhostMessage,
        `remote ${entry.method} ${samplePath} must preserve exact pre-change error message`,
      );
    }

    // Remote non-localhost-only routes must remain accessible while remote auth is off.
    for (const pathname of ["/api/health", "/api/tabs", "/api/session-organization", "/api/files", "/api/network", "/api/webui-output-mode", "/api/interface-preferences"]) {
      const res = await httpJson(lan, piPort, pathname);
      assert.equal(res.status, 200, `remote GET ${pathname} must remain accessible (got ${res.status})`);
    }
  } else {
    console.log("SKIP: route-policy real-HTTP LAN matrix (no non-loopback IPv4 interface available on this host)");
  }

  // Real-HTTP OMP backend verification: OMP-unsupported routes return 501 after remote auth.
  const fakeOmpPath = join(tempRoot, "fake-omp.mjs");
  await writeFile(fakeOmpPath, [
    "#!/usr/bin/env node",
    "import readline from 'node:readline';",
    "const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });",
    "rl.on('line', (line) => {",
    "  if (!line.trim()) return;",
    "  let msg; try { msg = JSON.parse(line); } catch { return; }",
    "  if (msg.type === 'get_state') console.log(JSON.stringify({ type: 'response', id: msg.id, command: 'get_state', success: true, data: { isStreaming: false, isCompacting: false, sessionId: 'omp-1' } }));",
    "  else if (msg.type === 'get_available_commands') console.log(JSON.stringify({ type: 'response', id: msg.id, command: 'get_available_commands', success: true, data: { commands: [] } }));",
    "  else console.log(JSON.stringify({ type: 'response', id: msg.id, command: msg.type, success: true, data: {} }));",
    "});",
  ].join("\n"), { mode: 0o755 });

  ompServer = await startServer({
    cwd: tempRoot,
    port: ompPort,
    host: lan ? "0.0.0.0" : "127.0.0.1",
    agent: "omp",
    piBin: fakeOmpPath,
  });

  const ompUnsupportedRows = ROUTE_POLICIES.filter((entry) => entry.ompUnsupported);
  assert.ok(ompUnsupportedRows.length >= 15, `expected >= 15 OMP-unsupported policy rows, found ${ompUnsupportedRows.length}`);
  for (const entry of ompUnsupportedRows) {
    const samplePath = concretePathForPolicy(entry);
    const body = entry.method === "GET" ? undefined : {};
    const res = await httpJson("127.0.0.1", ompPort, samplePath, { method: entry.method, body });
    assert.equal(res.status, 501, `OMP local ${entry.method} ${samplePath} must return 501, got ${res.status}`);
    assert.equal(res.body?.error, OMP_UNSUPPORTED_MESSAGE, `OMP local ${entry.method} ${samplePath} must return exact 501 message`);
  }
  assert.equal((await httpJson("127.0.0.1", ompPort, "/api/health")).status, 200, "OMP /api/health must return 200");

  if (lan) {
    // Enable remote PIN auth on OMP server and prove unauthenticated LAN caller gets 401 before 501.
    const enableRes = await httpJson("127.0.0.1", ompPort, "/api/remote-auth/settings", { method: "POST", body: { enabled: true } });
    assert.equal(enableRes.status, 200);
    const unauthOmp = await httpJson(lan, ompPort, "/api/update/plan", { method: "POST", body: {} });
    assert.equal(unauthOmp.status, 401, "unauthenticated remote OMP caller must receive 401 before OMP 501");
  }
} finally {
  await piServer?.stop();
  await ompServer?.stop();
  await rm(tempRoot, { recursive: true, force: true, maxRetries: isWindows ? 5 : 0, retryDelay: 200 });
}

console.log("route-policy.test.mjs passed");
