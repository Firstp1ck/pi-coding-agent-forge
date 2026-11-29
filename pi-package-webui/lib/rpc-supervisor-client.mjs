import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import {
  RPC_SUPERVISOR_PROTOCOL,
  RpcSupervisorProtocolError,
  assertProtocolCompatible,
  encodeFrame,
  frameReader,
  newRequestId,
  protocolCurrent,
} from "./rpc-supervisor-protocol.mjs";
import {
  acquireStartupLock,
  defaultAgentDir,
  readSupervisorState,
  removeSupervisorState,
  sanitizedSupervisorEnvironment,
  supervisorPaths,
  supervisorPidIsAlive,
  waitForSupervisorState,
} from "./rpc-supervisor-state.mjs";

const DEFAULT_CONNECT_TIMEOUT_MS = 2_500;
const DEFAULT_ATTACH_TIMEOUT_MS = 2_500;
const DEFAULT_STARTUP_TIMEOUT_MS = 8_000;
const supervisorScript = fileURLToPath(new URL("../bin/pi-webui-rpc-supervisor.mjs", import.meta.url));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  return { promise, resolve, reject };
}

function replacementConnectionError(error) {
  return error?.code === "ECONNREFUSED" || error?.code === "ENOENT";
}

function disconnectedError(message) {
  return Object.assign(new Error(message), { code: "RPC_SUPERVISOR_DISCONNECTED" });
}

function transientConnectionError(error) {
  return error?.code === "EPIPE" || error?.code === "ECONNRESET";
}

function liveStateError(state) {
  return Object.assign(new Error(`Refusing to replace RPC supervisor ${state.pid}: its recorded PID is still alive`), {
    code: "RPC_SUPERVISOR_LIVE_STATE",
  });
}

function supervisorRestartRequiredError(state, operation) {
  const version = state?.version;
  const remote = Number.isInteger(version?.major) && Number.isInteger(version?.minor) ? `${version.major}.${version.minor}` : "unknown";
  return Object.assign(new Error(`The detached RPC supervisor protocol ${remote} is older than this WebUI build and cannot ${operation}. Fully shut down Pi WebUI (not Restart), then start it again.`), {
    code: "RPC_SUPERVISOR_RESTART_REQUIRED",
  });
}

function openSocket(socketPath, timeoutMs = DEFAULT_CONNECT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketPath);
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`Timed out connecting to RPC supervisor after ${timeoutMs}ms`));
    }, timeoutMs);
    socket.once("connect", () => { clearTimeout(timer); resolve(socket); });
    socket.once("error", (error) => { clearTimeout(timer); reject(error); });
  });
}

export class RpcSupervisorClient {
  constructor({ socket, state, controllerId = randomUUID(), cursor, paths, attachTimeoutMs = DEFAULT_ATTACH_TIMEOUT_MS, startup, instanceId }) {
    this.startup = startup;
    this.instanceId = instanceId;
    this.socket = socket;
    this.state = state;
    this.paths = paths;
    this.controllerId = controllerId;
    this.cursor = cursor;
    this.attachTimeoutMs = attachTimeoutMs;
    this.connected = true;
    this.attached = false;
    this.pending = new Map();
    this.events = new Set();
    this.startupEvents = [];
    this.startupBuffering = true;
    this.snapshot = null;
    this.attachTimer = null;
    this.attachDeferred = deferred();
    this.attachDeferred.promise.catch(() => {});
    this.#listen();
  }

  #listen() {
    const consume = frameReader((frame) => this.#receive(frame), (error) => this.#fail(error));
    this.socket.on("data", consume);
    this.socket.on("error", (error) => this.#fail(error));
    this.socket.on("close", () => this.#fail(disconnectedError("RPC supervisor connection closed")));
  }

  #dispatchEvent(frame) {
    for (const listener of this.events) {
      try { listener(frame); } catch { /* listeners are server-owned */ }
    }
  }

  #receive(frame) {
    if (frame.type === "attached") {
      try { assertProtocolCompatible(frame.version); } catch (error) { this.#fail(error); return; }
      if (this.attachTimer) clearTimeout(this.attachTimer);
      this.attachTimer = null;
      this.attached = true;
      this.snapshot = frame;
      this.attachDeferred.resolve(frame);
      return;
    }
    if (frame.type === "result" && typeof frame.requestId === "string") {
      const pending = this.pending.get(frame.requestId);
      if (!pending) return;
      this.pending.delete(frame.requestId);
      if (frame.ok === false) pending.reject(Object.assign(new Error(frame.error || "Supervisor operation failed"), { code: frame.code }));
      else pending.resolve(frame.data);
      return;
    }
    // Authentication, version, and other attach failures are intentionally
    // untagged because no requestId exists before attachment completes.
    if (!this.attached && frame.type === "result" && frame.ok === false) {
      this.#fail(Object.assign(new Error(frame.error || "RPC supervisor attach failed"), { code: frame.code || "RPC_SUPERVISOR_ATTACH" }));
      return;
    }
    if (frame.type === "event") {
      this.cursor = { epoch: frame.epoch, seq: frame.seq };
      if (this.startupBuffering) this.startupEvents.push(frame);
      else this.#dispatchEvent(frame);
      return;
    }
    if (frame.type === "fenced") this.#fail(Object.assign(new Error("RPC supervisor controller was fenced by a newer server"), { code: "RPC_SUPERVISOR_FENCED" }));
  }

  #fail(error) {
    if (!this.connected) return;
    this.connected = false;
    this.attached = false;
    if (this.attachTimer) clearTimeout(this.attachTimer);
    this.attachTimer = null;
    this.attachDeferred.reject(error);
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    if (!this.socket.destroyed) this.socket.destroy();
  }

  #write(frame) {
    if (!this.connected || this.socket.destroyed) throw disconnectedError("RPC supervisor is not connected");
    this.socket.write(encodeFrame(frame));
  }

  async attach() {
    if (!this.attachTimer) {
      this.attachTimer = setTimeout(() => {
        this.#fail(Object.assign(new Error(`Timed out attaching to RPC supervisor after ${this.attachTimeoutMs}ms`), { code: "RPC_SUPERVISOR_ATTACH_TIMEOUT" }));
      }, this.attachTimeoutMs);
      this.attachTimer.unref?.();
    }
    try {
      this.#write({
        type: "attach",
        version: RPC_SUPERVISOR_PROTOCOL,
        scopeId: this.state.scopeId,
        token: this.state.token,
        controllerId: this.controllerId,
        ...(this.startup ? { startup: this.startup, instanceId: this.instanceId } : {}),
        ...(this.cursor ? { cursor: this.cursor } : {}),
      });
    } catch (error) {
      this.#fail(error);
    }
    return this.attachDeferred.promise;
  }

  onEvent(listener) {
    this.events.add(listener);
    return () => this.events.delete(listener);
  }

  /**
   * Deliver live events received after `attached` only after the caller has
   * hydrated snapshot/replay state. This preserves ordering without dropping
   * events for tabs whose listener did not exist during attachment.
   */
  drainStartupEvents() {
    const events = this.startupEvents;
    this.startupEvents = [];
    this.startupBuffering = false;
    for (const event of events) this.#dispatchEvent(event);
    return events;
  }

  isConnected() { return this.connected && this.attached; }
  isCurrentVersion() { return protocolCurrent(this.state.version); }

  request(type, payload = {}, { requestId = newRequestId() } = {}) {
    if (!this.attached) return Promise.reject(disconnectedError("RPC supervisor client is not attached"));
    if (this.pending.has(requestId)) return this.pending.get(requestId).promise;
    const result = deferred();
    this.pending.set(requestId, result);
    try {
      this.#write({ type, requestId, ...payload });
    } catch (error) {
      this.pending.delete(requestId);
      result.reject(error);
    }
    return result.promise;
  }

  createTab({ tabId, metadata, child }, options) {
    if (!this.isCurrentVersion()) return Promise.reject(supervisorRestartRequiredError(this.state, "create a Pi tab"));
    return this.request("create", { tabId, metadata, child }, options);
  }
  updateTab(tabId, metadata, options) { return this.request("update", { tabId, metadata }, options); }
  replaceTab({ tabId, metadata, child }, options) {
    if (!this.isCurrentVersion()) return Promise.reject(supervisorRestartRequiredError(this.state, "replace a Pi tab"));
    return this.request("replace", { tabId, metadata, child }, options);
  }
  replaceTabUnderUpdate({ tabId, metadata, child, restart }, options) {
    if (!this.isCurrentVersion()) return Promise.reject(supervisorRestartRequiredError(this.state, "restart a Pi tab after an update"));
    return this.request("replace_update", { tabId, metadata, child, restart }, options);
  }
  closeTab(tabId, options) { return this.request("close", { tabId }, options); }
  command(tabId, command, { requestId = newRequestId(), timeoutMs } = {}) {
    return this.request("command", { tabId, command, ...(timeoutMs ? { timeoutMs } : {}) }, { requestId });
  }
  // Resolves when the supervisor has written the raw object to Pi stdin; it
  // deliberately never waits for a Pi response frame.
  write(tabId, command, { requestId = newRequestId() } = {}) {
    return this.request("write", { tabId, command }, { requestId });
  }
  ack(cursor = this.cursor, options) { return this.request("ack", { cursor }, options); }
  prepareHandoff(options) { return this.request("prepare_handoff", {}, options); }
  detach(options) { return this.request("detach", {}, options); }
  shutdown(options) { return this.request("shutdown", {}, options); }

  close() {
    if (!this.connected) return;
    this.socket.end();
    this.socket.destroy();
    this.#fail(disconnectedError("RPC supervisor client closed"));
  }
}

export async function connectRpcSupervisor({ agentDir = defaultAgentDir(), port, controllerId, cursor, connectTimeoutMs = DEFAULT_CONNECT_TIMEOUT_MS, runtimeDir, startup, instanceId } = {}) {
  const paths = await supervisorPaths({ agentDir, port, runtimeDir });
  const state = await readSupervisorState(paths);
  if (!state) return null;
  assertProtocolCompatible(state.version);
  if (startup) {
    assertStartupSupport(state);
    if (state.instanceId !== instanceId) throw startupError("RPC_SUPERVISOR_STARTUP_STALE", "Startup supervisor incarnation changed");
  }
  const socket = await openSocket(state.socketPath, connectTimeoutMs);
  const client = new RpcSupervisorClient({ socket, state, controllerId, cursor, paths, startup, instanceId });
  await client.attach();
  return client;
}

async function startSupervisor({ agentDir, port, runtimeDir, startupTimeoutMs, environment, script, bootstrapToken }) {
  const paths = await supervisorPaths({ agentDir, port, runtimeDir });
  const release = await acquireStartupLock(paths);
  if (!release) return false;
  try {
    // A reset or a stale pathname is not proof that its recorded owner died.
    // Under the exclusive lock, replace only a descriptor whose PID is known
    // dead; a live owner must be repaired rather than split into two hosts.
    const already = await readSupervisorState(paths);
    if (already) {
      if (supervisorPidIsAlive(already.pid)) throw liveStateError(already);
      const removed = await removeSupervisorState(paths, { removeSocket: true, instanceId: already.instanceId });
      if (!removed) throw new Error("RPC supervisor state changed while replacing a confirmed-dead owner");
    }
    const child = spawn(process.execPath, [script || supervisorScript, "--agent-dir", agentDir, "--port", String(port), ...(runtimeDir ? ["--runtime-dir", runtimeDir] : [])], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...sanitizedSupervisorEnvironment(environment || process.env), ...(bootstrapToken ? {
        PI_WEBUI_STARTUP_BOOTSTRAP_TOKEN: bootstrapToken, PI_CODING_AGENT_DIR: path.resolve(agentDir),
      } : {}) },
    });
    child.unref();
    const state = await waitForSupervisorState(paths, { timeoutMs: startupTimeoutMs });
    if (!state) throw new Error(`RPC supervisor did not publish state within ${startupTimeoutMs}ms`);
    assertProtocolCompatible(state.version);
    return true;
  } finally {
    await release();
  }
}

/** Discover, attach, or atomically launch a detached owner for one agent-dir/port scope. */
export async function discoverStartAttachRpcSupervisor(options = {}) {
  const settings = {
    agentDir: options.agentDir || defaultAgentDir(),
    port: Number(options.port),
    runtimeDir: options.runtimeDir,
    controllerId: options.controllerId || randomUUID(),
    cursor: options.cursor,
    connectTimeoutMs: options.connectTimeoutMs || DEFAULT_CONNECT_TIMEOUT_MS,
    startupTimeoutMs: options.startupTimeoutMs || DEFAULT_STARTUP_TIMEOUT_MS,
  };
  try {
    const existing = await connectRpcSupervisor(settings);
    if (existing) return existing;
  } catch (error) {
    // A live pipe reset is ambiguous. Starting another detached owner could
    // duplicate a command or strand the original Pi child, so fail closed.
    if (transientConnectionError(error) || !replacementConnectionError(error)) throw error;
  }
  await startSupervisor({ ...settings, environment: options.environment, script: options.supervisorScript });
  const deadline = Date.now() + settings.startupTimeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const client = await connectRpcSupervisor(settings);
      if (client) return client;
    } catch (error) {
      lastError = error;
      if (transientConnectionError(error) || !replacementConnectionError(error)) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw lastError || new Error("RPC supervisor state was not available after startup");
}


export const WEBUI_STARTUP_CLEANUP_TIMEOUT_MS = 10_000;

function startupError(code, message) { return Object.assign(new Error(message), { code }); }
function assertStartupSupport(state) {
  if (state?.version?.major !== 1 || state.startupOwnership !== 1) {
    throw startupError("RPC_SUPERVISOR_STARTUP_UNSUPPORTED", "This retained supervisor does not support startup ownership. Stop it explicitly before using managed startup.");
  }
}

// A management connection never attaches, subscribes, or fences a controller.
async function startupManagement(state, payload, timeoutMs = WEBUI_STARTUP_CLEANUP_TIMEOUT_MS) {
  assertStartupSupport(state);
  const socket = await openSocket(state.socketPath, Math.min(timeoutMs, DEFAULT_CONNECT_TIMEOUT_MS));
  return new Promise((resolve, reject) => {
    const requestId = newRequestId();
    const finish = (error, data) => { clearTimeout(timer); socket.destroy(); error ? reject(error) : resolve(data); };
    const timer = setTimeout(() => finish(startupError("RPC_SUPERVISOR_STARTUP_TIMEOUT", "Startup management deadline exceeded; cleanup is unconfirmed")), timeoutMs);
    socket.on("error", (error) => finish(error));
    socket.on("close", () => finish(disconnectedError("Startup management connection closed before its receipt")));
    socket.on("data", frameReader((frame) => {
      if (frame.type !== "result" || frame.requestId !== requestId) return;
      if (frame.ok === false) finish(startupError(frame.code, frame.error));
      else finish(null, frame.data);
    }, (error) => finish(error)));
    socket.write(encodeFrame({ type: "startup_manage", requestId, version: RPC_SUPERVISOR_PROTOCOL,
      scopeId: state.scopeId, instanceId: state.instanceId, token: state.token, ...payload }));
  });
}

/** Prepare before spawning HTTP. The returned closure is a private cancellation capability. */
export async function prepareWebuiStartup(options = {}) {
  const settings = { ...options, agentDir: options.agentDir || defaultAgentDir(), port: Number(options.port),
    startupTimeoutMs: options.startupTimeoutMs || DEFAULT_STARTUP_TIMEOUT_MS };
  const paths = await supervisorPaths(settings);
  const bootstrapToken = randomBytes(32).toString("base64url");
  let state = await readSupervisorState(paths);
  if (!state || !supervisorPidIsAlive(state.pid)) {
    await startSupervisor({ ...settings, bootstrapToken, script: options.supervisorScript });
    state = await waitForSupervisorState(paths, { timeoutMs: settings.startupTimeoutMs });
  }
  assertStartupSupport(state);
  const receipt = await startupManagement(state, { action: "prepare", bootstrapToken });
  const startup = { id: receipt.id, secret: receipt.secret };
  let terminalResult;
  let cancellation;
  return Object.freeze({
    id: receipt.id,
    environment() {
      return { PI_WEBUI_STARTUP: JSON.stringify({ startup, readiness: receipt.readiness, instanceId: state.instanceId,
        scopeId: state.scopeId, agentDir: settings.agentDir, port: settings.port, runtimeDir: settings.runtimeDir }) };
    },
    async commit(health) {
      if (terminalResult) return terminalResult;
      if (health?.ok !== true || health?.startup?.id !== receipt.id || health.startup.readiness !== receipt.readiness) {
        throw startupError("RPC_SUPERVISOR_STARTUP_NOT_READY", "Health does not identify this ready startup");
      }
      const result = await startupManagement(state, { action: "commit", startup, readiness: receipt.readiness });
      if (["committed", "adopted", "cancelled"].includes(result.status)) terminalResult = result;
      return result;
    },
    async cancel() {
      if (terminalResult) return terminalResult;
      if (!cancellation) cancellation = startupManagement(state, { action: "cancel", startup }).then((result) => {
        if (["committed", "adopted", "cancelled"].includes(result.status)) terminalResult = result;
        return result;
      }).finally(() => { cancellation = null; });
      return cancellation;
    },
  });
}

/** Consume the private launch envelope once, before any children inherit the environment. */
export function consumeWebuiStartupEnvironment(environment = process.env) {
  const encoded = environment.PI_WEBUI_STARTUP;
  delete environment.PI_WEBUI_STARTUP;
  if (encoded === undefined) return null;
  try {
    if (encoded.length > 16_384) throw new Error();
    const value = JSON.parse(encoded);
    if (!value?.startup?.id || !value.startup.secret || !value.instanceId || !value.scopeId || !value.readiness) throw new Error();
    return value;
  } catch { throw startupError("RPC_SUPERVISOR_STARTUP_INVALID", "Invalid private WebUI startup envelope"); }
}

/** Attach only to the prepared incarnation; never discover/start a replacement. */
export async function attachWebuiStartup(envelope, { agentDir, port, cursor } = {}) {
  const paths = await supervisorPaths({ agentDir, port, runtimeDir: envelope.runtimeDir });
  if (paths.scopeId !== envelope.scopeId) throw startupError("RPC_SUPERVISOR_STARTUP_FOREIGN", "Startup belongs to a different WebUI scope");
  const client = await connectRpcSupervisor({ agentDir, port, cursor, runtimeDir: envelope.runtimeDir,
    startup: envelope.startup, instanceId: envelope.instanceId });
  if (!client) throw startupError("RPC_SUPERVISOR_STARTUP_STALE", "Prepared supervisor is no longer available");
  return client;
}
