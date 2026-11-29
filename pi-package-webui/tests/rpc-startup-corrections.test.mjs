import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Socket, createConnection } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { prepareWebuiStartup, consumeWebuiStartupEnvironment, attachWebuiStartup, connectRpcSupervisor, discoverStartAttachRpcSupervisor } from "../lib/rpc-supervisor-client.mjs";
import { supervisorPaths, readSupervisorState } from "../lib/rpc-supervisor-state.mjs";
import { encodeFrame, frameReader, RPC_SUPERVISOR_PROTOCOL } from "../lib/rpc-supervisor-protocol.mjs";

const work = await mkdtemp(path.join(tmpdir(), "sc-"));
process.env.NODE_ENV = "test";
process.env.PI_WEBUI_UPDATE_TEST_HOME = path.join(work, "updates");
const root = fileURLToPath(new URL("../", import.meta.url));
const scopes = [], clients = [];
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(probe, timeout = 6000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (await probe()) return; await delay(25); }
  assert.fail("bounded observation did not settle");
}
async function scope() {
  const dir = path.join(work, String(scopes.length));
  await mkdir(dir);
  const options = { agentDir: dir, runtimeDir: path.join(dir, "r"), port: 34789 };
  const paths = await supervisorPaths(options);
  scopes.push({ options, paths });
  return scopes.at(-1);
}
async function prepare(s) {
  const handle = await prepareWebuiStartup(s.options);
  const envelope = consumeWebuiStartupEnvironment(handle.environment());
  return { handle, envelope };
}
async function attach(s, p) {
  const c = await attachWebuiStartup(p.envelope, s.options);
  clients.push(c);
  await c.request("startup_configure", { roots: [root] });
  return c;
}
const responsiveScript = `const rl=require('node:readline').createInterface({input:process.stdin});
rl.on('line',line=>{const c=JSON.parse(line);console.log(JSON.stringify({type:'response',command:c.type,id:c.id,success:true,data:{profile:process.env.PI_CODING_AGENT_DIR}}))});
console.log(JSON.stringify({type:'fixture_ready'}));`;
const child = (script = responsiveScript) => ({ command: process.execPath, args: ["-e", script], cwd: work });
const create = (c, id, script) => c.createTab({ tabId: id, metadata: { title: id }, child: child(script) });
async function management(state, payload) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(state.socketPath);
    const timer = setTimeout(() => { socket.destroy(); reject(Error("management timeout")); }, 10_000);
    const finish = (error, data) => { clearTimeout(timer); socket.destroy(); error ? reject(error) : resolve(data); };
    socket.on("error", error => finish(error));
    socket.on("close", () => finish(Error("management disconnected before reply")));
    socket.on("connect", () => socket.write(encodeFrame({ type: "startup_manage", requestId: "regression", version: RPC_SUPERVISOR_PROTOCOL,
      scopeId: state.scopeId, token: state.token, instanceId: state.instanceId, ...payload })));
    socket.on("data", frameReader(frame => finish(frame.ok ? null : Error(frame.error), frame.data), error => finish(error)));
  });
}

for (const reused of [false, true]) await test(`F1 prepared profile reaches RPC child (${reused ? "reused" : "new"} supervisor)`, async () => {
  const s = await scope();
  const priorProfile = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = path.join(work, "caller-profile");
  try {
    if (reused) { const c = await discoverStartAttachRpcSupervisor(s.options); clients.push(c); }
    const p = await prepare(s), c = await attach(s, p);
    const t = await create(c, "profile");
    const result = await c.command(t.id, { type: "get_state" }, { timeoutMs: 2000 });
    assert.equal(result.data.profile, s.options.agentDir);
    const adopting = await connectRpcSupervisor(s.options); clients.push(adopting);
    assert.equal((await p.handle.cancel()).status, "adopted");
    await adopting.replaceTab({ tabId: t.id, child: child() });
    assert.equal((await adopting.command(t.id, { type: "get_state" }, { timeoutMs: 2000 })).data.profile, s.options.agentDir);
  } finally {
    if (priorProfile === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = priorProfile;
  }
});

await test("F2 cancellation-winning attach excludes provisional tabs and retains usable sibling", async () => {
  const s = await scope(), old = await discoverStartAttachRpcSupervisor(s.options); clients.push(old);
  const retained = await create(old, "retained");
  const p = await prepare(s), c = await attach(s, p);
  let ready = false, stopping = false;
  c.onEvent(e => { if (e.tabId === "cancelled") { if (e.payload.type === "fixture_ready") ready = true; if (e.payload.type === "pi_process_stopping") stopping = true; } });
  c.drainStartupEvents();
  const provisional = await create(c, "cancelled", "process.on('SIGTERM',()=>{});" + responsiveScript);
  await until(() => ready);
  const cancelling = p.handle.cancel();
  await until(() => stopping);
  const next = await discoverStartAttachRpcSupervisor(s.options); clients.push(next);
  const offered = next.snapshot.tabs.map(t => t.id);
  await cancelling;
  assert.deepEqual(offered, ["retained"]);
  assert.deepEqual((await next.prepareHandoff()).tabs.map(t => t.id), ["retained"]);
  assert.equal((await next.command(retained.id, { type: "get_state" }, { timeoutMs: 2000 })).success, true);
  assert.equal(alive(retained.pid), true);
  await until(() => !alive(provisional.pid));
});

await test("F3 concurrent and repeated public cancellation return one terminal outcome", async () => {
  const s = await scope(), p = await prepare(s);
  const results = await Promise.allSettled([p.handle.cancel(), p.handle.cancel(), p.handle.cancel()]);
  assert.equal(results.every(r => r.status === "fulfilled"), true, JSON.stringify(results));
  for (const result of results) assert.deepEqual(result.value, results[0].value);
  assert.deepEqual(await p.handle.cancel(), results[0].value);
});

await test("F3 admitted independent transport cancellations both receive terminal replies", async () => {
  const s = await scope(), p = await prepare(s), c = await attach(s, p);
  let ready = false;
  c.onEvent(e => { if (e.payload.type === "fixture_ready") ready = true; }); c.drainStartupEvents();
  await create(c, "slow", "process.on('SIGTERM',()=>{});" + responsiveScript);
  await until(() => ready);
  const state = await readSupervisorState(s.paths);
  const result = await Promise.allSettled([management(state, { action: "cancel", startup: p.envelope.startup }), management(state, { action: "cancel", startup: p.envelope.startup })]);
  assert.equal(result.every(r => r.status === "fulfilled"), true, JSON.stringify(result));
  assert.deepEqual(result[0].value, result[1].value);
});

await test("F4 readiness rejects exited and silent backends within a finite bound", async () => {
  for (const script of ["process.exit(1)", "setInterval(()=>{},1000)"]) {
    const s = await scope(), p = await prepare(s), c = await attach(s, p);
    const t = await create(c, "unready", script);
    if (script.includes("exit")) await until(() => !alive(t.pid));
    const began = Date.now();
    await assert.rejects(c.request("startup_ready"), { code: "RPC_SUPERVISOR_STARTUP_NOT_READY" });
    assert.ok(Date.now() - began < 6500);
    assert.equal((await p.handle.cancel()).status, "cancelled");
    await until(() => !alive(t.pid));
  }
});

await test("managed readiness preserves a stopped retained tab while proving a new child", async () => {
  const s = await scope();
  const original = await discoverStartAttachRpcSupervisor(s.options);
  clients.push(original);
  const stopped = await create(original, "retained", "process.exit(0)");
  await until(() => !alive(stopped.pid));

  const p = await prepare(s);
  const controller = await attach(s, p);
  const started = await create(controller, "requested");
  const startup = await controller.request("startup_ready", { tabIds: [stopped.id, started.id] });
  assert.equal((await p.handle.commit({ ok: true, startup })).status, "committed");
  const { tabs } = await controller.prepareHandoff();
  assert.equal(tabs.find(tab => tab.id === stopped.id)?.running, false);
  assert.equal((await controller.command(started.id, { type: "get_state" })).success, true);
});

await test("F4 commit refuses a proven child that exits or is replaced; empty remains valid", async () => {
  for (const mode of ["exit", "replace", "empty"]) {
    const s = await scope(), p = await prepare(s), c = await attach(s, p);
    const t = mode === "empty" ? null : await create(c, "ready");
    const health = { ok: true, startup: await c.request("startup_ready") };
    if (mode === "exit") { process.kill(t.pid, "SIGTERM"); await until(() => !alive(t.pid)); }
    if (mode === "replace") await c.replaceTab({ tabId: t.id, child: child() });
    if (mode === "empty") assert.equal((await p.handle.commit(health)).status, "committed");
    else await assert.rejects(p.handle.commit(health), { code: "RPC_SUPERVISOR_STARTUP_NOT_READY" });
    await p.handle.cancel();
  }
});

await test("F5 accepted preparation with a lost reply expires without harming a concurrent adopter", async () => {
  const claimedScope = await scope(), claimed = await prepare(claimedScope), claimedClient = await attach(claimedScope, claimed);
  const claimedTab = await create(claimedClient, "claimed");
  const entries = [];
  for (const adopted of [false, true]) {
    const s = await scope(), emit = Socket.prototype.emit;
    let dropped = false;
    Socket.prototype.emit = function(type, ...args) {
      if (type === "data" && !dropped && Buffer.isBuffer(args[0]) && args[0].includes(Buffer.from('"readiness"'))) {
        dropped = true; this.destroy(); return false;
      }
      return emit.call(this, type, ...args);
    };
    try { await assert.rejects(prepare(s)); } finally { Socket.prototype.emit = emit; }
    assert.equal(dropped, true);
    const state = await readSupervisorState(s.paths);
    let c, retained;
    if (adopted) {
      c = await discoverStartAttachRpcSupervisor(s.options); clients.push(c);
      await c.request("startup_configure", { roots: [root] });
      retained = await create(c, "adopted");
    } else {
      const retry = await prepare(s);
      assert.equal((await retry.handle.cancel()).status, "cancelled");
    }
    entries.push({ s, state, c, retained });
  }
  const [empty, adopted] = entries;
  await until(async () => !alive(empty.state.pid) && !(await readSupervisorState(empty.s.paths)), 15_000);
  assert.equal((await readSupervisorState(adopted.s.paths)).instanceId, adopted.state.instanceId);
  assert.equal(alive(adopted.retained.pid), true);
  assert.equal((await adopted.c.command(adopted.retained.id, { type: "get_state" }, { timeoutMs: 2000 })).success, true);
  assert.equal((await claimedClient.command(claimedTab.id, { type: "get_state" }, { timeoutMs: 2000 })).success, true);
  assert.equal((await claimed.handle.cancel()).status, "cancelled");
});

after(async () => {
  for (const c of clients) c.close();
  for (const s of scopes) {
    try { const c = await connectRpcSupervisor(s.options); if (c) { await c.shutdown(); c.close(); } } catch { /* retired hosts have no socket */ }
  }
  await until(async () => (await Promise.all(scopes.map(s => readSupervisorState(s.paths)))).every(s => !s));
  await rm(work, { recursive: true, force: true });
});
