import { accessSync, constants } from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";

export function agentHost(value = "pi") {
  if (value !== "pi" && value !== "omp") throw new Error("--agent must be pi or omp");
  return value;
}

export function executableOnPath(name, env = process.env) {
  for (const directory of String(env.PATH || "").split(path.delimiter)) {
    if (!path.isAbsolute(directory)) continue;
    const candidate = path.join(directory, name);
    try { accessSync(candidate, constants.X_OK); return candidate; } catch { /* Try the next PATH entry. */ }
  }
  throw new Error(`${name} is required on PATH for the OMP backend`);
}

export function resolveNodeExecutable(env = process.env) {
  const executable = executableOnPath("node", env);
  const result = spawnSync(executable, ["--eval", 'process.stdout.write(process.release.name)'], { env, encoding: "utf8", timeout: 1500, maxBuffer: 1024 });
  if (result.error || result.status !== 0 || result.stdout !== "node") throw new Error("Node.js is required on PATH; the compiled OMP executable cannot run JavaScript files");
  return executable;
}

export function hostEnvironment(host, env = process.env) {
  if (host === "pi") return env;
  const home = env.HOME || os.homedir();
  const agentDir = env.PI_CODING_AGENT_DIR || path.join(home, env.PI_CONFIG_DIR || ".omp", "agent");
  return { ...env, PI_CODING_AGENT_DIR: agentDir,
    PI_WEBUI_SETTINGS_FILE: env.PI_WEBUI_SETTINGS_FILE || path.join(agentDir, "webui-settings.json") };
}
