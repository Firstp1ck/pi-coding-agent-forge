import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { connectRpcSupervisor } from "../lib/rpc-supervisor-client.mjs";
import { readSupervisorState, supervisorPaths } from "../lib/rpc-supervisor-state.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverScript = path.join(root, "bin", "pi-webui.mjs");
const fakePi = path.join(root, "tests", "fixtures", "fake-pi.mjs");

async function freePort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function request(port, pathname, { method = "GET", body, timeoutMs = 5_000 } = {}) {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let payload;
  try { payload = await response.json(); } catch { payload = undefined; }
  return { status: response.status, body: payload };
}

async function waitForHealth(port, deadlineMs = 10_000) {
  const end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    try {
      const response = await request(port, "/api/health", { timeoutMs: 1_000 });
      if (response.status === 200 && response.body?.ok === true) return response.body;
    } catch {}
    await delay(80);
  }
  throw new Error("Supervised Web UI did not become healthy in time");
}

// 1. End-to-end: closing supervised tabs must not emit the expected tab-unavailable metadata warning.
{
  const port = await freePort();
  const work = await mkdtemp(path.join(tmpdir(), "webui-mclose-"));
  const agentDir = path.join(work, "agent");
  const cwd = path.join(work, "cwd");
  const settingsFile = path.join(work, "settings.json");
  const sessionFile = path.join(work, "session.jsonl");
  const logFile = path.join(work, "fake-pi.jsonl");
  const paths = await supervisorPaths({ agentDir, port });
  await mkdir(agentDir, { recursive: true });
  await mkdir(cwd, { recursive: true });
  await writeFile(settingsFile, "{}\n", "utf8");

  const stderr = [];
  const child = spawn(
    process.execPath,
    [serverScript, "--cwd", cwd, "--host", "127.0.0.1", "--port", String(port), "--pi", fakePi],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        PI_CODING_AGENT_DIR: agentDir,
        PI_WEBUI_SETTINGS_FILE: settingsFile,
        PI_WEBUI_RPC_SUPERVISOR: "1",
        FAKE_PI_SESSION_FILE: sessionFile,
        FAKE_PI_LOG_FILE: logFile,
      },
    },
  );
  child.stderr.on("data", (chunk) => stderr.push(String(chunk)));

  try {
    const initialHealth = await waitForHealth(port);
    assert.equal(initialHealth.rpcSupervisor?.enabled, true, "test must run with RPC supervision enabled");
    assert.equal(initialHealth.rpcSupervisor?.attached, true, "server must attach to the RPC supervisor");
    for (let i = 0; i < 3; i += 1) {
      const created = await request(port, "/api/tabs", { method: "POST", body: { cwd } });
      assert.equal(created.status, 201, "POST /api/tabs should create a supervised tab");
      const tab = created.body?.data?.tab;
      assert.ok(tab?.id, "created tab must include id");
      await delay(100);
      const closed = await request(port, "/api/tabs/close", {
        method: "POST",
        body: {
          ids: [tab.id],
          allowEmpty: true,
          actionTokens: tab.actionToken ? { [tab.id]: tab.actionToken } : undefined,
        },
      });
      assert.equal(closed.status, 200, "POST /api/tabs/close should succeed");
      assert.deepEqual(closed.body?.data?.closedIds, [tab.id]);
      await delay(150);
    }

    const stderrText = stderr.join("");
    assert.doesNotMatch(
      stderrText,
      /failed to update managed Pi tab metadata/,
      `closing supervised tabs must not log metadata warnings, got:\n${stderrText}`,
    );
  } finally {
    try { await request(port, "/api/shutdown", { method: "POST", body: {}, timeoutMs: 3_000 }); } catch {}
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      delay(4_000),
    ]);
    if (child.exitCode === null) {
      try { child.kill("SIGTERM"); } catch {}
      await delay(500);
      if (child.exitCode === null) { try { child.kill("SIGKILL"); } catch {} }
    }
    const remaining = await readSupervisorState(paths).catch(() => null);
    if (remaining) {
      const cleanupClient = await connectRpcSupervisor({ agentDir, port, controllerId: "mclose-cleanup", connectTimeoutMs: 1_000 }).catch(() => null);
      if (cleanupClient) {
        try { await cleanupClient.shutdown(); } catch {}
        cleanupClient.close();
      }
    }
    await delay(100);
    await rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

// 2. Unit: verify closing/removed suppression boundaries keep real warnings visible.
{
  const source = await readFile(serverScript, "utf8");
  const helperMatch = source.match(/function isExpectedClosedTabMetadataError\([\s\S]*?\n\}/);
  const scheduleMatch = source.match(/function scheduleSupervisorMetadataUpdate\([\s\S]*?\n\}/);
  assert.ok(helperMatch && scheduleMatch, "metadata update helper and scheduler should be defined");

  class FakeSupervisorRpc {
    constructor(impl) { this.impl = impl; this.calls = 0; }
    updateMetadata(meta) { this.calls += 1; return this.impl(meta); }
  }

  const tabs = new Map();
  const warnings = [];
  const factory = new Function(
    "SupervisorPiRpcProcess",
    "tabs",
    "supervisedTabMetadata",
    "sanitizeError",
    "console",
    `${helperMatch[0]}\n${scheduleMatch[0]}\nreturn { isExpectedClosedTabMetadataError, scheduleSupervisorMetadataUpdate };`,
  );
  const { scheduleSupervisorMetadataUpdate } = factory(
    FakeSupervisorRpc,
    tabs,
    (tab) => ({ id: tab.id }),
    (error) => error?.message || String(error),
    { warn: (message) => warnings.push(message) },
  );

  // Closing tab skips scheduling completely.
  const closingTab = { id: "t-closing", closing: true, rpc: new FakeSupervisorRpc(async () => {}) };
  tabs.set(closingTab.id, closingTab);
  scheduleSupervisorMetadataUpdate(closingTab);
  await delay(10);
  assert.equal(closingTab.rpc.calls, 0, "closing tab must not send metadata updates");

  // In-flight update rejecting with structured code after close starts stays silent.
  let rejectInFlight;
  const racingTab = {
    id: "t-race-code",
    closing: false,
    rpc: new FakeSupervisorRpc(() => new Promise((_, reject) => { rejectInFlight = reject; })),
  };
  tabs.set(racingTab.id, racingTab);
  scheduleSupervisorMetadataUpdate(racingTab);
  await delay(10);
  assert.equal(racingTab.rpc.calls, 1);
  racingTab.closing = true;
  tabs.delete(racingTab.id);
  rejectInFlight(Object.assign(new Error("Managed tab is no longer available: t-race-code"), { code: "RPC_SUPERVISOR_TAB_UNAVAILABLE" }));
  await delay(10);
  assert.equal(warnings.length, 0, "structured tab-unavailable error on closed tab must not warn");

  // Legacy older-supervisor message without structured code also stays silent once closed.
  let rejectLegacy;
  const legacyTab = {
    id: "t-race-legacy",
    closing: false,
    rpc: new FakeSupervisorRpc(() => new Promise((_, reject) => { rejectLegacy = reject; })),
  };
  tabs.set(legacyTab.id, legacyTab);
  scheduleSupervisorMetadataUpdate(legacyTab);
  await delay(10);
  tabs.delete(legacyTab.id);
  rejectLegacy(new Error("Managed tab not found: t-race-legacy"));
  await delay(10);
  assert.equal(warnings.length, 0, "legacy tab-not-found error on closed tab must not warn");

  // Tab-unavailable error on an unexpectedly missing LIVE tab must still warn.
  const liveTab = {
    id: "t-live",
    closing: false,
    rpc: new FakeSupervisorRpc(() => Promise.reject(Object.assign(new Error("Managed tab is no longer available: t-live"), { code: "RPC_SUPERVISOR_TAB_UNAVAILABLE" }))),
  };
  tabs.set(liveTab.id, liveTab);
  scheduleSupervisorMetadataUpdate(liveTab);
  await delay(10);
  assert.equal(warnings.length, 1, "unexpected tab-unavailable error on a live non-closing tab must still warn");

  // Unrelated I/O failure during close must still warn.
  let rejectDisk;
  const diskTab = {
    id: "t-disk",
    closing: false,
    rpc: new FakeSupervisorRpc(() => new Promise((_, reject) => { rejectDisk = reject; })),
  };
  tabs.set(diskTab.id, diskTab);
  scheduleSupervisorMetadataUpdate(diskTab);
  await delay(10);
  diskTab.closing = true;
  rejectDisk(new Error("ENOSPC: no space left on device"));
  await delay(10);
  assert.equal(warnings.length, 2, "unrelated errors on a closing tab must still warn");
}

console.log("supervisor-metadata-close.test.mjs passed");
