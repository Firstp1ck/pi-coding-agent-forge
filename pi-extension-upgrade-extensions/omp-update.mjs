import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";

const packageName = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/i;
const version = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** Run one argument-array command with bounded output, lifetime and process-group cleanup. */
export function runCommand(cwd, executable, args, { signal, timeout = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error("Cancelled before starting subprocess")); return; }
    const child = spawn(executable, args, { cwd, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
    let stdout = "", stderr = "", failure;
    let outputBytes = 0;
    let completed = false, cleanupTimer;
    const kill = () => {
      if (!child.pid) return;
      try {
        if (process.platform === "win32") child.kill("SIGKILL");
        else process.kill(-child.pid, "SIGKILL");
      } catch (error) {
        if (error.code !== "ESRCH") failure ??= error;
      }
    };
    const finish = (error, result) => {
      if (completed) return;
      completed = true;
      clearTimeout(timer);
      clearTimeout(cleanupTimer);
      signal?.removeEventListener("abort", abort);
      child.stdout.destroy();
      child.stderr.destroy();
      if (error) reject(error);
      else resolve(result);
    };
    const stop = (message) => {
      if (failure) return;
      failure = new Error(message);
      kill();
      // A descendant holding a pipe open must not keep the command handler alive.
      cleanupTimer = setTimeout(() => { kill(); finish(failure); }, 1_000);
    };
    const abort = () => stop("Cancelled subprocess");
    const timer = setTimeout(() => stop(`Timed out after ${timeout}ms`), timeout);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.stdout.on("data", (data) => {
      stdout += String(data);
      outputBytes += data.length;
      if (outputBytes > 1_048_576) stop("Subprocess output exceeded 1 MiB");
    });
    child.stderr.on("data", (data) => {
      stderr += String(data);
      outputBytes += data.length;
      if (outputBytes > 1_048_576) stop("Subprocess output exceeded 1 MiB");
    });
    child.on("error", (error) => finish(error));
    child.on("close", (code, termination) => finish(failure, { code, termination, stdout, stderr }));
  });
}

export async function commandJson(cwd, executable, args, operation, options) {
  let result;
  try { result = await runCommand(cwd, executable, args, options); }
  catch (error) { throw new Error(`${operation}: ${error.message}`); }
  if (result.code !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim() || result.termination || "no diagnostic output";
    throw new Error(`${operation}: exit ${result.code}: ${detail.slice(0, 500)}`);
  }
  try { return JSON.parse(result.stdout); }
  catch { throw new Error(`${operation}: malformed JSON output`); }
}

/** Join host enumeration with the host-owned dependency map, without changing either. */
export async function registryPlugins(list, metadataPath, notify) {
  if (!record(list) || !Array.isArray(list.npm) || !Array.isArray(list.marketplace)) {
    throw new Error("List OMP plugins: expected npm and marketplace arrays");
  }
  if (!list.npm.length) return [];
  let metadata;
  try { metadata = JSON.parse(await readFile(metadataPath, "utf8")); }
  catch (error) { throw new Error(`Read OMP installation metadata: ${error.message}`); }
  if (!record(metadata) || (metadata.dependencies !== undefined && !record(metadata.dependencies))) {
    throw new Error("Read OMP installation metadata: invalid dependencies map");
  }
  const dependencies = metadata.dependencies ?? {};
  const plugins = [], seen = new Set();
  for (const row of list.npm) {
    if (!record(row) || typeof row.name !== "string" || !packageName.test(row.name)) {
      throw new Error("List OMP plugins: invalid npm package identity");
    }
    if (seen.has(row.name)) throw new Error(`List OMP plugins: duplicate ${row.name}`);
    seen.add(row.name);
    const source = Object.hasOwn(dependencies, row.name) ? dependencies[row.name] : undefined;
    if (source === undefined || (typeof source === "string" && /^(file|link|workspace|portal):/i.test(source))) {
      notify(`Skip ${row.name}: local link or path is not registry-upgradable.`, "warning");
      continue;
    }
    // OMP also accepts git/URL/alias installs. Never change those sources to npm.
    const registrySource = typeof source === "string" && (source === "" ||
      /^[a-z][a-z0-9._-]*$/i.test(source) || /^[v\d*~^<>=][v\dA-Za-z.*~^<>=|+\s-]*$/.test(source));
    if (!registrySource) {
      notify(`Skip ${row.name}: unsupported installation source.`, "warning");
      continue;
    }
    if (typeof row.version !== "string" || !version.test(row.version)) {
      notify(`Skip ${row.name}: invalid installed version in OMP plugin list.`, "warning");
      continue;
    }
    plugins.push({ name: row.name, installed: row.version });
  }
  return plugins;
}

export function latestVersion(value, name) {
  if (typeof value !== "string" || !version.test(value)) throw new Error(`Look up ${name}: invalid latest version`);
  return value;
}

export function upgradeResult(value, name) {
  if (!record(value) || value.upgraded !== name || typeof value.to !== "string" || !version.test(value.to) ||
      typeof value.changed !== "boolean") throw new Error(`Upgrade ${name}: malformed upgrade result`);
  return value;
}
