import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createConnection, createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { connectRpcSupervisor, prepareWebuiStartup, attachWebuiStartup, consumeWebuiStartupEnvironment, discoverStartAttachRpcSupervisor } from "../lib/rpc-supervisor-client.mjs";
import { readSupervisorState, supervisorPaths, writeSupervisorState } from "../lib/rpc-supervisor-state.mjs";
import { encodeFrame, frameReader, RPC_SUPERVISOR_PROTOCOL } from "../lib/rpc-supervisor-protocol.mjs";
import { acquireEffectLocks, releaseEffectLocks, sharedUpdateRoot } from "../lib/update/coordination.mjs";
import { StartupOwnership, STARTUP_RECORD_LIMIT } from "../lib/rpc-startup-ownership.mjs";

const work = await mkdtemp(path.join(tmpdir(), "so-"));
process.env.NODE_ENV = "test";
process.env.PI_WEBUI_UPDATE_TEST_HOME = path.join(work, "updates");
const root = fileURLToPath(new URL("../", import.meta.url));
const scopes = [];
const clients = [];
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function eventually(probe) {
  const until = Date.now() + 6000;
  while (Date.now() < until) { if (await probe()) return; await delay(25); }
  assert.fail("bounded observation did not settle");
}
async function prepare(label) {
  const agentDir = path.join(work, label);
  await mkdir(agentDir, { recursive: true });
  const options = { agentDir, port: 34781, runtimeDir: path.join(work, `s${scopes.length}`) };
  const handle = await prepareWebuiStartup(options);
  const envelope = consumeWebuiStartupEnvironment(handle.environment());
  const paths = await supervisorPaths(options);
  scopes.push({ options, paths, handle, envelope });
  return scopes.at(-1);
}
async function attach(scope) {
  const client = await attachWebuiStartup(scope.envelope, scope.options);
  clients.push(client);
  await client.request("startup_configure", { roots: [root], recoveryUrl: "http://127.0.0.1:34781/api/recovery/plan" });
  return client;
}
const child = { command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"], cwd: work };
const resistant = { command: process.execPath, args: ["-e", "process.on('SIGTERM',()=>{}); console.log(JSON.stringify({type:'ready'})); setInterval(()=>{},1000)"], cwd: work };
async function create(client, id, spec = child) { return client.createTab({ tabId: id, metadata: { title: id }, child: spec }); }
async function raw(state, payload) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(state.socketPath);
    const timer = setTimeout(() => { socket.destroy(); reject(new Error("raw transport timeout")); }, 5000);
    socket.on("error", reject);
    socket.on("connect", () => socket.write(encodeFrame({ type: "startup_manage", requestId: "raw", version: RPC_SUPERVISOR_PROTOCOL,
      token: state.token, instanceId: state.instanceId, scopeId: state.scopeId, ...payload })));
    socket.on("data", frameReader((frame) => { clearTimeout(timer); socket.destroy(); resolve(frame); }, reject));
  });
}
try {
  const delayedScript = path.join(work, "delayed-supervisor.mjs");
  const supervisorUrl = new URL("../bin/pi-webui-rpc-supervisor.mjs", import.meta.url).href;
  await writeFile(delayedScript, `await new Promise(resolve => setTimeout(resolve, 200));\nawait import(${JSON.stringify(supervisorUrl)});\n`);
  const slow = { agentDir: path.join(work, "unclaimed"), port: 34781, runtimeDir: path.join(work, "late") };
  await mkdir(slow.agentDir);
  const latePaths = await supervisorPaths(slow);
  scopes.push({ options: slow, paths: latePaths });
  await assert.rejects(prepareWebuiStartup({ ...slow, supervisorScript: delayedScript, startupTimeoutMs: 20 }), /did not publish state/);
  let lateState;
  await eventually(async () => { lateState = await readSupervisorState(latePaths); return !!lateState; });
  assert.ok(alive(lateState.pid));
  await eventually(async () => !alive(lateState.pid) && !(await readSupervisorState(latePaths)));

  const owned = await prepare("owned");
  const owner = await attach(owned);
  const lock = await acquireEffectLocks(await sharedUpdateRoot(), [root], "startup-fence");
  try { await assert.rejects(create(owner, "fenced"), { code: "UPDATE_FENCED" }); }
  finally { await releaseEffectLocks(lock, { completionVerified: true }); }
  let environmentFrame;
  owner.onEvent((event) => { if (event.payload?.type === "startup_environment") environmentFrame = event.payload; });
  owner.drainStartupEvents();
  const envChild = { ...child, args: ["-e", "console.log(JSON.stringify({type:'startup_environment',recoveryUrl:process.env.PI_WEBUI_RECOVERY_URL,recoveryTokenPresent:!!process.env.PI_WEBUI_RECOVERY_TOKEN,privateEnvelopePresent:!!process.env.PI_WEBUI_STARTUP,bootstrapPresent:!!process.env.PI_WEBUI_STARTUP_BOOTSTRAP_TOKEN}));setInterval(()=>{},1000)"] };
  const tab = await create(owner, "owned", envChild);
  await eventually(() => environmentFrame);
  assert.equal(environmentFrame.recoveryUrl, "http://127.0.0.1:34781/api/recovery/plan");
  assert.equal(environmentFrame.recoveryTokenPresent, true);
  assert.equal(environmentFrame.privateEnvelopePresent, false);
  assert.equal(environmentFrame.bootstrapPresent, false);
  const state = await readSupervisorState(owned.paths);
  const wrong = { ...owned.envelope.startup, secret: "foreign" };
  assert.equal((await raw(state, { action: "cancel", startup: wrong })).code, "RPC_SUPERVISOR_STARTUP_AUTH");
  assert.equal((await raw(state, { action: "cancel", startup: owned.envelope.startup, instanceId: "foreign" })).code, "RPC_SUPERVISOR_STARTUP_AUTH");
  assert.equal(owner.isConnected(), true);
  await assert.rejects(owned.handle.commit({ ok: true, startup: { id: "other", readiness: "other" } }), { code: "RPC_SUPERVISOR_STARTUP_NOT_READY" });
  assert.equal((await owned.handle.cancel()).status, "cancelled");
  assert.equal((await owned.handle.cancel()).status, "cancelled");
  await eventually(() => !alive(tab.pid));
  await eventually(async () => !(await readSupervisorState(owned.paths)));
  await assert.rejects(attachWebuiStartup(owned.envelope, owned.options));

  const retained = await prepare("retained");
  const first = await attach(retained);
  const existing = await create(first, "retained");
  const newer = await prepareWebuiStartup(retained.options);
  const secondEnvelope = consumeWebuiStartupEnvironment(newer.environment());
  const second = await attachWebuiStartup(secondEnvelope, retained.options); clients.push(second);
  assert.equal((await retained.handle.cancel()).status, "adopted");
  assert.equal(second.isConnected(), true);
  assert.equal(alive(existing.pid), true);
  await assert.rejects(second.replaceTab({ tabId: "retained", child }), { code: "RPC_SUPERVISOR_STARTUP_RETAINED" });
  await assert.rejects(second.closeTab("retained"), { code: "RPC_SUPERVISOR_STARTUP_RETAINED" });
  assert.equal(alive(existing.pid), true);
  const fresh = await create(second, "new");
  assert.equal((await newer.cancel()).status, "cancelled");
  await eventually(() => !alive(fresh.pid));
  assert.equal(alive(existing.pid), true);
  assert.equal(second.isConnected(), true); // cancellation management never fences
  await assert.rejects(create(second, "late"), { code: "RPC_SUPERVISOR_STARTUP_SETTLED" });

  const success = await prepare("success");
  const committed = await attach(success);
  const ready = await committed.request("startup_ready");
  const health = { ok: true, startup: ready };
  assert.equal((await success.handle.commit(health)).status, "committed");
  assert.equal((await success.handle.cancel()).status, "committed");
  const afterCommit = await create(committed, "after-commit");
  assert.equal(alive(afterCommit.pid), true);
  await assert.rejects(attachWebuiStartup(success.envelope, success.options), { code: "RPC_SUPERVISOR_STARTUP_SETTLED" });
  assert.equal(committed.isConnected(), true);
  const stateSuccess = await readSupervisorState(success.paths);
  assert.equal((await raw(stateSuccess, { action: "cancel", startup: success.envelope.startup })).data.status, "committed");
  assert.equal((await raw(stateSuccess, { action: "commit", startup: success.envelope.startup, readiness: ready.readiness })).data.status, "committed");

  const overlap = await prepare("overlap");
  const replacing = await attach(overlap);
  let childReady = false;
  replacing.onEvent((event) => { if (event.payload?.type === "ready") childReady = true; }); replacing.drainStartupEvents();
  const original = await create(replacing, "replace", resistant);
  await eventually(() => childReady);
  let stopping = false, starts = 0;
  replacing.onEvent((event) => { if (event.payload?.type === "pi_process_stopping") stopping = true; if (event.payload?.type === "pi_process_start") starts++; });
  const replacement = replacing.replaceTab({ tabId: "replace", child }).then(() => "unexpected", (error) => error.code);
  await eventually(() => stopping);
  assert.equal((await overlap.handle.cancel()).status, "cancelled");
  assert.ok(["RPC_SUPERVISOR_STARTUP_SETTLED", "RPC_SUPERVISOR_DISCONNECTED"].includes(await replacement));
  assert.equal(starts, 0, "cancelled in-flight replacement must not spawn a late candidate");
  await eventually(() => !alive(original.pid));

  const creating = await prepare("creating");
  const creator = await attach(creating);
  const creations = Array.from({ length: 12 }, (_, i) => create(creator, `burst-${i}`));
  const collected = Promise.allSettled(creations);
  assert.ok(creator.pending.size >= 12);
  assert.equal((await creating.handle.cancel()).status, "cancelled");
  for (const result of await collected) if (result.status === "fulfilled") await eventually(() => !alive(result.value.pid));
  await eventually(async () => !(await readSupervisorState(creating.paths)));

  const adoptedOverlap = await prepare("adopt-overlap");
  const departing = await attach(adoptedOverlap);
  let readyForAdoption = false, replacingForAdoption = false;
  departing.onEvent((event) => { if (event.payload?.type === "ready") readyForAdoption = true; if (event.payload?.type === "pi_process_stopping") replacingForAdoption = true; });
  departing.drainStartupEvents();
  const adoptedOriginal = await create(departing, "adopted-replace", resistant);
  await eventually(() => readyForAdoption);
  const adoptedReplacement = departing.replaceTab({ tabId: "adopted-replace", child }).catch(() => null);
  await eventually(() => replacingForAdoption);
  const adopting = await discoverStartAttachRpcSupervisor(adoptedOverlap.options); clients.push(adopting);
  assert.equal((await adoptedOverlap.handle.cancel()).status, "adopted");
  await adoptedReplacement;
  let adoptedNew;
  await eventually(async () => {
    const snapshot = await adopting.prepareHandoff(); adoptedNew = snapshot.tabs[0];
    return adoptedNew?.running && adoptedNew.pid !== adoptedOriginal.pid;
  });
  assert.equal(alive(adoptedNew.pid), true);
  assert.equal(adopting.isConnected(), true);

  const concurrent = await prepare("concurrent");
  const peer = await prepareWebuiStartup(concurrent.options);
  const peerEnvelope = consumeWebuiStartupEnvironment(peer.environment());
  const peerClient = await attachWebuiStartup(peerEnvelope, concurrent.options); clients.push(peerClient);
  await peerClient.request("startup_configure", { roots: [root] });
  const peerTab = await create(peerClient, "peer");
  assert.equal((await concurrent.handle.cancel()).status, "cancelled");
  assert.equal(alive(peerTab.pid), true);
  assert.equal(peerClient.isConnected(), true);

  // Preserve authenticated attach compatibility, including retained sessions.
  const ordinary = await discoverStartAttachRpcSupervisor(retained.options); clients.push(ordinary);
  assert.equal(ordinary.snapshot.tabs[0].id, "retained");
  assert.equal(alive(existing.pid), true);

  const oldPaths = await supervisorPaths({ agentDir: path.join(work, "old"), port: 34782, runtimeDir: path.join(work, "old-s") });
  await writeSupervisorState(oldPaths, { pid: process.pid, token: "old-token", instanceId: "old", tabs: [{ id: "protected" }] });
  const stored = JSON.parse(await readFile(oldPaths.stateFile)); delete stored.startupOwnership;
  await writeFile(oldPaths.stateFile, JSON.stringify(stored));
  let connections = 0;
  const oldServer = createServer((socket) => { connections++; socket.destroy(); });
  await new Promise((resolve) => oldServer.listen(oldPaths.socketPath, resolve));
  try {
    await assert.rejects(prepareWebuiStartup({ agentDir: path.join(work, "old"), port: 34782, runtimeDir: oldPaths.root }), { code: "RPC_SUPERVISOR_STARTUP_UNSUPPORTED" });
    assert.equal(connections, 0, "unsupported supervisor must be refused before attachment");
    assert.deepEqual(JSON.parse(await readFile(oldPaths.stateFile)), stored);
  } finally { await new Promise((resolve) => oldServer.close(resolve)); }

  const text = await readFile(success.paths.stateFile, "utf8");
  const journal = await readFile(success.paths.journalFile, "utf8");
  for (const content of [text, journal, JSON.stringify(committed.snapshot)]) {
    assert.equal(content.includes(success.envelope.startup.secret), false);
    assert.equal(content.includes(success.envelope.readiness), false);
  }

  // Capacity/eviction uses the same host authority with no process authority.
  const host = { tabs: new Map(), cancelIdleExit() {}, closing: false };
  const records = new StartupOwnership(host);
  const issued = [];
  for (let i = 0; i < STARTUP_RECORD_LIMIT; i++) issued.push(records.prepare());
  assert.throws(() => records.prepare(), { code: "RPC_SUPERVISOR_STARTUP_CAPACITY" });
  records.authenticate(issued[0]).status = "committed";
  records.prepare();
  assert.throws(() => records.authenticate(issued[0]), { code: "RPC_SUPERVISOR_STARTUP_AUTH" });
  assert.equal(records.records.size, STARTUP_RECORD_LIMIT);
  const failingHost = { tabs: new Map(), controller: null, cancelIdleExit() {}, scheduleIdleExit() {}, async persist() {}, async stopChild() { throw Error("controlled exact-child exit failure"); } };
  const failingAuthority = new StartupOwnership(failingHost);
  const failureReceipt = failingAuthority.prepare();
  const failureRecord = failingAuthority.authenticate(failureReceipt);
  failingHost.tabs.set("failure", { id: "failure", startupOwner: failureRecord });
  await assert.rejects(failingAuthority.cancel(failureRecord), { code: "RPC_SUPERVISOR_STARTUP_CLEANUP_FAILED" });
  assert.equal(failureRecord.status, "cancelling");
  assert.equal(failingHost.tabs.has("failure"), true);
  failingHost.stopChild = async () => {};
  assert.equal((await failingAuthority.cancel(failureRecord)).status, "cancelled");

  console.log("rpc-startup-ownership.test.mjs passed (real authenticated supervisor transport)");
} finally {
  for (const client of clients) client.close();
  for (const scope of scopes) {
    try {
      const client = await connectRpcSupervisor(scope.options);
      if (client) { await client.shutdown(); client.close(); }
    } catch { /* a successfully retired startup has no host */ }
  }
  await delay(200);
  await rm(work, { recursive: true, force: true });
}
