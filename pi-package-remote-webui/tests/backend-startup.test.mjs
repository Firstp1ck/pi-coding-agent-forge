import test from "node:test";
import assert from "node:assert/strict";
import { buildWebuiLaunch, startDetachedWebui } from "../lib/webui-process.mjs";

test("compiled OMP launches JavaScript via PATH Node and explicitly chooses its own backend", () => {
  const options = { webuiBin: "/fixture/webui.mjs", execPath: "/fixture/omp", cwd: "/fixture/work", port: 31501, name: "mobile" };
  assert.deepEqual(buildWebuiLaunch({ ...options, agent: "omp" }), {
    command: "node", args: [options.webuiBin, "--host", "127.0.0.1", "--port", "31501", "--cwd", options.cwd, "--agent", "omp", "--pi", options.execPath, "--name", "mobile"],
  });
  const pi = buildWebuiLaunch({ ...options, agent: "pi" });
  assert.equal(pi.command, options.execPath);
  assert.ok(!pi.args.includes("--agent"));
});

test("startup retains child ownership through readiness then detaches without termination", async () => {
  let released = false, terminated = false, probes = 0;
  let child;
  await startDetachedWebui({ command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"],
    port: 31501, pollMs: 10, timeoutMs: 1000,
    controller: { probeHealth: async () => { probes++; assert.equal(released, false); return { online: probes >= 3 }; } },
    releaseChild: (value) => { released = true; child = value; }, terminateChild: (value) => { terminated = true; value.kill(); },
  });
  try { assert.equal(released, true); assert.equal(terminated, false); assert.equal(child.exitCode, null); }
  finally { child.kill(); }
});

for (const scenario of ["exit", "timeout", "mismatch", "missing-node"]) {
  test(`startup ${scenario} is bounded, diagnosed and cleans owned child`, async () => {
    let terminated = false, released = false;
    const command = scenario === "missing-node" ? "/nonexistent/remote-node" : process.execPath;
    const args = ["-e", scenario === "exit" ? "console.error('deliberate fixture failure');process.exit(7)" : "setInterval(()=>{},1000)"];
    const start = Date.now();
    await assert.rejects(startDetachedWebui({ command, args, port: 31501, timeoutMs: 150, pollMs: 10,
      controller: { probeHealth: async () => { if (scenario === "mismatch") throw new Error("backend mismatch"); return { online: false }; } },
      releaseChild: () => { released = true; }, terminateChild: (child) => { terminated = true; child.kill(); },
    }), scenario === "exit" ? /7.*\nOutput:\ndeliberate fixture failure/s : scenario === "mismatch" ? /backend mismatch/ : scenario === "missing-node" ? /Node.js on PATH/ : /Timed out/);
    assert.equal(terminated, true); assert.equal(released, false); assert.ok(Date.now() - start < 2000);
  });
}
