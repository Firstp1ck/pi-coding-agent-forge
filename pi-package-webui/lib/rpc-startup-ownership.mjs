import { randomUUID } from "node:crypto";
import { constantTimeTokenEqual } from "./rpc-supervisor-protocol.mjs";
import { newSupervisorToken } from "./rpc-supervisor-state.mjs";

export const STARTUP_RECORD_LIMIT = 128;
export const STARTUP_CANCEL_WORK_TIMEOUT_MS = 8_000;
export const STARTUP_PREPARATION_LEASE_MS = 12_000;
const terminal = (record) => ["committed", "adopted", "cancelled"].includes(record.status);
const failure = (code, message) => Object.assign(new Error(message), { code });

/** Volatile receipts belong to this host incarnation, never to session metadata. */
export class StartupOwnership {
  constructor(host, bootstrapToken) {
    this.host = host;
    this.bootstrapToken = bootstrapToken;
    this.needsAdmission = !!bootstrapToken;
    this.records = new Map();
    this.retiring = false;
  }

  prepare(bootstrapToken) {
    if (this.retiring || this.host.closing) throw failure("RPC_SUPERVISOR_STARTUP_CLOSING", "Startup supervisor is retiring");
    for (const [id, record] of this.records) {
      if (this.records.size < STARTUP_RECORD_LIMIT) break;
      if (terminal(record)) this.records.delete(id);
    }
    if (this.records.size >= STARTUP_RECORD_LIMIT) throw failure("RPC_SUPERVISOR_STARTUP_CAPACITY", "Outstanding startup receipt limit reached");
    const ownsSupervisor = !!this.bootstrapToken && constantTimeTokenEqual(bootstrapToken, this.bootstrapToken);
    if (ownsSupervisor) this.bootstrapToken = null;
    const record = { id: randomUUID(), secret: newSupervisorToken(), readiness: randomUUID(), status: "pending",
      ownsSupervisor, attached: false, ready: false, work: new Set(), cancellation: null };
    this.records.set(record.id, record);
    // No resource can belong to an unattached receipt. Bound its keepalive if
    // the prepare response (the only copy of its capability) is lost.
    record.lease = setTimeout(() => {
      if (record.status !== "pending" || record.attached) return;
      record.status = "cancelled";
      record.ownsSupervisor = false;
      this.host.scheduleIdleExit();
    }, STARTUP_PREPARATION_LEASE_MS);
    record.lease.unref?.();
    this.host.cancelIdleExit();
    return { id: record.id, secret: record.secret, readiness: record.readiness };
  }

  authenticate(startup) {
    const record = this.records.get(startup?.id);
    if (!record || !constantTimeTokenEqual(startup?.secret, record.secret)) {
      throw failure("RPC_SUPERVISOR_STARTUP_AUTH", "Unknown or unauthenticated startup receipt");
    }
    return record;
  }

  assertResource(record) {
    if (record && !["pending", "committed", "adopted"].includes(record.status)) throw failure("RPC_SUPERVISOR_STARTUP_SETTLED", "Startup no longer admits resource work");
    if (this.retiring || this.host.closing) throw failure("RPC_SUPERVISOR_STARTUP_CLOSING", "Startup supervisor is retiring");
  }

  attach(startup) {
    const record = startup ? this.authenticate(startup) : null;
    this.assertResource(record);
    if (record && record.status !== "pending") throw failure("RPC_SUPERVISOR_STARTUP_SETTLED", "Startup attachment receipt is settled");
    if (record?.attached) throw failure("RPC_SUPERVISOR_STARTUP_REPLAY", "Startup controller already attached");
    // Synchronous linearization point: cancellation marks its receipts before
    // awaiting anything, and adoption only releases still-pending receipts.
    this.bootstrapToken = null;
    for (const other of this.records.values()) {
      if (other === record || other.status !== "pending") continue;
      other.ownsSupervisor = false;
      if (!other.attached) continue;
      other.status = "adopted";
      for (const tab of this.host.tabs.values()) if (tab.startupOwner === other) tab.startupOwner = null;
    }
    if (record) { record.attached = true; clearTimeout(record.lease); }
    return record;
  }

  commit(record, readiness) {
    if (record.status === "committed") return { status: "committed" };
    if (record.status !== "pending") return { status: record.status };
    if (!record.ready || readiness !== record.readiness) throw failure("RPC_SUPERVISOR_STARTUP_NOT_READY", "Startup has not reported matching readiness");
    this.host.assertStartupReady(record);
    record.status = "committed";
    record.ownsSupervisor = false;
    for (const tab of this.host.tabs.values()) if (tab.startupOwner === record) tab.startupOwner = null;
    return { status: "committed" };
  }

  track(record, promise) {
    if (!record) return promise;
    record.work.add(promise);
    promise.then(() => record.work.delete(promise), () => record.work.delete(promise));
    return promise;
  }

  cancel(record) {
    if (terminal(record)) return Promise.resolve({ status: record.status, ...(record.status === "cancelled" && record.ownsSupervisor && this.retiring ? { supervisorRetiring: true } : {}) });
    if (record.cancellation) return record.cancellation;
    record.status = "cancelling";
    clearTimeout(record.lease);
    const host = this.host;
    const canRetire = record.ownsSupervisor &&
      ![...this.records.values()].some((other) => other !== record && !terminal(other)) &&
      ![...host.tabs.values()].some((tab) => tab.startupOwner !== record) &&
      (!host.controller || host.controller.client.startup === record);
    if (canRetire) this.retiring = true;
    // Capture before awaiting: newly received work is refused by assertPending.
    // Pending filesystem operations recheck before spawn, even if this wait
    // times out. A failed cancellation keeps its receipt for an explicit retry.
    const cleanup = async () => {
      await Promise.allSettled([...record.work]);
      const owned = [...host.tabs.values()].filter((tab) => tab.startupOwner === record);
      const results = await Promise.allSettled(owned.map(async (tab) => {
        await host.stopChild(tab, "startup cancellation");
        if (host.tabs.get(tab.id) === tab) host.tabs.delete(tab.id);
      }));
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length) throw failure("RPC_SUPERVISOR_STARTUP_CLEANUP_FAILED", `${failures.length} provisional child cleanup operation(s) failed`);
      await host.persist("startup cancellation");
      return { status: "cancelled", supervisorRetiring: this.retiring };
    };
    let timer;
    record.cancellation = Promise.race([cleanup(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(failure("RPC_SUPERVISOR_STARTUP_CLEANUP_TIMEOUT", "Provisional cleanup exceeded its 8000ms budget; completion is unconfirmed")), STARTUP_CANCEL_WORK_TIMEOUT_MS);
    })]).then((result) => { record.status = "cancelled"; return result; }).finally(() => {
      clearTimeout(timer);
      record.cancellation = null;
      host.scheduleIdleExit();
    });
    return record.cancellation;
  }

  keepsAlive() {
    // A preparer can time out before claiming its bootstrap token.
    return [...this.records.values()].some((record) => !terminal(record));
  }
}
