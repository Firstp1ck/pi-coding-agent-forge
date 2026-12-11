import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// Real HTTP coverage for the shared /api/* admission gate, fail-closed draft
// routing, and the bodyless CLI caller shapes that must keep working.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverScript = path.join(root, "bin", "pi-webui.mjs");
const fakePi = path.join(root, "tests", "fixtures", "fake-pi.mjs");
const skipped = [];

function skip(reason) {
  skipped.push(reason);
  console.log(`SKIP: ${reason}`);
}

function externalAddress(family) {
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (!entry.internal && entry.family === family) return entry.address;
    }
  }
  return undefined;
}

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "0.0.0.0", resolve);
  });
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

/** Raw HTTP so Host, Origin, Sec-Fetch-*, and body framing are exactly what the test sends. */
function rawRequest(port, pathname, { method = "GET", headers = {}, body, connectHost = "127.0.0.1", chunked = false, timeoutMs = 5_000 } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = { host: `127.0.0.1:${port}`, ...headers };
    if (body !== undefined && !chunked) outgoing["content-length"] = String(Buffer.byteLength(body));
    const req = httpRequest({ host: connectHost, port, path: pathname, method, headers: outgoing, setHost: false, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let payload;
        try {
          payload = JSON.parse(text);
        } catch {
          payload = undefined;
        }
        resolve({ status: res.statusCode, body: payload, text });
      });
    });
    req.on("timeout", () => req.destroy(new Error(`${method} ${pathname} exceeded ${timeoutMs}ms`)));
    req.on("error", reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function startServer({ args = [], env = {}, label }) {
  const port = await freePort();
  const child = spawn(process.execPath, [serverScript, "--port", String(port), "--pi", fakePi, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "test", ...env },
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += String(chunk); });
  child.stderr.on("data", (chunk) => { output += String(chunk); });
  let health;
  for (let attempt = 0; attempt < 150 && child.exitCode === null; attempt++) {
    health = await rawRequest(port, "/api/health", { timeoutMs: 1_000 }).catch(() => undefined);
    if (health?.status === 200) break;
    await delay(200);
  }
  assert.equal(health?.status, 200, `${label} server should become healthy, output:\n${output}`);
  return { port, child, output: () => output };
}

async function stopServer(server) {
  if (!server || server.child.exitCode !== null) return;
  server.child.kill("SIGTERM");
  const exited = await Promise.race([
    new Promise((resolve) => server.child.once("exit", () => resolve(true))),
    delay(10_000).then(() => false),
  ]);
  if (!exited) server.child.kill("SIGKILL");
}

const tempRoot = await mkdtemp(path.join(tmpdir(), "pw-adm-"));
const homeDir = path.join(tempRoot, "home");
const agentDir = path.join(tempRoot, "agent");
const cwd = path.join(tempRoot, "project");
await Promise.all([homeDir, agentDir, cwd].map((dir) => mkdir(dir, { recursive: true })));
await chmod(fakePi, 0o755);
const sharedEnv = {
  HOME: homeDir,
  PI_CODING_AGENT_DIR: agentDir,
  XDG_STATE_HOME: path.join(tempRoot, "state"),
  PI_WEBUI_SETTINGS_FILE: path.join(tempRoot, "webui-settings.json"),
  PI_WEBUI_UPDATE_TEST_HOME: path.join(tempRoot, "coordination"),
  PI_WEBUI_ALLOWED_HOSTS: "proxy.example.com:8443, Mixed.Example.",
  // Direct RPC mode: admission does not depend on the durable supervisor, and supervisors outlive the server.
  PI_WEBUI_RPC_SUPERVISOR: "0",
};

let open;
let local;
try {
  // Invalid allowed-host configuration fails at startup with an actionable error.
  const invalid = spawn(process.execPath, [serverScript, "--allowed-host", "http://bad.example/", "--port", "1"], { env: { ...process.env, ...sharedEnv }, stdio: ["ignore", "pipe", "pipe"] });
  let invalidOutput = "";
  invalid.stderr.on("data", (chunk) => { invalidOutput += String(chunk); });
  const invalidExit = await new Promise((resolve) => invalid.once("exit", resolve));
  assert.equal(invalidExit, 2, "an invalid --allowed-host must stop startup");
  assert.match(invalidOutput, /Invalid --allowed-host entry "http:\/\/bad\.example\/"/);
  const invalidEnv = spawn(process.execPath, [serverScript, "--port", "1"], { env: { ...process.env, ...sharedEnv, PI_WEBUI_ALLOWED_HOSTS: "ok.example,bad host" }, stdio: ["ignore", "pipe", "pipe"] });
  let invalidEnvOutput = "";
  invalidEnv.stderr.on("data", (chunk) => { invalidEnvOutput += String(chunk); });
  assert.equal(await new Promise((resolve) => invalidEnv.once("exit", resolve)), 2, "an invalid PI_WEBUI_ALLOWED_HOSTS entry must stop startup");
  assert.match(invalidEnvOutput, /Invalid PI_WEBUI_ALLOWED_HOSTS entry "bad host"/);

  open = await startServer({
    label: "wildcard",
    args: ["--cwd", cwd, "--host", "0.0.0.0", "--allowed-host", "pi.example.com"],
    env: sharedEnv,
  });
  const port = open.port;
  const api = (pathname, options) => rawRequest(port, pathname, options);
  const pinProbe = (headers = {}, body = JSON.stringify({ pin: "0000" })) => api("/api/remote-auth", { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
  // POST /api/remote-auth answers 400 "not enabled" once admitted, so 403/415 can only come from the gate.
  const ADMITTED = 400;

  // Host allowlist.
  assert.equal((await api("/api/health")).status, 200, "loopback IPv4 Host is allowed");
  for (const host of [`localhost:${port}`, `127.9.9.9:${port}`, `[::1]:${port}`]) {
    assert.equal((await api("/api/health", { headers: { host } })).status, 200, `${host} is a loopback Host`);
  }
  const rebound = await api("/api/health", { headers: { host: `attacker.example:${port}` } });
  assert.equal(rebound.status, 403, "unknown Host must be rejected");
  assert.match(rebound.body?.error || "", /attacker\.example/);
  assert.match(rebound.body?.error || "", /--allowed-host/);
  assert.match(rebound.body?.error || "", /PI_WEBUI_ALLOWED_HOSTS/);
  assert.equal((await api("/api/health", { headers: { host: "attacker.example", "x-forwarded-host": `127.0.0.1:${port}`, "x-forwarded-proto": "http", forwarded: `host=127.0.0.1:${port}` } })).status, 403, "spoofed forwarding headers must not admit a rejected Host");
  assert.equal((await api("/api/health", { headers: { host: "pi.example.com" } })).status, 200, "--allowed-host bare name matches the default port");
  assert.equal((await api("/api/health", { headers: { host: "PI.EXAMPLE.COM.:1234" } })).status, 200, "--allowed-host bare name matches any port, case and trailing dot insensitive");
  assert.equal((await api("/api/health", { headers: { host: "mixed.example" } })).status, 200, "PI_WEBUI_ALLOWED_HOSTS entries are normalized");
  assert.equal((await api("/api/health", { headers: { host: "proxy.example.com:8443" } })).status, 200, "PI_WEBUI_ALLOWED_HOSTS host:port matches its port");
  assert.equal((await api("/api/health", { headers: { host: "proxy.example.com:8444" } })).status, 403, "PI_WEBUI_ALLOWED_HOSTS host:port rejects other ports");
  assert.equal((await rawRequest(port, "/", { headers: { host: "attacker.example", accept: "text/html" } })).status, 200, "the gate is scoped to /api/* and leaves static assets alone");

  const lan4 = externalAddress("IPv4");
  if (lan4) {
    assert.equal((await rawRequest(port, "/api/health", { connectHost: lan4, headers: { host: `${lan4}:${port}` } })).status, 200, "LAN IPv4 Host is allowed on a wildcard bind");
    assert.equal((await rawRequest(port, "/api/health", { connectHost: lan4, headers: { host: `${lan4}:${port}`, origin: `http://${lan4}:${port}` } })).status, 200, "same-origin LAN browser requests are allowed");
  } else {
    skip("no external IPv4 interface; LAN IPv4 Host admission was not exercised");
  }
  const lan6 = externalAddress("IPv6");
  if (lan6) {
    const literal = `[${lan6.replace(/%.*$/, "")}]`;
    assert.equal((await api("/api/health", { headers: { host: `${literal}:${port}` } })).status, 200, "IPv6 interface Host is allowed on a wildcard bind");
  } else {
    skip("no external IPv6 interface; IPv6 interface Host admission was not exercised");
  }
  const network = await api("/api/network");
  assert.equal(network.status, 200);
  for (const url of network.body?.data?.networkUrls || []) {
    assert.match(url, /^http:\/\/\d{1,3}(?:\.\d{1,3}){3}:\d+\/$/, "networkUrls must stay IPv4-only");
  }

  // Origin authority must match Host; scheme is not compared.
  assert.equal((await pinProbe({ origin: `http://127.0.0.1:${port}` })).status, ADMITTED);
  assert.equal((await pinProbe({ host: "pi.example.com", origin: "https://pi.example.com" })).status, ADMITTED, "TLS-terminating proxy Origin matches the forwarded Host");
  assert.equal((await pinProbe({ origin: "http://attacker.example" })).status, 403, "cross-origin Origin is rejected");
  assert.equal((await pinProbe({ origin: `http://127.0.0.1:${port + 1}` })).status, 403, "different-port Origin is rejected");
  assert.equal((await api(`/api/health`, { headers: { origin: "http://attacker.example" } })).status, 403, "Origin is enforced on GET too");

  // Sec-Fetch-Site on mutations.
  assert.equal((await pinProbe({ "sec-fetch-site": "same-origin" })).status, ADMITTED);
  assert.equal((await pinProbe({ "sec-fetch-site": "none" })).status, ADMITTED);
  assert.equal((await pinProbe({ "sec-fetch-site": "same-site" })).status, 403, "same-site mutations are rejected");
  assert.equal((await pinProbe({ "sec-fetch-site": "cross-site" })).status, 403, "cross-site mutations are rejected");

  // Content-Type is only enforced when a body is present.
  assert.equal((await api("/api/remote-auth", { method: "POST" })).status, ADMITTED, "bodyless POST without Content-Type is admitted");
  assert.equal((await api("/api/remote-auth", { method: "POST", headers: { "content-length": "0" } })).status, ADMITTED, "zero-length POST is admitted");
  assert.equal((await pinProbe({ "content-type": "text/plain" })).status, 415, "text/plain JSON body is rejected");
  assert.equal((await pinProbe({ "content-type": "application/x-www-form-urlencoded" }, "pin=0000")).status, 415, "form bodies are rejected");
  assert.equal((await api("/api/remote-auth", { method: "POST", body: "{}", chunked: true })).status, 415, "chunked bodies without JSON Content-Type are rejected");
  assert.equal((await api("/api/remote-auth", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", chunked: true })).status, ADMITTED, "chunked JSON bodies are admitted");
  // Node fetch adds sec-fetch-mode: cors but no Origin/Sec-Fetch-Site; it is a non-browser caller.
  const fetched = await fetch(`http://127.0.0.1:${port}/api/remote-auth`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pin: "0000" }), signal: AbortSignal.timeout(5_000) });
  assert.equal(fetched.status, ADMITTED, "Node fetch JSON POST is admitted");

  // Draft routing: draft-safe reads stay available, tab-required routes fail closed.
  const tabs = await api("/api/tabs");
  assert.ok(tabs.body?.data?.tabs?.length >= 1, "the --cwd tab should exist");
  assert.equal((await api("/api/themes?draft=1")).status, 200, "theme catalog stays draft-safe while tabs exist");
  assert.equal((await api("/api/tools")).status, 200, "header-less legacy callers keep the first-tab fallback");
  const draftTools = await api("/api/tools?draft=1");
  assert.equal(draftTools.status, 409, "tab-required routes must not act on an unrelated tab for a draft");
  assert.equal((await api("/api/workspace?draft=1")).body?.data?.noProject, true, "draft without a folder stays No Project");
  const homeWorkspace = await api(`/api/workspace?draft=1&cwd=${encodeURIComponent("~")}`);
  assert.equal(homeWorkspace.status, 200, homeWorkspace.body?.error);
  assert.equal(homeWorkspace.body?.data?.cwd, homeDir, "draft folders expand ~ through resolveCwd");
  assert.equal((await api(`/api/workspace?draft=1&cwd=${encodeURIComponent(path.join(tempRoot, "missing"))}`)).status, 400, "missing draft folders are rejected");
  const ownedLeaf = path.join(agentDir, "webui", "no-project", randomUUID());
  await mkdir(ownedLeaf, { recursive: true });
  const ownedDraft = await api(`/api/workspace?draft=1&cwd=${encodeURIComponent(ownedLeaf)}`);
  assert.equal(ownedDraft.status, 400, "managed No Project folders cannot be draft targets");
  assert.match(ownedDraft.body?.error || "", /No Project/);
  assert.equal((await api(`/api/workspace?draft=1&cwd=${encodeURIComponent(path.join(agentDir, "webui", "no-project"))}`)).status, 400, "the managed No Project root cannot be a draft target");

  // Localhost-only POST routes: the newly registered entries reject non-loopback clients.
  if (lan4) {
    for (const pathname of ["/api/files/create", "/api/optional-feature-migration/recheck", "/api/optional-feature-migration/dismiss"]) {
      const remote = await rawRequest(port, pathname, { connectHost: lan4, method: "POST", headers: { host: `${lan4}:${port}`, "content-type": "application/json" }, body: "{}" });
      assert.equal(remote.status, 403, `${pathname} must be localhost-only`);
      assert.match(remote.body?.error || "", /only allowed from localhost/);
    }
  } else {
    skip("no external IPv4 interface; remote rejection of newly registered localhost routes was not exercised");
  }
  await stopServer(open);
  open = undefined;

  // Loopback bind: the remote-webui CLI and index.ts bodyless POST shapes keep working.
  local = await startServer({ label: "loopback", args: ["--cwd", cwd, "--host", "127.0.0.1"], env: { ...sharedEnv, PI_WEBUI_ALLOWED_HOSTS: "" } });
  const localApi = (pathname, options) => rawRequest(local.port, pathname, options);
  if (lan4) {
    assert.equal((await localApi("/api/health", { headers: { host: `${lan4}:${local.port}` } })).status, 403, "interface addresses are not allowed while bound to loopback");
  } else {
    skip("no external IPv4 interface; loopback-bind interface rejection was not exercised");
  }
  // Network rebinds answer 202 and finish asynchronously; poll the status with a deadline.
  async function waitForNetwork(openState) {
    let status;
    for (let attempt = 0; attempt < 50; attempt++) {
      status = await localApi("/api/network").catch(() => undefined);
      if (status?.body?.data?.open === openState && !status.body.data.opening && !status.body.data.closing) return status.body.data;
      await delay(200);
    }
    assert.fail(`network open=${openState} was not reached: ${status?.text}`);
  }
  const opened = await localApi("/api/network/open", { method: "POST" });
  assert.ok([200, 202].includes(opened.status), `remote-core openNetwork bodyless POST must work: ${opened.text}`);
  await waitForNetwork(true);
  if (lan4) {
    assert.equal((await localApi("/api/health", { headers: { host: `${lan4}:${local.port}` } })).status, 200, "opening the network admits interface Host authorities");
  }
  const closed = await localApi("/api/network/close", { method: "POST" });
  assert.ok([200, 202].includes(closed.status), `remote-core closeNetwork bodyless POST must work: ${closed.text}`);
  await waitForNetwork(false);
  const remoteAuthSettings = await localApi("/api/remote-auth/settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }) });
  assert.equal(remoteAuthSettings.status, 200, `remote-core setRemoteAuth JSON POST must work: ${remoteAuthSettings.text}`);
  const shutdown = await localApi("/api/shutdown", { method: "POST" });
  assert.equal(shutdown.status, 200, `index.ts requestWebuiShutdown bodyless POST must work: ${shutdown.text}`);
  const exited = await Promise.race([
    new Promise((resolve) => local.child.once("exit", () => resolve(true))),
    delay(15_000).then(() => false),
  ]);
  assert.equal(exited || local.child.exitCode !== null, true, "shutdown should stop the server");
  local = undefined;
} catch (error) {
  if (open) console.error(open.output());
  if (local) console.error(local.output());
  throw error;
} finally {
  await stopServer(open);
  await stopServer(local);
  await rm(tempRoot, { recursive: true, force: true });
}

console.log(`http-mutation-admission-harness.test.mjs passed${skipped.length ? ` (${skipped.length} skipped: ${skipped.join("; ")})` : ""}`);
