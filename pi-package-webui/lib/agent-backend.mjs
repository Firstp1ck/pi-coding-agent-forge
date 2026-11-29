import path from "node:path";
import { existsSync } from "node:fs";
import { homedir } from "node:os";

export function agentBackend(value = "pi") {
  if (value !== "pi" && value !== "omp") throw new Error("--agent must be pi or omp");
  return value;
}

export function backendAgentDir(backend, env = process.env, home = homedir()) {
  return env.PI_CODING_AGENT_DIR || path.join(home, backend === "omp" ? env.PI_CONFIG_DIR || ".omp" : ".pi", "agent");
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
