// Opt-in real launcher check. Run inside the loopback-only host namespace.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { terminateChildProcess } from "@firstpick/pi-utils/process";
import { RemoteWebuiController } from "../lib/remote-core.mjs";
import { buildWebuiLaunch, startDetachedWebui } from "../lib/webui-process.mjs";

const [agent, webuiBin, execPath, cwd, output] = process.argv.slice(2);
assert.ok(["pi", "omp"].includes(agent) && output, "agent webuiBin execPath cwd output are required");
const requests = [];
const server = createServer((req, res) => {
  assert.ok(requests.length < 200);
  requests.push([req.method, req.url]);
  res.writeHead(404, { "content-type": "application/json" });
  res.end('{"ok":false}');
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const port = server.address().port;
const actual = new RemoteWebuiController({ expectedAgent: agent });
let probes = 0, ready = 0, released = false, child, failure, elapsedMs;
const started = performance.now();
try {
  await assert.rejects(startDetachedWebui({
    ...buildWebuiLaunch({ agent, webuiBin, execPath, cwd, port }),
    // No initial tab: this occupied-port check does not exercise A3.
    args: [...buildWebuiLaunch({ agent, webuiBin, execPath, cwd, port }).args, "--no-session"],
    cwd, env: process.env, port,
    controller: { probeHealth: async (...args) => {
      probes++;
      const health = await actual.probeHealth(...args);
      if (health.online) ready++;
      return health;
    } },
    releaseChild: () => { released = true; },
    terminateChild: value => { child = value; terminateChildProcess(value, { processGroup: true }); },
    // Deliberately no timeout override: verify the production deadline.
  }), error => {
    elapsedMs = performance.now() - started;
    failure = error.message;
    return /exited before startup|Timed out waiting for Pi Web UI startup/.test(failure);
  });
  // Small scheduler tolerance, separate from terminal dispatch and cleanup.
  assert.ok(elapsedMs <= 12_500, `startup exceeded production deadline: ${elapsedMs}`);
  assert.equal(released, false); assert.equal(ready, 0); assert.ok(probes > 0);
  assert.ok(requests.length > 0 && requests.every(([method, path]) => method === "GET" && path === "/api/health"));
  assert.ok(child?.pid);
  const cleanupStarted = performance.now();
  while (performance.now() - cleanupStarted < 3_000) {
    try { process.kill(child.pid, 0); } catch (error) { if (error.code === "ESRCH") break; throw error; }
    await sleep(25);
  }
  assert.throws(() => process.kill(child.pid, 0), { code: "ESRCH" });
  const cleanupMs = performance.now() - cleanupStarted;
  await writeFile(output, JSON.stringify({ agent, port, elapsedMs, cleanupMs, failure, probes, ready, released, ownedPid: child.pid, ownedPidAbsent: true, requests }, null, 2));
} finally {
  if (child?.exitCode === null && child?.signalCode === null) terminateChildProcess(child, { processGroup: true });
  server.closeAllConnections(); server.close();
  await once(server, "close");
}
