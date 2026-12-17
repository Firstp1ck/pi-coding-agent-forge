import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test as base } from "./returning-browser-fixture.mjs";

const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
const realPiCli = join(packageRoot, "node_modules", "@earendil-works", "pi-coding-agent", "dist", "cli.js");

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

// Follows session-fixture.mjs: Windows has no process groups and a cold start
// there takes 30-46 s on a busy host, so it gets a bounded 90 s startup budget
// per server start and a tree kill through taskkill.
const isWindows = process.platform === "win32";
const startupBudgetMs = 90_000;

function killWindowsTree(pid) {
  return new Promise(resolve => {
    execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 10_000 }, () => resolve());
  });
}

async function stopServer(child, { signal = "SIGTERM", baseURL, request, graceMs = 6_000 } = {}) {
  if (!child?.pid) return { exitCode: null, signalCode: null, clean: true };
  const exited = child.exitCode !== null || child.signalCode !== null
    ? Promise.resolve({ exitCode: child.exitCode, signalCode: child.signalCode })
    : new Promise(resolve => child.once("exit", (exitCode, signalCode) => resolve({ exitCode, signalCode })));
  const waitWithTimeout = async ms => {
    let timer;
    try {
      return await Promise.race([
        exited.then(result => ({ ...result, timedOut: false })),
        new Promise(resolve => {
          timer = setTimeout(() => resolve({ exitCode: null, signalCode: null, timedOut: true }), ms);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  if (isWindows) {
    if (signal === "SIGINT" && baseURL && request) {
      await request.fetch(`${baseURL}/api/shutdown`, { method: "POST", timeout: 5_000 }).catch(() => {});
      const graceful = await waitWithTimeout(graceMs);
      if (!graceful.timedOut) {
        return {
          exitCode: graceful.exitCode,
          signalCode: graceful.signalCode,
          clean: graceful.exitCode === 0 && graceful.signalCode === null,
        };
      }
    }
    await killWindowsTree(child.pid);
    const forced = await waitWithTimeout(3_000);
    return { exitCode: forced.exitCode, signalCode: forced.signalCode, clean: false };
  }
  const signalProcess = (pid, sig) => {
    try { process.kill(pid, sig); } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };
  // Signal the WebUI server process itself first so its shutdown sequence can
  // capture live RPC identities, stop Pi children, and flush durable stores
  // before any process-group cleanup.
  signalProcess(child.pid, signal);
  const graceful = await waitWithTimeout(graceMs);
  // The server can exit before its Pi children, or hang past the grace window.
  signalProcess(-child.pid, "SIGKILL");
  const finalResult = graceful.timedOut ? await waitWithTimeout(1_000) : graceful;
  return {
    exitCode: finalResult.exitCode,
    signalCode: finalResult.signalCode,
    clean: !graceful.timedOut && graceful.exitCode === 0 && graceful.signalCode === null,
  };
}

async function jsonLines(file) {
  const text = await readFile(file, "utf8").catch(error => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  return text.split("\n").filter(Boolean).map(line => JSON.parse(line));
}

/** A saved Pi conversation with one user message, one assistant answer and a session name. */
export function sessionLines({ id, cwd, name, prompt = "Plan the release" }) {
  const startedAt = Date.UTC(2026, 4, 1, 10, 0, 0);
  const lines = [
    { type: "session", version: 3, id, timestamp: new Date(startedAt).toISOString(), cwd },
    { type: "message", id: `${id}-u`, parentId: null, timestamp: new Date(startedAt + 1_000).toISOString(), message: { role: "user", content: prompt, timestamp: startedAt + 1_000 } },
    {
      type: "message", id: `${id}-a`, parentId: `${id}-u`, timestamp: new Date(startedAt + 2_000).toISOString(),
      message: {
        role: "assistant", content: [{ type: "text", text: "Done." }], api: "openai-responses", provider: "openai", model: "gpt-5",
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        stopReason: "stop", timestamp: startedAt + 2_000,
      },
    },
    { type: "session_info", id: `${id}-n`, parentId: `${id}-a`, timestamp: new Date(startedAt + 3_000).toISOString(), name },
  ];
  return `${lines.map(line => JSON.stringify(line)).join("\n")}\n`;
}

/**
 * A disposable, non-supervised WebUI server driving the real Pi CLI offline.
 * Every Pi launch is logged so tests can prove that no action starts a
 * conversation. Deletion goes through a private trash helper, never the
 * system trash. `restart()` stops the server and starts it again on the same
 * address, so the browser keeps its local organization for that origin.
 */
export const test = base.extend({
  history: async ({ request }, use, info) => {
    const root = await mkdtemp(join(tmpdir(), "pi-webui-history-actions-"));
    const project = join(root, "project");
    const agent = join(root, "agent");
    const sessions = join(root, "sessions");
    const trashDir = join(root, "trash");
    const startsFile = join(root, "starts.jsonl");
    const wrapper = join(root, "bin", "logged-pi.mjs");
    const trashScript = join(root, "bin", "trash.mjs");
    const env = {
      PATH: process.env.PATH, NODE_ENV: "test", HOME: join(root, "home"),
      XDG_CONFIG_HOME: join(root, "config"), XDG_CACHE_HOME: join(root, "cache"),
      XDG_STATE_HOME: join(root, "state"), XDG_DATA_HOME: join(root, "data"),
      npm_config_cache: join(root, "npm-cache"), GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
      PI_OFFLINE: "1", PI_CODING_AGENT_DIR: agent, PI_WEBUI_SETTINGS_FILE: join(root, "settings.json"),
      PI_WEBUI_WORKSPACES_FILE: join(root, "workspaces.json"), PI_WEBUI_SESSION_SUMMARY_DIR: join(root, "summaries"),
      PI_WEBUI_UPDATE_TEST_HOME: join(root, "update-coordination"), PI_WEBUI_RPC_SUPERVISOR: "0",
      PI_WEBUI_TRASH_COMMAND: JSON.stringify([process.execPath, trashScript]),
      // Windows resolves the home and app data folders from these instead of HOME.
      ...(isWindows ? {
        SystemRoot: process.env.SystemRoot, windir: process.env.windir, ComSpec: process.env.ComSpec, PATHEXT: process.env.PATHEXT,
        TEMP: join(root, "tmp"), TMP: join(root, "tmp"), USERPROFILE: join(root, "home"),
        APPDATA: join(root, "appdata"), LOCALAPPDATA: join(root, "localappdata"),
      } : {}),
    };
    let child;
    let output = "";
    const port = await freePort();
    const baseURL = `http://127.0.0.1:${port}`;

    async function start() {
      let spawnError;
      child = spawn(process.execPath, [
        join(packageRoot, "bin/pi-webui.mjs"), "--cwd", project, "--host", "127.0.0.1", "--port", String(port),
        "--pi", wrapper, "--", "--session-dir", sessions,
      ], { cwd: root, detached: !isWindows, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env });
      child.on("error", error => { spawnError = error; });
      for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => { output = (output + chunk).slice(-48_000); });
      info.setTimeout(info.timeout + startupBudgetMs);
      const deadline = Date.now() + startupBudgetMs;
      let ready = false;
      while (!ready && Date.now() < deadline && child.exitCode === null && !spawnError) {
        try {
          const response = await fetch(`${baseURL}/api/health`, { signal: AbortSignal.timeout(500) });
          ready = response.ok && (await response.json()).optionalFeatures?.ready !== false;
        } catch (error) {
          if (!["TypeError", "TimeoutError"].includes(error.name)) throw error;
        }
        if (!ready) await delay(100);
      }
      expect(ready, `Disposable server startup: ${spawnError?.message || output}`).toBe(true);
    }

    /** Sends a request and returns its status and JSON body without judging it. */
    const raw = async (pathname, data) => {
      const response = await request.fetch(`${baseURL}${pathname}`, {
        method: data === undefined ? "GET" : "POST", data, timeout: 30_000,
      });
      return { status: response.status(), json: await response.json() };
    };
    const api = async (pathname, data) => {
      const { status, json } = await raw(pathname, data);
      expect(status < 400 && json.ok !== false && json.success !== false, `${pathname}: ${status} ${JSON.stringify(json)}`).toBe(true);
      return json.data;
    };

    try {
      for (const directory of [project, agent, sessions, trashDir, join(root, "bin"), env.HOME, env.XDG_CONFIG_HOME, env.XDG_CACHE_HOME,
        env.XDG_STATE_HOME, env.XDG_DATA_HOME, ...(isWindows ? [env.TEMP, env.APPDATA, env.LOCALAPPDATA] : [])]) {
        await mkdir(directory, { recursive: true });
      }
      await writeFile(env.PI_WEBUI_SETTINGS_FILE, "{}\n");
      await writeFile(wrapper, `import { appendFileSync } from "node:fs";
appendFileSync(${JSON.stringify(startsFile)}, JSON.stringify({ args: process.argv.slice(2), pid: process.pid }) + "\\n");
process.argv[1] = ${JSON.stringify(realPiCli)};
await import(${JSON.stringify(pathToFileURL(realPiCli).href)});
`);
      await writeFile(trashScript, `import { rename } from "node:fs/promises";
import path from "node:path";
const target = process.argv.at(-1);
await rename(target, path.join(${JSON.stringify(trashDir)}, path.basename(target)));
`);
      await start();
      await use({
        baseURL, api, raw, root, project, sessions, trashDir,
        /** Pi launches other than version probes, oldest first. */
        starts: async () => (await jsonLines(startsFile)).filter(entry => !entry.args.includes("--version")),
        async writeSession(id, name, prompt) {
          const file = join(sessions, `${id}.jsonl`);
          await writeFile(file, sessionLines({ id, cwd: project, name, prompt }));
          return file;
        },
        async catalog() {
          const data = await api("/api/tabs/history");
          return data;
        },
        /** Waits until a live tab reports its conversation ID, which delete and rename bind to. */
        async knownLiveTab(id) {
          for (let attempt = 0; attempt < 60; attempt += 1) {
            await raw(`/api/state?tab=${encodeURIComponent(id)}`);
            const tab = (await api("/api/tabs")).tabs.find(item => item.id === id);
            if (tab?.sessionId && tab.actionToken) return tab;
            await delay(250);
          }
          throw new Error(`tab ${id} never reported its session id`);
        },
        async closeAllTabs() {
          const ids = (await api("/api/tabs")).tabs.map(tab => tab.id);
          if (ids.length) await api("/api/tabs/close", { ids, allowEmpty: true });
          expect((await api("/api/tabs")).tabs).toEqual([]);
        },
        async restart({ signal = "SIGINT" } = {}) {
          const stop = await stopServer(child, { signal, baseURL, request });
          expect(stop.clean, `Expected clean ${signal} shutdown before restart, got ${JSON.stringify(stop)}\n${output}`).toBe(true);
          await start();
          return stop;
        },
      });
    } finally {
      try {
        // Stop Pi children through the server before the tree kill.
        await raw("/api/tabs").then(({ json }) => {
          const ids = json?.data?.tabs?.map(tab => tab.id) || [];
          return ids.length ? raw("/api/tabs/close", { ids, allowEmpty: true }) : null;
        }).catch(() => {});
        await stopServer(child);
        await info.attach("disposable server log", { body: output, contentType: "text/plain" });
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: isWindows ? 5 : 0 });
      }
    }
  },
});

export { expect };
