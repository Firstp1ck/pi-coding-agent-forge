import test from "node:test";
import assert from "node:assert/strict";
import { RemoteWebuiController, openRemoteWebui, closeRemoteWebui } from "../lib/remote-core.mjs";

for (const ready of [true, false]) for (const agent of ["omp", "pi"]) for (const received of [agent === "pi" ? "omp" : "pi", undefined]) {
  test(`${agent} refuses ${received || "unidentified"} backend before open/status/close/auth effects (ready=${ready})`, async () => {
    const calls = [];
    const controller = new RemoteWebuiController({ expectedAgent: agent, fetchImpl: async (url, init) => {
      calls.push([url, init.method || "GET"]);
      return new Response(JSON.stringify({ ok: ready, webuiVersion: "0.11.5", agent: received }), { status: ready ? 200 : 503 });
    } });
    for (const action of [() => openRemoteWebui({ port: 31501 }, { controller, startWebui: () => { throw new Error("must not start"); } }),
      () => controller.status(31501), () => closeRemoteWebui({ port: 31501 }, { controller }), () => controller.setRemoteAuth(31501, true)]) {
      await assert.rejects(action, /backend mismatch/);
    }
    assert.equal(calls.length, 4);
    assert.ok(calls.every(([url, method]) => url.endsWith("/api/health") && method === "GET"));
  });
}

