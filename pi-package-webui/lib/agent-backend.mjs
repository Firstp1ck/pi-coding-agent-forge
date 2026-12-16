import path from "node:path";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

export function agentBackend(value = "pi") {
  if (value !== "pi" && value !== "omp") throw new Error("--agent must be pi or omp");
  return value;
}

export function backendAgentDir(backend, env = process.env, home = homedir()) {
  return env.PI_CODING_AGENT_DIR || path.join(home, backend === "omp" ? env.PI_CONFIG_DIR || ".omp" : ".pi", "agent");
}

// Pi normalizes file URLs and Windows shell drive paths before resolving
// relative arguments. A different interpretation writes to another profile.
export function normalizePiProfilePath(value, home = homedir()) {
  if (value.startsWith("file://")) return fileURLToPath(value);
  if (value === "~") return home;
  if (value.startsWith("~/") || (process.platform === "win32" && value.startsWith("~\\"))) return path.join(home, value.slice(2));
  if (process.platform === "win32" && !value.includes("\\")) {
    const drive = value.match(/^\/(?:mnt\/|cygdrive\/)?([a-z])(?:\/(.*))?$/i);
    if (drive) return path.join(drive[1].toUpperCase() + ":\\", drive[2] || "");
  }
  return value;
}

/**
 * The agent directory a forwarded `--agent-dir <dir>` selects, as Pi's own
 * argument parser reads it: only the separate-value form, the last occurrence
 * before `--` wins, `~` expands to the home directory and a relative value
 * resolves against the directory Pi is spawned in.
 *
 * @param {string[]} piArgs Arguments WebUI forwards to Pi.
 * @param {string} spawnCwd Working directory of the Pi process.
 * @param {string} [home] Home directory for `~` expansion.
 * @returns {string} Absolute directory, or "" when the flag is absent or has no value.
 */
export function forwardedPiAgentDir(piArgs, spawnCwd, home = homedir()) {
  let selected = "";
  const args = Array.isArray(piArgs) ? piArgs : [];
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--") break;
    if (args[index] !== "--agent-dir") continue;
    selected = typeof args[index + 1] === "string" ? args[index + 1] : "";
    index++;
  }
  if (!selected) return "";
  return path.resolve(spawnCwd || process.cwd(), normalizePiProfilePath(selected, home));
}

/**
 * Pi's effective profile directory for a process spawned in `spawnCwd`:
 * a forwarded `--agent-dir` overrides PI_CODING_AGENT_DIR, which overrides
 * the default `~/.pi/agent`.
 */
export function piProfileAgentDir({ piArgs, spawnCwd, env = process.env, home = homedir() }) {
  const forwarded = forwardedPiAgentDir(piArgs, spawnCwd, home);
  if (forwarded) return forwarded;
  const fromEnv = String(env.PI_CODING_AGENT_DIR || "").trim();
  if (!fromEnv) return path.join(home, ".pi", "agent");
  return path.resolve(normalizePiProfilePath(fromEnv, home));
}

export function backendSessionDir(backend, agentDir, env = process.env, home = homedir()) {
  const local = path.join(agentDir, "sessions");
  if (backend !== "omp" || process.platform !== "linux" || !path.isAbsolute(env.XDG_DATA_HOME || "")) return local;
  const configRoot = path.join(home, env.PI_CONFIG_DIR || ".omp");
  const profile = (env.OMP_PROFILE ?? env.PI_PROFILE ?? "").trim();
  const parts = profile && profile !== "default" ? ["profiles", profile] : [];
  if (parts.length && (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(profile) || profile.endsWith(".") ||
    /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/.test(profile))) return local;
  // OMP redirects only its standard agent directory after init-xdg created the data root.
  if (path.resolve(agentDir) !== path.join(configRoot, ...parts, "agent")) return local;
  const dataRoot = path.join(env.XDG_DATA_HOME, "omp", ...parts);
  return existsSync(dataRoot) ? path.join(dataRoot, "sessions") : local;
}

export function ompLaunchArgs({ packageRoot, noSession, args = [] }) {
  // Let OMP admit its own linked resources and native exclusions. Pi's resource
  // manager cannot safely resolve OMP plugins or convert its YAML settings.
  return ["--mode", "rpc", ...(noSession ? ["--no-session"] : []),
    "--extension", path.join(packageRoot, "omp-webui-rpc-helper.mjs"),
    "--extension", path.join(packageRoot, "omp-session-summary.ts"), ...args];
}

export function adaptOmpCommand(command) {
  if (command?.type === "get_commands") return { ...command, type: "get_available_commands" };
  if (command?.type === "get_fork_messages") return { ...command, type: "get_branch_messages" };
  return command;
}

export function adaptOmpEvent(event) {
  if (event?.type === "session_settled" || event?.type === "prompt_result" && event.agentInvoked === false && event.sessionSettled === true) return { ...event, type: "agent_settled" };
  if (event?.type === "response" && event.command === "get_state" && event.success) return { ...event, data: { ...event.data, pendingMessageCount: event.data.queuedMessageCount ?? 0 } };
  return event;
}

export function backendFromArgs(args) {
  let selected = "pi";
  for (let index = 0; index < args.length && args[index] !== "--"; index++) {
    if (args[index] === "--agent") selected = agentBackend(String(args[++index] || ""));
    else if (["--host", "--port", "--cwd", "--pi", "--name", "--output-mode"].includes(args[index])) index++;
  }
  return selected;
}
