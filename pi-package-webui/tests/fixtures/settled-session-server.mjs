import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readSupervisorState, supervisorPaths, supervisorPidIsAlive } from "../../lib/rpc-supervisor-state.mjs";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const serverScript = path.join(packageRoot, "bin", "pi-webui.mjs");
const realPiCli = path.join(packageRoot, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");
export const fakePiCli = path.join(packageRoot, "tests", "fixtures", "fake-pi.mjs");

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  return port;
}

async function stopProcessGroup(child) {
  if (!child?.pid) return;
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve()
    : new Promise((resolve) => child.once("exit", resolve));
  // SIGTERM deliberately preserves sessions for a server restart. SIGINT
  // asks the server to shut down its detached supervisor and all Pi tabs.
  child.kill("SIGINT");
  await Promise.race([exited, delay(5_000, undefined, { ref: false })]);
  try { process.kill(-child.pid, "SIGKILL"); } catch {}
  await Promise.race([exited, delay(500, undefined, { ref: false })]);
}

export async function startSessionServer({ piBin = realPiCli, supervised = false, extraEnv = {}, setup, startupDelayMs = 0 } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "webui-cold-open-"));
  let child;
  let coordDir;
  let paths;
  async function close() {
    const supervisor = paths && await readSupervisorState(paths);
    await stopProcessGroup(child);
    if (supervisor) {
      for (let i = 0; i < 50 && supervisorPidIsAlive(supervisor.pid); i++) await delay(100);
      assert.ok(!supervisorPidIsAlive(supervisor.pid), "Disposable Pi supervisor did not exit");
    }
    await rm(root, { recursive: true, force: true });
    if (coordDir) await rm(coordDir, { recursive: true, force: true });
  }
  try {
    coordDir = await mkdtemp(path.join(tmpdir(), "webui-cold-coord-"));
    const project = path.join(root, "project");
    const agent = path.join(root, "agent");
    const sessions = path.join(root, "sessions");
    const home = path.join(root, "home");
    for (const dir of [project, agent, sessions, home, path.join(root, "config"), path.join(root, "cache"), path.join(root, "state")]) {
      await mkdir(dir, { recursive: true });
    }
    await writeFile(path.join(root, "settings.json"), "{}\n");

    await setup?.({ project, agent, sessions });
    if (startupDelayMs) {
      const wrapper = path.join(root, "bin", "slow-pi.mjs");
      await mkdir(path.dirname(wrapper));
      await writeFile(wrapper, `#!/usr/bin/env node
import { setTimeout as delay } from "node:timers/promises";
if (process.argv.includes("--session")) await delay(${startupDelayMs});
process.argv[1] = ${JSON.stringify(piBin)};
await import(${JSON.stringify(pathToFileURL(piBin).href)});
`);
      await chmod(wrapper, 0o755);
      piBin = wrapper;
    }
    const port = await freePort();
    if (supervised) paths = await supervisorPaths({ agentDir: agent, port });
    const baseURL = `http://127.0.0.1:${port}`;
    const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PI_") && !k.startsWith("FAKE_PI_")));
    child = spawn(process.execPath, [
      serverScript, "--cwd", project, "--host", "127.0.0.1", "--port", String(port),
      "--pi", piBin, "--", "--session-dir", sessions,
    ], {
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...cleanEnv,
        NODE_ENV: "test",
        HOME: home,
        XDG_CONFIG_HOME: path.join(root, "config"),
        XDG_CACHE_HOME: path.join(root, "cache"),
        XDG_STATE_HOME: path.join(root, "state"),
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
        PI_OFFLINE: "1",
        PI_CODING_AGENT_DIR: agent,
        PI_WEBUI_SETTINGS_FILE: path.join(root, "settings.json"),
        PI_WEBUI_UPDATE_TEST_HOME: coordDir,
        PI_WEBUI_RPC_SUPERVISOR: supervised ? "1" : "0",
        ...extraEnv,
      },
    });
    let logs = "";
    child.stdout.on("data", (d) => { logs = (logs + d).slice(-16_000); });
    child.stderr.on("data", (d) => { logs = (logs + d).slice(-16_000); });

    let ready = false;
    for (let i = 0; i < 150 && child.exitCode === null; i += 1) {
      try {
        if ((await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) })).ok) {
          ready = true;
          break;
        }
      } catch {}
      await delay(100);
    }
    assert.equal(ready, true, `Disposable server did not become ready:\n${logs}`);

    const jsonFetch = async (pathname, options = {}) => {
      const res = await fetch(`${baseURL}${pathname}`, {
        ...options,
        headers: options.body !== undefined ? { "content-type": "application/json", ...(options.headers || {}) } : options.headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
      return { status: res.status, json: await res.json() };
    };

    return { project, sessions, baseURL, jsonFetch, child, close };
  } catch (error) {
    await close();
    throw error;
  }
}
