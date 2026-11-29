import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const outputImport = fileURLToPath(new URL("./detached-output.mjs", import.meta.url));

export function buildWebuiLaunch({ agent, webuiBin, execPath = process.execPath, cwd, port, name = "" }) {
  const args = ["--import", outputImport, webuiBin, "--host", "127.0.0.1", "--port", String(port), "--cwd", cwd];
  if (agent === "omp") args.push("--agent", "omp", "--pi", execPath);
  if (name) args.push("--name", name);
  return { command: agent === "omp" ? "node" : execPath, args };
}

export async function startDetachedWebui({ command, args, cwd, env, port, controller, releaseChild, terminateChild,
  prepareStartup, signal, timeoutMs = 12_000, pollMs = 250 }) {
  if (typeof prepareStartup !== "function") throw new Error("Web UI 0.11.6 startup ownership support is required");
  signal?.throwIfAborted();
  const startup = await prepareStartup();
  let child;
  try {
    signal?.throwIfAborted();
    child = spawn(command, args, { cwd, env: { ...env, ...startup.environment() }, detached: true,
      stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const health = await new Promise((resolve, reject) => {
      let settled = false;
      let output = "";
      let poll;
      const append = (chunk) => { output = (output + String(chunk)).slice(-20_000); };
      const finish = (error, health) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        clearTimeout(poll);
        child.off("error", onError);
        child.off("exit", onExit);
        child.stdout.off("data", append);
        child.stderr.off("data", append);
        signal?.removeEventListener("abort", onAbort);
        if (error) reject(new Error(`${error.message}\nOutput:\n${output.trim() || "(no output)"}`));
        else resolve(health);
      };
      const onError = (error) => finish(new Error(`Cannot start Pi Web UI via ${command}: ${error.message}. OMP requires Node.js on PATH.`));
      const onExit = (code, signal) => finish(new Error(`Pi Web UI exited before startup (${code ?? signal ?? "unknown"})`));
      const onAbort = () => finish(new Error("Pi Web UI startup cancelled"));
      const deadline = setTimeout(() => finish(new Error("Timed out waiting for Pi Web UI startup")), timeoutMs);
      child.stdout.on("data", append);
      child.stderr.on("data", append);
      child.once("error", onError);
      child.once("exit", onExit);
      signal?.addEventListener("abort", onAbort, { once: true });
      const check = async () => {
        try {
          const health = await controller.probeHealth(port, Math.min(1_200, timeoutMs));
          if (settled) return;
          if (health.online) return finish(null, health.data);
          poll = setTimeout(check, pollMs);
        } catch (error) { finish(error); }
      };
      if (signal?.aborted) onAbort();
      else void check();
    });
    const result = await startup.commit(health);
    if (result.status !== "committed") throw new Error(`Pi Web UI startup was ${result.status}; not detached`);
    signal?.throwIfAborted();
    if (child.exitCode !== null || child.signalCode !== null) throw new Error("Pi Web UI exited before startup commit completed");
    releaseChild(child);
  } catch (error) {
    const cleanup = await Promise.allSettled([
      stopOwnedChild(child, terminateChild), cancelOwnedStartup(startup),
    ]);
    const failures = cleanup.filter((result) => result.status === "rejected").map((result) => result.reason?.message || String(result.reason));
    throw new Error(`${error.message}${failures.length ? `\nStartup cleanup failed: ${failures.join("; ")}` : ""}`, { cause: error });
  }
}

async function stopOwnedChild(child, terminateChild) {
  if (!child) return;
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) {
    terminateChild(child);
    return;
  }
  await new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => {
      child.off("exit", done);
      reject(new Error("Owned HTTP child did not exit within 3 seconds"));
    }, 3_000);
    child.once("exit", done);
    try { terminateChild(child); } catch (error) { clearTimeout(timer); child.off("exit", done); reject(error); }
  });
}

async function cancelOwnedStartup(startup) {
  try {
    return await startup.cancel();
  } catch (firstError) {
    // The provider keeps a rejected receipt usable while its child may still be exiting.
    try {
      return await startup.cancel();
    } catch (retryError) {
      throw new Error(`${firstError?.message || firstError}; cancellation retry failed: ${retryError?.message || retryError}`, {
        cause: new AggregateError([firstError, retryError], "Startup cancellation failed twice"),
      });
    }
  }
}
