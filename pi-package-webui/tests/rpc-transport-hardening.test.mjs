import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createConnection, createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  processGroupExists,
  stopProcessTree,
  terminateProcessGroup,
  terminateProcessTree,
} from "../lib/process-tree.mjs";
import { RPC_SUPERVISOR_PROTOCOL, encodeFrame } from "../lib/rpc-supervisor-protocol.mjs";
import {
  RPC_SUPERVISOR_REQUEST_DEADLINES_MS,
  RpcSupervisorClient,
  connectRpcSupervisor,
  discoverStartAttachRpcSupervisor,
  prepareWebuiStartup,
} from "../lib/rpc-supervisor-client.mjs";
import {
  ensurePrivateSocketDir,
  ensureSupervisorRuntime,
  inspectSupervisorState,
  maxUnixSocketPathBytes,
  readSupervisorState,
  removeSupervisorState,
  supervisorPaths,
  waitForSupervisorState,
  writeSupervisorState,
} from "../lib/rpc-supervisor-state.mjs";
import { createRpcTransportTypes } from "../lib/server/rpc-transports.mjs";

const packageRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const supervisorBin = path.join(packageRoot, "bin", "pi-webui-rpc-supervisor.mjs");
const posix = process.platform !== "win32";
const linux = process.platform === "linux";
const uid = typeof process.getuid === "function" ? process.getuid() : undefined;
const LEGACY_SUFFIX_BYTES = "/webui-rpc-supervisor/".length + 24 + ".sock".length;

let unhandled = null;
process.on("unhandledRejection", (reason) => { unhandled = reason; });
test.after(() => assert.equal(unhandled, null, `unhandled rejection: ${unhandled?.stack || unhandled}`));

// Socket fixtures live below /tmp so they stay valid under a long TMPDIR.
async function shortRoot(t, prefix = "pwth-") {
  const root = await mkdtemp(path.join(posix ? "/tmp" : (process.env.TEMP || "."), prefix));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function randomPort() {
  return 20000 + Math.floor(Math.random() * 40000);
}

function agentDirForLegacyLength(base, bytes) {
  const padding = bytes - Buffer.byteLength(base) - 1 - LEGACY_SUFFIX_BYTES;
  assert.ok(padding > 0, `fixture base ${base} is too long for a ${bytes}-byte socket path`);
  return path.join(base, "a".repeat(padding));
}

async function waitFor(probe, description, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  do {
    const value = await probe();
    if (value) return value;
    await delay(20);
  } while (Date.now() < deadline);
  assert.fail(`Timed out waiting for ${description}`);
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error?.code === "EPERM"; }
}

async function listen(socketPath) {
  const server = createServer((socket) => socket.on("error", () => {}));
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(socketPath, () => { server.off("error", reject); resolve(); });
  });
  return server;
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

const directDefaults = {
  assertNativeRpcAdmission: async () => {},
  sanitizeError: (error) => error?.message || String(error),
  requestTimeoutMs: 1_000,
  supervisorCommandTimeoutMaxMs: 5_000,
};

// --- Unix socket paths ------------------------------------------------------

test("legacy socket paths up to the OS limit stay adopted; only longer paths fall back", { skip: !posix }, async (t) => {
  const base = await shortRoot(t);
  const port = 41_001;
  assert.equal(maxUnixSocketPathBytes("linux"), 107);
  assert.equal(maxUnixSocketPathBytes("darwin"), 103);
  for (const bytes of [97, 100, 103, 104, 107]) {
    const agentDir = agentDirForLegacyLength(base, bytes);
    const paths = await supervisorPaths({ agentDir, port, platform: "linux", env: {}, fallbackTmpRoot: base });
    assert.equal(Buffer.byteLength(paths.legacySocketPath), bytes);
    assert.equal(paths.socketPath, paths.legacySocketPath, `a ${bytes}-byte legacy path must remain adoptable on Linux`);
    assert.equal(paths.socketFallback, false);
  }
  const tooLongLinux = await supervisorPaths({ agentDir: agentDirForLegacyLength(base, 108), port, platform: "linux", env: {}, fallbackTmpRoot: base });
  assert.equal(tooLongLinux.socketFallback, true);
  assert.equal(path.dirname(tooLongLinux.socketPath), path.join(base, `pi-webui-rpc-${uid}`));
  assert.ok(Buffer.byteLength(tooLongLinux.socketPath) <= 107);

  const darwinLegacy = await supervisorPaths({ agentDir: agentDirForLegacyLength(base, 103), port, platform: "darwin", env: {}, fallbackTmpRoot: base });
  assert.equal(darwinLegacy.socketPath, darwinLegacy.legacySocketPath);
  const darwinFallback = await supervisorPaths({ agentDir: agentDirForLegacyLength(base, 104), port, platform: "darwin", env: {}, fallbackTmpRoot: base });
  assert.equal(darwinFallback.socketFallback, true, "a 104-byte path cannot bind on macOS and must fall back");

  if (linux) {
    const paths = await supervisorPaths({ agentDir: agentDirForLegacyLength(base, 107), port, env: {}, fallbackTmpRoot: base });
    await ensureSupervisorRuntime(paths);
    const server = await listen(paths.socketPath);
    await closeServer(server);
  }
});

test("Windows named pipes are unchanged", async () => {
  const paths = await supervisorPaths({ agentDir: path.join("C:", "agent"), port: 41_002, platform: "win32" });
  assert.equal(paths.socketPath, `\\\\.\\pipe\\pi-webui-rpc-${paths.scopeId}`);
  assert.deepEqual(paths.socketCandidates, [paths.socketPath]);
  assert.equal(paths.socketFallback, false);
});

test("XDG runtime fallback is chosen only when safe and persisted fallback paths survive environment changes", { skip: !posix }, async (t) => {
  const base = await shortRoot(t);
  const xdg = await mkdtemp(path.join(base, "xdg-"));
  const agentDir = agentDirForLegacyLength(base, 140);
  const port = 41_003;
  const pathsTmp = await supervisorPaths({ agentDir, port, env: {}, fallbackTmpRoot: base });
  const pathsXdg = await supervisorPaths({ agentDir, port, env: { XDG_RUNTIME_DIR: xdg }, fallbackTmpRoot: base });
  assert.equal(path.dirname(pathsXdg.socketPath), path.join(xdg, "pi-webui-rpc"));
  assert.equal(path.dirname(pathsTmp.socketPath), path.join(base, `pi-webui-rpc-${uid}`));

  const xdgLink = path.join(base, "xdg-link");
  await symlink(xdg, xdgLink);
  const pathsLinkedXdg = await supervisorPaths({ agentDir, port, env: { XDG_RUNTIME_DIR: xdgLink }, fallbackTmpRoot: base });
  assert.equal(pathsLinkedXdg.socketPath, pathsTmp.socketPath, "a symlinked XDG_RUNTIME_DIR must not be trusted");

  // State published without XDG_RUNTIME_DIR is adopted after it appears.
  await writeSupervisorState(pathsTmp, { token: "t", instanceId: "tmp-instance", pid: process.pid, tabs: [] });
  assert.equal(((await stat(path.dirname(pathsTmp.socketPath))).mode & 0o777), 0o700);
  const adopted = await inspectSupervisorState(pathsXdg);
  assert.equal(adopted.status, "valid");
  assert.equal(adopted.state.socketPath, pathsTmp.socketPath);

  // Removal cleans the recorded socket, not the newly computed location.
  const liveSocket = await listen(pathsTmp.socketPath);
  try {
    assert.equal(await removeSupervisorState(pathsXdg, { removeSocket: true, instanceId: "tmp-instance" }), true);
    await assert.rejects(lstat(pathsTmp.socketPath), { code: "ENOENT" });
  } finally {
    await closeServer(liveSocket).catch(() => {});
  }

  // State published under a custom user-owned XDG_RUNTIME_DIR survives both
  // unsetting XDG_RUNTIME_DIR and switching to a different XDG_RUNTIME_DIR.
  const xdgOther = await mkdtemp(path.join(base, "xdg2-"));
  const pathsOtherXdg = await supervisorPaths({ agentDir, port, env: { XDG_RUNTIME_DIR: xdgOther }, fallbackTmpRoot: base });
  await writeSupervisorState(pathsXdg, { token: "t", instanceId: "xdg-instance", pid: process.pid, tabs: [] });
  const xdgSocket = await listen(pathsXdg.socketPath);
  try {
    const adoptedUnset = await inspectSupervisorState(pathsTmp);
    assert.equal(adoptedUnset.status, "valid", adoptedUnset.error?.message);
    assert.equal(adoptedUnset.state.socketPath, pathsXdg.socketPath);

    const adoptedOther = await inspectSupervisorState(pathsOtherXdg);
    assert.equal(adoptedOther.status, "valid", adoptedOther.error?.message);
    assert.equal(adoptedOther.state.socketPath, pathsXdg.socketPath);

    // Unsafe custom XDG socket directory (group-readable) still fails closed.
    const xdgSockDir = path.dirname(pathsXdg.socketPath);
    await chmod(xdgSockDir, 0o755);
    const unsafeXdg = await inspectSupervisorState(pathsTmp);
    assert.equal(unsafeXdg.status, "corrupt", "unsafe custom XDG socket dir must fail closed");
    await chmod(xdgSockDir, 0o700);

    // Removing from the new environment cleans the recorded custom XDG socket.
    assert.equal(await removeSupervisorState(pathsOtherXdg, { removeSocket: true, instanceId: "xdg-instance" }), true);
    await assert.rejects(lstat(pathsXdg.socketPath), { code: "ENOENT" });
  } finally {
    await closeServer(xdgSocket).catch(() => {});
  }

  // Arbitrary socket paths from JSON are never accepted.
  await ensureSupervisorRuntime(pathsTmp);
  const forged = JSON.parse(JSON.stringify(await writeSupervisorState(pathsTmp, { token: "t", instanceId: "forged", pid: process.pid, tabs: [] })));
  forged.socketPath = path.join(base, "elsewhere.sock");
  await writeFile(pathsTmp.stateFile, JSON.stringify(forged));
  const rejected = await inspectSupervisorState(pathsTmp);
  assert.equal(rejected.status, "corrupt");
  assert.equal(rejected.error.code, "RPC_SUPERVISOR_STATE_CORRUPT");
  assert.equal(await readSupervisorState(pathsTmp), null, "readSupervisorState keeps returning null for invalid state");
});

test("private socket directories reject symlinks, foreign owners, and shared permissions without chmod", { skip: !posix }, async (t) => {
  const base = await shortRoot(t);
  const created = path.join(base, "fresh");
  await ensurePrivateSocketDir(created);
  assert.equal((await stat(created)).mode & 0o777, 0o700);
  await ensurePrivateSocketDir(created);

  const target = path.join(base, "target");
  await mkdir(target, { mode: 0o700 });
  const link = path.join(base, "link");
  await symlink(target, link);
  await assert.rejects(ensurePrivateSocketDir(link), (error) => error.code === "RPC_SUPERVISOR_SOCKET_DIR_UNSAFE" && /symbolic link/.test(error.message));

  const shared = path.join(base, "shared");
  await mkdir(shared);
  await chmod(shared, 0o755);
  await assert.rejects(ensurePrivateSocketDir(shared), (error) => error.code === "RPC_SUPERVISOR_SOCKET_DIR_UNSAFE" && /group or other/.test(error.message));
  assert.equal((await stat(shared)).mode & 0o777, 0o755, "an unsafe directory must not be chmodded");

  await assert.rejects(ensurePrivateSocketDir(created, { uid: uid + 1 }), (error) => error.code === "RPC_SUPERVISOR_SOCKET_DIR_UNSAFE" && /owned by uid/.test(error.message));

  const file = path.join(base, "file");
  await writeFile(file, "");
  await assert.rejects(ensurePrivateSocketDir(file), /not a directory/);

  // A hostile pre-created fallback directory blocks startup and invalidates
  // state that points into it.
  const agentDir = agentDirForLegacyLength(base, 140);
  const paths = await supervisorPaths({ agentDir, port: 41_004, env: {}, fallbackTmpRoot: base });
  await symlink(target, path.dirname(paths.socketPath));
  await assert.rejects(writeSupervisorState(paths, { token: "t", instanceId: "i", pid: process.pid, tabs: [] }), { code: "RPC_SUPERVISOR_SOCKET_DIR_UNSAFE" });
  await ensureSupervisorRuntime({ ...paths, socketPath: path.join(paths.root, "probe.sock") });
  const forged = { scopeId: paths.scopeId, socketPath: paths.socketPath, token: "t", instanceId: "i", pid: process.pid, version: RPC_SUPERVISOR_PROTOCOL };
  await writeFile(paths.stateFile, JSON.stringify(forged));
  const otherPaths = await supervisorPaths({ agentDir, port: 41_004, env: { XDG_RUNTIME_DIR: await mkdtemp(path.join(base, "x-")) }, fallbackTmpRoot: base });
  assert.equal((await inspectSupervisorState(otherPaths)).status, "corrupt", "state pointing into a symlinked fallback directory is not trusted");
});

// --- Fail-closed state --------------------------------------------------------

test("corrupt or unreadable state with a live socket is never replaced or unlinked", { skip: !posix, timeout: 30_000 }, async (t) => {
  const base = await shortRoot(t);
  const agentDir = path.join(base, "agent");
  const port = randomPort();
  const paths = await supervisorPaths({ agentDir, port });
  await ensureSupervisorRuntime(paths);
  await writeFile(paths.stateFile, "{not json", { mode: 0o600 });
  const incumbent = await listen(paths.socketPath);
  t.after(() => closeServer(incumbent).catch(() => {}));

  assert.equal((await inspectSupervisorState(paths)).status, "corrupt");
  assert.equal(await readSupervisorState(paths), null);
  await assert.rejects(discoverStartAttachRpcSupervisor({ agentDir, port, startupTimeoutMs: 2_000 }), (error) =>
    error.code === "RPC_SUPERVISOR_STATE_CORRUPT" && error.message.includes(paths.stateFile));
  await assert.rejects(prepareWebuiStartup({ agentDir, port, startupTimeoutMs: 2_000 }), { code: "RPC_SUPERVISOR_STATE_CORRUPT" });
  assert.ok((await lstat(paths.socketPath)).isSocket(), "the incumbent socket must survive");
  assert.equal(await readFile(paths.stateFile, "utf8"), "{not json");

  const direct = spawnSync(process.execPath, [supervisorBin, "--agent-dir", agentDir, "--port", String(port)], { encoding: "utf8", timeout: 15_000 });
  assert.notEqual(direct.status, 0, "a direct supervisor launch must refuse corrupt state");
  assert.match(direct.stderr, /corrupt/);
  assert.ok((await lstat(paths.socketPath)).isSocket(), "a direct launch must not unlink the incumbent socket");

  await rm(paths.stateFile, { force: true });
  await mkdir(paths.stateFile);
  const unreadable = await inspectSupervisorState(paths);
  assert.equal(unreadable.status, "unreadable");
  await assert.rejects(discoverStartAttachRpcSupervisor({ agentDir, port, startupTimeoutMs: 2_000 }), { code: "RPC_SUPERVISOR_STATE_UNREADABLE" });
  assert.ok((await lstat(paths.socketPath)).isSocket());
  assert.equal((await inspectSupervisorState(await supervisorPaths({ agentDir: path.join(base, "none"), port }))).status, "missing");
});

test("a supervisor that exits before publishing state fails fast with its diagnostic", { skip: !posix, timeout: 20_000 }, async (t) => {
  const base = await shortRoot(t);
  const script = path.join(base, "failing-supervisor.mjs");
  await writeFile(script, "process.stderr.write('listen EADDRINUSE fixture bind exploded\\n'); process.exit(3);\n");
  const started = Date.now();
  await assert.rejects(
    discoverStartAttachRpcSupervisor({ agentDir: path.join(base, "agent"), port: randomPort(), supervisorScript: script, startupTimeoutMs: 8_000 }),
    (error) => error.code === "RPC_SUPERVISOR_START_FAILED" && /bind exploded/.test(error.message) && /code 3/.test(error.message),
  );
  assert.ok(Date.now() - started < 4_000, `startup failure took ${Date.now() - started}ms instead of failing fast`);
});

// --- Client bounds and deadlines --------------------------------------------

test("client startup buffering reports an explicit gap and requests have finite unknown-outcome deadlines", { skip: !posix, timeout: 10_000 }, async (t) => {
  const base = await shortRoot(t);
  const socketPath = path.join(base, "silent.sock");
  const scopeId = "c".repeat(64);
  const sockets = new Set();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.once("data", () => {
      socket.write(encodeFrame({ type: "attached", version: RPC_SUPERVISOR_PROTOCOL, scopeId, epoch: "epoch-1", tabs: [],
        earliestSeq: "0", latestSeq: "0", gap: false, replay: [] }));
      for (let seq = 1; seq <= 10; seq += 1) {
        socket.write(encodeFrame({ type: "event", epoch: "epoch-1", seq: String(seq), scopeId, tabId: "tab", payload: { type: "x", seq } }));
      }
      // Never answer any request: a silent supervisor.
    });
  });
  await new Promise((resolve) => server.listen(socketPath, resolve));
  t.after(async () => { for (const socket of sockets) socket.destroy(); await closeServer(server); });

  for (const value of Object.values(RPC_SUPERVISOR_REQUEST_DEADLINES_MS)) assert.ok(Number.isFinite(value) && value > 0);
  const client = new RpcSupervisorClient({
    socket: createConnection(socketPath),
    state: { scopeId, token: "token", version: RPC_SUPERVISOR_PROTOCOL },
    startupEventLimit: 4,
    requestDeadlines: { default: 120 },
    requestDeadlineMarginMs: 60,
  });
  t.after(() => client.close());
  await client.attach();
  await delay(100);
  const drained = client.drainStartupEvents();
  assert.deepEqual(drained.map((event) => event.seq), ["1", "2", "3", "4"], "the retained prefix stays contiguous");
  assert.equal(drained.gap, true);
  assert.equal(client.startupGap, true);
  assert.equal(client.snapshot.gap, true, "the server-visible snapshot must report the gap");
  assert.deepEqual(client.cursor, { epoch: "epoch-1", seq: "4" }, "the cursor must not advance past discarded events");

  let started = Date.now();
  await assert.rejects(client.ack(), (error) => error.code === "RPC_SUPERVISOR_REQUEST_TIMEOUT" && error.outcome === "unknown" && error.operation === "ack");
  assert.ok(Date.now() - started < 2_000);
  started = Date.now();
  await assert.rejects(client.command("tab", { type: "prompt" }, { timeoutMs: 40 }), (error) => error.code === "RPC_SUPERVISOR_REQUEST_TIMEOUT" && error.operation === "command");
  assert.ok(Date.now() - started >= 90, "command deadlines add the margin to the Pi timeout");
  await assert.rejects(client.write("tab", { type: "raw" }, { deadlineMs: 30 }), { code: "RPC_SUPERVISOR_REQUEST_TIMEOUT" });
  assert.equal(client.pending.size, 0, "timed-out requests must leave no pending entry");

  const inFlight = client.request("update", { tabId: "tab", metadata: {} }, { deadlineMs: 5_000 });
  for (const socket of sockets) socket.destroy();
  await assert.rejects(inFlight, (error) => ["RPC_SUPERVISOR_DISCONNECTED", "ECONNRESET"].includes(error.code));
  assert.equal(client.pending.size, 0);
});

// --- Supervisor host --------------------------------------------------------

const floodPiScript = String.raw`
  const { createInterface } = require("node:readline");
  const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
  createInterface({ input: process.stdin }).on("line", (line) => {
    const command = JSON.parse(line);
    send({ type: "response", id: command.id, command: command.type, success: true });
    if (command.type === "big") send({ type: "big_event", body: "b".repeat(3 * 1024 * 1024) });
    if (command.type === "flood") for (let index = 0; index < 24; index += 1) send({ type: "flood_event", index, body: "f".repeat(512 * 1024) });
  });
`;

test("a stalled controller is evicted once its backlog exceeds the bound while legal large frames pass and tabs survive", { skip: !posix, timeout: 60_000 }, async (t) => {
  const base = await shortRoot(t);
  const agentDir = path.join(base, "agent");
  const port = randomPort();
  const paths = await supervisorPaths({ agentDir, port });
  const supervisor = spawn(process.execPath, [supervisorBin, "--agent-dir", agentDir, "--port", String(port), "--outbound-queue-max-bytes", String(1024 * 1024)], {
    detached: true, stdio: ["ignore", "ignore", "inherit"],
  });
  t.after(() => { try { process.kill(supervisor.pid, "SIGKILL"); } catch { /* exited */ } });
  assert.ok(await waitForSupervisorState(paths, { timeoutMs: 10_000 }), "fixture supervisor must publish state");

  const first = await connectRpcSupervisor({ agentDir, port, controllerId: "stalled-controller" });
  t.after(() => first.close());
  const created = await first.createTab({ tabId: "flood-tab", metadata: { title: "Flood", index: 0, cwd: base },
    child: { command: process.execPath, args: ["-e", floodPiScript], cwd: base } });
  first.drainStartupEvents();
  const received = [];
  first.onEvent((event) => received.push(event.payload));

  await first.command("flood-tab", { type: "big" });
  const big = await waitFor(() => received.find((payload) => payload?.type === "big_event"), "legal large frame");
  assert.equal(big.body.length, 3 * 1024 * 1024, "one frame larger than the backlog bound must still be delivered");

  first.socket.pause();
  const flood = first.command("flood-tab", { type: "flood" }).catch((error) => error);
  await delay(1_500);
  first.socket.resume();
  await waitFor(() => !first.isConnected(), "stalled controller eviction", 10_000);
  await flood;
  const floodEvents = received.filter((payload) => payload?.type === "flood_event").length;
  assert.ok(floodEvents < 24, `an evicted controller must not receive the whole backlog (got ${floodEvents})`);

  const second = await connectRpcSupervisor({ agentDir, port, controllerId: "recovered-controller" });
  t.after(() => second.close());
  const tab = second.snapshot.tabs.find((entry) => entry.id === "flood-tab");
  assert.equal(tab?.running, true, "supervised tabs must survive controller eviction");
  assert.equal(tab.pid, created.pid);
  const probe = await second.command("flood-tab", { type: "ping" });
  assert.equal(probe.command, "ping");
  await second.shutdown();
  await waitFor(() => !pidAlive(supervisor.pid), "fixture supervisor exit", 10_000);
});

const ompPiScript = String.raw`
  const { createInterface } = require("node:readline");
  const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
  createInterface({ input: process.stdin }).on("line", (line) => {
    const command = JSON.parse(line);
    if (command.type === "busy") send({ type: "agent_start" });
    if (command.type === "omp_session_settled") send({ type: "session_settled" });
    if (command.type === "omp_prompt_noop") send({ type: "prompt_result", agentInvoked: false, sessionSettled: true });
    if (command.type === "omp_prompt_agent") send({ type: "prompt_result", agentInvoked: true, sessionSettled: false });
    send({ type: "response", id: command.id, command: command.type, success: true });
  });
`;

test("OMP session_settled and non-agent prompt_result mark a supervised tab quiescent", { skip: !posix, timeout: 60_000 }, async (t) => {
  const base = await shortRoot(t);
  const effectRoot = path.join(base, "effect");
  await mkdir(effectRoot);
  const agentDir = path.join(base, "agent");
  const port = randomPort();
  const client = await discoverStartAttachRpcSupervisor({
    agentDir, port, startupTimeoutMs: 10_000,
    environment: { ...process.env, NODE_ENV: "test", PI_WEBUI_UPDATE_TEST_HOME: base, PI_WEBUI_UPDATE_EFFECT_ROOTS: JSON.stringify([effectRoot]) },
  });
  t.after(async () => { if (client.isConnected()) await client.shutdown().catch(() => {}); client.close(); });
  const metadata = { title: "OMP", index: 0, cwd: base };
  const child = { command: process.execPath, args: ["-e", ompPiScript], cwd: base };
  await client.createTab({ tabId: "omp-tab", metadata, child });
  // replace_update checks verified idleness before any authorization file,
  // so its first rejection reveals the host's quiescence verdict.
  const verdict = async () => {
    try {
      await client.replaceTabUnderUpdate({ tabId: "omp-tab", metadata, child,
        restart: { transactionId: "probe", lockToken: "probe", effectRoot: path.join(base, "missing-effect"), nonce: "probe" } });
      return "replaced";
    } catch (error) {
      return /not verified idle/.test(error.message) ? "busy" : "idle";
    }
  };
  assert.equal(await verdict(), "busy", "a fresh tab is not verified idle");
  await client.command("omp-tab", { type: "busy" });
  assert.equal(await verdict(), "busy");
  await client.command("omp-tab", { type: "omp_session_settled" });
  assert.equal(await verdict(), "idle", "OMP session_settled must clear working");
  await client.command("omp-tab", { type: "busy" });
  await client.command("omp-tab", { type: "omp_prompt_agent" });
  assert.equal(await verdict(), "busy", "an agent-invoking prompt_result is not quiescence");
  await client.command("omp-tab", { type: "omp_prompt_noop" });
  assert.equal(await verdict(), "idle", "a settled non-agent prompt_result must clear working");
});

// --- Direct-mode transport --------------------------------------------------

async function directProcess(t, script, options = {}) {
  const { PiRpcProcess } = createRpcTransportTypes({ ...directDefaults, ...options.factory });
  const rpc = new PiRpcProcess({ command: process.execPath, args: ["-e", script], cwd: packageRoot, env: {}, ...options.process });
  const events = [];
  rpc.onEvent((event) => events.push(event));
  await rpc.start();
  t.after(() => rpc.stop({ graceMs: 200, killTimeoutMs: 1_000 }));
  return { rpc, events };
}

test("direct-mode stdin EPIPE settles writes and pending requests with diagnostics instead of crashing", { skip: !posix, timeout: 15_000 }, async (t) => {
  // The shell closes its only copy of the pipe's read end, so the next
  // flush fails asynchronously with EPIPE.
  const { rpc, events } = await directProcess(t, "", { process: { command: "/bin/sh", args: ["-c", "exec 0<&-; exec sleep 30"] } });
  await delay(200);
  const pending = rpc.send({ type: "prompt", id: "pending-over-epipe", body: "x".repeat(4 * 1024 * 1024) }, 5_000);
  await assert.rejects(pending, /stdin/i);
  await waitFor(() => events.find((event) => event.type === "pi_stdin_error"), "pi_stdin_error event");
  assert.equal(rpc.pending.size, 0);
});

test("direct-mode backpressured writes settle on child exit and on a bounded timeout", { skip: !posix, timeout: 15_000 }, async (t) => {
  const exiting = await directProcess(t, "setTimeout(() => process.exit(0), 300); setInterval(() => {}, 1000);");
  let started = Date.now();
  await assert.rejects(exiting.rpc.writeRaw({ type: "raw", body: "x".repeat(4 * 1024 * 1024) }), /exited|stdin/i);
  assert.ok(Date.now() - started < 3_000);

  const stalled = await directProcess(t, "setInterval(() => {}, 1000);", { process: { stdinWriteTimeoutMs: 200 } });
  started = Date.now();
  await assert.rejects(stalled.rpc.writeRaw({ type: "raw", body: "x".repeat(4 * 1024 * 1024) }), { code: "PI_RPC_STDIN_WRITE_TIMEOUT" });
  assert.ok(Date.now() - started < 3_000);
  const stopped = await stalled.rpc.stop({ graceMs: 500, killTimeoutMs: 2_000 });
  assert.equal(stopped.ok, true);
});

function leaderScript(readyFile, { exitImmediately = false, escape = false, jsonl = false } = {}) {
  const grandchild = `process.on('SIGTERM', () => {}); require('node:fs').writeFileSync(${JSON.stringify(readyFile)}, 'ready'); setInterval(() => {}, 1000);`;
  // Report the descendant only after its SIGTERM handler is installed.
  return `
    const { existsSync } = require("node:fs");
    const { spawn } = require("node:child_process");
    const grandchild = spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}],
      ${escape ? "{ detached: true, stdio: ['ignore', 'inherit', 'ignore'] }" : "{ stdio: 'ignore' }"});
    process.on("SIGTERM", () => process.exit(0));
    const wait = setInterval(() => {
      if (!existsSync(${JSON.stringify(readyFile)})) return;
      clearInterval(wait);
      process.stdout.write(${jsonl ? "JSON.stringify({ type: 'grandchild', pid: grandchild.pid }) + '\\n'" : "String(grandchild.pid) + '\\n'"});
      ${exitImmediately ? "setTimeout(() => process.exit(0), 50);" : "setInterval(() => {}, 1000);"}
    }, 10);
  `;
}

let readySerial = 0;
async function readyFile(t) {
  const base = await shortRoot(t, "pwtr-");
  readySerial += 1;
  return path.join(base, `ready-${readySerial}`);
}

async function spawnLeader(t, options) {
  const leader = spawn(process.execPath, ["-e", leaderScript(await readyFile(t), options)], { detached: true, stdio: ["ignore", "pipe", "ignore"] });
  let output = "";
  leader.stdout.on("data", (chunk) => { output += chunk; });
  const grandchildPid = Number(await waitFor(() => output.includes("\n") && output.trim(), "grandchild pid"));
  t.after(() => {
    for (const pid of [grandchildPid, leader.pid]) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
  });
  return { leader, grandchildPid };
}

test("process-group stop escalates to SIGKILL for descendants that outlive or ignore the leader", { skip: !posix, timeout: 30_000 }, async (t) => {
  const live = await spawnLeader(t);
  const liveResult = await stopProcessTree(live.leader, { graceMs: 300, killTimeoutMs: 3_000 });
  assert.equal(liveResult.ok, true, liveResult.error?.message);
  assert.equal(liveResult.signal, "SIGKILL", "a SIGTERM-ignoring descendant forces escalation");
  assert.equal(liveResult.groupEmpty, true);
  await waitFor(() => !pidAlive(live.grandchildPid), "descendant reaped");

  const orphaned = await spawnLeader(t, { exitImmediately: true });
  await waitFor(() => orphaned.leader.exitCode !== null, "leader exit");
  assert.equal(pidAlive(orphaned.grandchildPid), true);
  assert.equal(terminateProcessTree(orphaned.leader, "SIGKILL"), false, "the legacy helper is a no-op after leader exit");
  assert.equal(processGroupExists(orphaned.leader.pid), true, "the descendant keeps the group alive");
  const orphanResult = await stopProcessTree(orphaned.leader, { graceMs: 200, killTimeoutMs: 3_000 });
  assert.equal(orphanResult.ok, true, orphanResult.error?.message);
  assert.equal(orphanResult.groupEmpty, true);
  await waitFor(() => !pidAlive(orphaned.grandchildPid), "orphaned descendant reaped");
  assert.equal(terminateProcessGroup(orphaned.leader.pid, "SIGTERM"), false, "an empty group cannot be signalled");
  assert.equal(terminateProcessGroup(1, "SIGTERM"), false, "PID 1 must never become kill(-1)");
});

test("incomplete cleanup is reported explicitly instead of resolving as success", { skip: !posix, timeout: 30_000 }, async (t) => {
  // The escaped descendant runs in its own session but still holds the
  // leader's stdout pipe, like a Git hook that daemonizes.
  const escaped = await spawnLeader(t, { escape: true });
  const result = await stopProcessTree(escaped.leader, { graceMs: 100, killTimeoutMs: 300, waitForClose: true });
  assert.equal(result.ok, false);
  assert.equal(result.timedOut, true);
  assert.equal(result.exited, true);
  assert.equal(result.closed, false);
  assert.equal(result.error?.code, "PROCESS_TREE_STOP_INCOMPLETE");
  assert.match(result.error.message, /stdio pipes still open/);
});

test("direct PiRpcProcess owns a process group, stop() awaits termination, and failures resolve unless throwOnError", { skip: !posix, timeout: 30_000 }, async (t) => {
  const { rpc, events } = await directProcess(t, leaderScript(await readyFile(t), { jsonl: true }));
  const grandchild = await waitFor(() => events.find((event) => event.type === "grandchild"), "grandchild event");
  t.after(() => { try { process.kill(grandchild.pid, "SIGKILL"); } catch { /* gone */ } });
  if (linux) {
    const pgid = spawnSync("ps", ["-o", "pgid=", "-p", String(rpc.child.pid)], { encoding: "utf8" }).stdout.trim();
    assert.equal(Number(pgid), rpc.child.pid, "direct Pi children must lead their own process group");
  }
  const result = await rpc.stop({ graceMs: 300, killTimeoutMs: 3_000 });
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.groupEmpty, true);
  assert.equal(rpc.isRunning(), false);
  await waitFor(() => !pidAlive(grandchild.pid), "direct-mode descendant reaped");

  // A leader that never reports exit simulates cleanup that cannot be proven.
  const sleeper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached: true, stdio: "ignore" });
  t.after(() => { try { process.kill(sleeper.pid, "SIGKILL"); } catch { /* gone */ } });
  const { PiRpcProcess } = createRpcTransportTypes(directDefaults);
  const unprovable = new PiRpcProcess({ command: "unused", args: [] });
  unprovable.spawned = true;
  unprovable.child = { pid: sleeper.pid, exitCode: null, signalCode: null, killed: false, once() {}, off() {}, on() {} };
  const fireAndForget = unprovable.stop({ graceMs: 50, killTimeoutMs: 100 });
  const failed = await fireAndForget;
  assert.equal(failed.ok, false);
  assert.equal(failed.error?.code, "PROCESS_TREE_STOP_INCOMPLETE");
  await assert.rejects(unprovable.stop({ graceMs: 50, killTimeoutMs: 100, throwOnError: true }), { code: "PROCESS_TREE_STOP_INCOMPLETE" });
  const neverStarted = await new PiRpcProcess({ command: "unused", args: [] }).stop();
  assert.equal(neverStarted.ok, true);
});

test("SupervisorHost stopChild rejects incomplete process-tree cleanup instead of ignoring it", { skip: !posix }, async () => {
  const supervisorSource = await readFile(new URL("../bin/pi-webui-rpc-supervisor.mjs", import.meta.url), "utf8");
  assert.match(
    supervisorSource,
    /const stopResult = await stopProcessTree\(child,[\s\S]*?if \(tabRunning\(tab\) \|\| stopResult\?\.ok === false\)\s*\{\s*throw Object\.assign\(/,
    "stopChild must inspect stopProcessTree result and propagate incomplete cleanup failures",
  );
});
