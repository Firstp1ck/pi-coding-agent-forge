import { spawn } from "node:child_process";

export function buildWebuiLaunch({ agent, webuiBin, execPath = process.execPath, cwd, port, name = "" }) {
  const args = [webuiBin, "--host", "127.0.0.1", "--port", String(port), "--cwd", cwd];
  if (agent === "omp") args.push("--agent", "omp", "--pi", execPath);
  if (name) args.push("--name", name);
  return { command: agent === "omp" ? "node" : execPath, args };
}

export async function startDetachedWebui({ command, args, cwd, env, port, controller, releaseChild, terminateChild,
  timeoutMs = 12_000, pollMs = 250 }) {
  const child = spawn(command, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  await new Promise((resolve, reject) => {
    let settled = false;
    let output = "";
    let poll;
    const append = (chunk) => { output = (output + String(chunk)).slice(-20_000); };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      clearTimeout(poll);
      child.off("error", onError);
      child.off("exit", onExit);
      child.stdout.off("data", append);
      child.stderr.off("data", append);
      if (error) {
        terminateChild(child);
        reject(new Error(`${error.message}\nOutput:\n${output.trim() || "(no output)"}`));
      } else {
        // Keep ownership until health confirms the requested backend, then let
        // the server outlive the terminal session and /remote close.
        releaseChild(child);
        resolve();
      }
    };
    const onError = (error) => finish(new Error(`Cannot start Pi Web UI via ${command}: ${error.message}. OMP requires Node.js on PATH.`));
    const onExit = (code, signal) => finish(new Error(`Pi Web UI exited before startup (${code ?? signal ?? "unknown"})`));
    const deadline = setTimeout(() => finish(new Error("Timed out waiting for Pi Web UI startup")), timeoutMs);
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.once("error", onError);
    child.once("exit", onExit);
    const check = async () => {
      try {
        const health = await controller.probeHealth(port, Math.min(1_200, timeoutMs));
        if (settled) return;
        if (health.online) return finish();
        poll = setTimeout(check, pollMs);
      } catch (error) {
        finish(error);
      }
    };
    void check();
  });
}
