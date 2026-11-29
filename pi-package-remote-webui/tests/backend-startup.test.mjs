import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
const outputImport = fileURLToPath(new URL("../lib/detached-output.mjs", import.meta.url));
import { buildWebuiLaunch, startDetachedWebui } from "../lib/webui-process.mjs";

test("compiled OMP launches JavaScript via PATH Node and explicitly chooses its own backend", () => {
  const options = { webuiBin: "/fixture/webui.mjs", execPath: "/fixture/omp", cwd: "/fixture/work", port: 31501, name: "mobile" };
  assert.deepEqual(buildWebuiLaunch({ ...options, agent: "omp" }), {
    command: "node", args: ["--import", outputImport, options.webuiBin, "--host", "127.0.0.1", "--port", "31501", "--cwd", options.cwd, "--agent", "omp", "--pi", options.execPath, "--name", "mobile"],
  });
  const pi = buildWebuiLaunch({ ...options, agent: "pi" });
  assert.equal(pi.command, options.execPath);
  assert.ok(!pi.args.includes("--agent"));
});

function prepared(events = []) {
  return async () => {
    events.push("prepare");
    return {
      environment: () => ({ REMOTE_STARTUP_FIXTURE: "prepared" }),
      commit: async (health) => { assert.equal(health?.ok, true); events.push("commit"); return { status: "committed" }; },
      cancel: async () => { events.push("cancel"); return { status: "cancelled" }; },
    };
  };
}

test("startup retains child ownership through readiness then detaches without termination", async () => {
  let released = false, terminated = false, probes = 0;
  let child;
  await startDetachedWebui({ command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"],
    port: 31501, pollMs: 10, timeoutMs: 1000, prepareStartup: prepared(),
    controller: { probeHealth: async () => { probes++; assert.equal(released, false); return { online: probes >= 3, data: { ok: true } }; } },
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
    await assert.rejects(startDetachedWebui({ command, args, port: 31501, timeoutMs: 150, pollMs: 10, prepareStartup: prepared(),
      controller: { probeHealth: async () => { if (scenario === "mismatch") throw new Error("backend mismatch"); return { online: false }; } },
      releaseChild: () => { released = true; }, terminateChild: (child) => { terminated = true; child.kill(); },
    }), scenario === "exit" ? /7.*\nOutput:\ndeliberate fixture failure/s : scenario === "mismatch" ? /backend mismatch/ : scenario === "missing-node" ? /Node.js on PATH/ : /Timed out/);
    assert.equal(terminated, true); assert.equal(released, false); assert.ok(Date.now() - start < 2000);
  });
}

for (const outcome of ["foreign-health", "adopted", "cancelled", "commit-error", "cleanup-error"]) {
  test(`startup ${outcome} cancels its receipt and never detaches`, async () => {
    const events = [];
    let pid;
    await assert.rejects(startDetachedWebui({ command: process.execPath,
      args: ["-e", "setInterval(()=>{},1000)"], port: 31501, timeoutMs: 1000,
      controller: { probeHealth: async () => ({ online: true, data: { ok: true, startup: { id: "other" } } }) },
      prepareStartup: async () => ({
        environment: () => ({}),
        commit: async (health) => {
          events.push("commit");
          assert.equal(health.startup.id, "other");
          if (outcome === "foreign-health") throw new Error("Health does not identify this ready startup");
          if (["commit-error", "cleanup-error"].includes(outcome)) throw new Error("commit refused");
          return { status: outcome };
        },
        cancel: async () => { events.push("cancel"); if (outcome === "cleanup-error") throw new Error("cancel transport failed"); },
      }),
      releaseChild: () => { throw new Error("must never release"); },
      terminateChild: (child) => { pid = child.pid; events.push("terminate"); child.kill(); },
    }), outcome === "cleanup-error" ? /commit refused.*Startup cleanup failed: cancel transport failed/s : /not detached|commit refused|does not identify/);
    assert.deepEqual(events.slice(0, 1), ["commit"]);
    assert.ok(events.includes("cancel") && events.includes("terminate"));
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  });
}

test("prepared environment reaches HTTP and matching readiness commits before detach", async () => {
  const events = [];
  let child;
  await startDetachedWebui({ command: process.execPath,
    args: ["-e", "if(process.env.REMOTE_STARTUP_FIXTURE!=='prepared')process.exit(9);setInterval(()=>{},1000)"],
    port: 31501, pollMs: 10, timeoutMs: 1000, prepareStartup: prepared(events),
    controller: { probeHealth: async () => ({ online: true, data: { ok: true } }) },
    releaseChild: (value) => { child = value; events.push("release"); }, terminateChild: value => value.kill(),
  });
  try { assert.deepEqual(events, ["prepare", "commit", "release"]); }
  finally { child.kill(); }
});

test("cancellation while waiting cleans prepared startup and awaits HTTP exit", async () => {
  const events = [], abort = new AbortController();
  let pid;
  const timer = setTimeout(() => abort.abort(), 80);
  try {
    await assert.rejects(startDetachedWebui({ command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"],
      port: 31501, timeoutMs: 1000, pollMs: 10, signal: abort.signal, prepareStartup: prepared(events),
      controller: { probeHealth: async () => ({ online: false }) },
      releaseChild: () => { throw new Error("must not release"); },
      terminateChild: value => { pid = value.pid; value.kill(); },
    }), /startup cancelled/);
    assert.deepEqual(events, ["prepare", "cancel"]);
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  } finally { clearTimeout(timer); }
});


test("detached HTTP logging survives closure of the startup helper's diagnostic pipes", async () => {
  let child;
  await startDetachedWebui({ command: process.execPath,
    args: ["--import", outputImport, "-e", "setInterval(()=>{console.log('after detach');console.error('after detach')},20)"],
    port: 31501, timeoutMs: 1000, prepareStartup: prepared(),
    controller: { probeHealth: async () => ({ online: true, data: { ok: true } }) },
    releaseChild: value => { child = value; value.stdout.destroy(); value.stderr.destroy(); },
    terminateChild: value => value.kill(),
  });
  try {
    await sleep(200);
    assert.equal(child.exitCode, null);
    assert.equal(child.signalCode, null);
    assert.equal(child.kill(0), true);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit"); child.kill(); await exited;
    }
  }
});

for (const permanent of [false, true]) {
  test(`rejected startup cancellation ${permanent ? "retains both errors after one retry" : "retries the same receipt before returning"}`, async () => {
    const events = [];
    const prepare = prepared(events);
    let cancelCalls = 0;
    let pid;
    const startupError = new Error("startup readiness fixture failed");
    await assert.rejects(startDetachedWebui({ command: process.execPath,
      args: ["-e", "setInterval(()=>{},1000)"], port: 31501, timeoutMs: 1000,
      controller: { probeHealth: async () => { throw startupError; } },
      prepareStartup: async () => {
        const handle = await prepare();
        const cancel = handle.cancel;
        handle.cancel = async () => {
          cancelCalls++;
          if (cancelCalls === 1) throw new Error("first cleanup fixture rejection");
          if (permanent) throw new Error("second cleanup fixture rejection");
          return cancel();
        };
        return handle;
      },
      releaseChild: () => assert.fail("failed startup must retain ownership"),
      terminateChild: child => { pid = child.pid; child.kill(); },
    }), error => {
      assert.match(error.message, /startup readiness fixture failed/);
      if (permanent) assert.match(error.message, /Startup cleanup failed: first cleanup fixture rejection; cancellation retry failed: second cleanup fixture rejection/);
      else assert.doesNotMatch(error.message, /Startup cleanup failed/);
      return true;
    });
    assert.equal(cancelCalls, 2, "exactly two calls on the same prepared handle");
    assert.equal(events.filter(event => event === "prepare").length, 1);
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  });
}
