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


for (const agent of ["pi", "omp"]) for (const approve of [false, true]) {
  for (const replacement of ["same", "opposite", "unknown", "not-ready", "offline"]) {
    test(`${agent} PIN ${approve ? "approval" : "decline"} revalidates ${replacement} backend after awaited consent`, async () => {
      const calls = [];
      let consentReturned = false, opened = false, enabled = false;
      const network = () => ({ open: opened, networkUrls: opened ? ["http://192.0.2.1:31501/"] : [], auth: { enabled } });
      const controller = new RemoteWebuiController({ expectedAgent: agent, fetchImpl: async (url, init) => {
        const path = new URL(url).pathname;
        calls.push([init.method || "GET", path, consentReturned]);
        if (path === "/api/health") {
          if (consentReturned && replacement === "offline") return Response.json({ ok: false }, { status: 503 });
          const received = !consentReturned || replacement === "same" || replacement === "not-ready" ? agent
            : replacement === "unknown" ? undefined : agent === "pi" ? "omp" : "pi";
          const ready = !(consentReturned && replacement === "not-ready");
          return Response.json({ ok: ready, webuiVersion: "0.11.5", agent: received }, { status: ready ? 200 : 503 });
        }
        if (init.method === "POST") {
          assert.equal(consentReturned, true);
          if (path === "/api/network/open") opened = true;
          if (path === "/api/remote-auth/settings") enabled = JSON.parse(init.body).enabled;
        }
        return Response.json({ ok: true, data: network() });
      } });
      const result = openRemoteWebui({ port: 31501 }, { controller, prepareNetwork: async state => {
        await new Promise(resolve => setImmediate(resolve));
        consentReturned = true;
        if (approve) await controller.setRemoteAuth(31501, true);
        return approve ? network() : state;
      } });
      if (replacement === "same") {
        assert.equal((await result).url, "http://192.0.2.1:31501/");
        assert.equal(opened, true); assert.equal(enabled, approve);
        const writes = calls.filter(([method]) => method === "POST");
        assert.deepEqual(writes.map(([, path]) => path), approve ? ["/api/remote-auth/settings", "/api/network/open"] : ["/api/network/open"]);
        for (let i = 0; i < calls.length; i++) if (calls[i][0] === "POST") {
          assert.deepEqual(calls[i - 1], ["GET", "/api/health", true]);
        }
      } else {
        await assert.rejects(result, replacement === "opposite" || replacement === "unknown" ? /backend mismatch/ : /not running/);
        assert.equal(opened, false); assert.equal(enabled, false);
        assert.ok(!calls.some(([method]) => method === "POST"));
        assert.deepEqual(calls.at(-1), ["GET", "/api/health", true]);
      }
    });
  }
}
