#!/usr/bin/env node
/**
 * Helper for dev/scripts/install-pi-add.sh.
 *
 * Consolidates package discovery, local Pi state inspection, in-process npm
 * registry lookups via npm's own `@npmcli/config` + `pacote` (with automatic
 * fallback to `npm view`), and batched Pi package installation/registration
 * (with per-package fallback on failure) into single Node processes.
 */

import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const PACKUMENT_TIMEOUT_MS = 15_000;
const NPM_VIEW_TIMEOUT_MS = 30_000;
const NPM_ROOT_TIMEOUT_MS = 15_000;
const MAX_DEFAULT_FALLBACK_SUBPROCESSES = 8;
const PROGRESS_BAR_WIDTH = 28;
const PROGRESS_THROTTLE_MS = 50;
const FIELD_SEP = "\x1f";

const PACKAGE_CATEGORIES = [
  { prefix: "pi-extension-", kind: "extension" },
  { prefix: "pi-skill-", kind: "skill" },
  { prefix: "pi-package-", kind: "package" },
];

/**
 * Resolve Pi's user agent directory, mirroring Pi's `~` expansion behavior.
 */
export function resolveAgentDir(env = process.env, platform = process.platform, home = homedir()) {
  let agentDir = env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent");
  if (agentDir === "~") {
    return home;
  }
  if (agentDir.startsWith("~/") || (platform === "win32" && agentDir.startsWith("~\\"))) {
    return join(home, agentDir.slice(2));
  }
  return agentDir;
}

/**
 * Extract the npm package name from a Pi `npm:<spec>` source string.
 */
export function npmPackageName(source) {
  if (typeof source !== "string" || !source.startsWith("npm:")) return null;
  const spec = source.slice("npm:".length);
  if (spec.startsWith("@")) {
    const slashIndex = spec.indexOf("/");
    if (slashIndex < 0) return null;
    const versionIndex = spec.indexOf("@", slashIndex + 1);
    return versionIndex < 0 ? spec : spec.slice(0, versionIndex);
  }
  const versionIndex = spec.indexOf("@");
  return versionIndex < 0 ? spec : spec.slice(0, versionIndex);
}

function isRealNpmRoot(npmRoot) {
  if (!npmRoot) return false;
  try {
    const pkgPath = join(npmRoot, "package.json");
    if (!existsSync(pkgPath)) return false;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (pkg?.name !== "npm" || typeof pkg.version !== "string") return false;
    return (
      existsSync(join(npmRoot, "node_modules", "@npmcli", "config", "package.json")) &&
      existsSync(join(npmRoot, "node_modules", "pacote", "package.json"))
    );
  } catch {
    return false;
  }
}

function isStockWindowsNpmCmdShim(cmdPath) {
  try {
    const content = readFileSync(cmdPath, "utf8");
    if (content.length > 4096) return false;
    // Standard Node.js Windows npm.cmd invokes node_modules\npm\bin\npm-cli.js directly
    // and only sets NODE_EXE / NPM_CLI_JS / NPM_PREFIX / NPM_PREFIX_NPM_CLI_JS.
    const hasNpmCliRef = /node_modules[\\/]+npm[\\/]+bin[\\/]+npm-cli\.js/i.test(content);
    if (!hasNpmCliRef) return false;
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("::") || /^@?rem\b/i.test(line)) continue;
      if (/^@?echo\s+off$/i.test(line)) continue;
      if (/^setlocal$/i.test(line) || /^endlocal$/i.test(line)) continue;
      if (/^set\s+"?(?:NODE_EXE|NPM_CLI_JS|NPM_PREFIX|NPM_PREFIX_NPM_CLI_JS)=[^&|<>^"]+"?$/i.test(line)) continue;
      if (/^if\s+(?:not\s+)?exist\s+"?%(?:NODE_EXE|NPM_PREFIX_NPM_CLI_JS)%"?\s*\(?$/i.test(line)) continue;
      if (/^for\s+\/F\s+"delims="\s+%%F\s+in\s+\('call\s+"%NODE_EXE%"\s+"%NPM_CLI_JS%"\s+prefix\s+-g'\)\s+do\s*\(?$/i.test(line)) continue;
      if (/^"?%(?:NODE_EXE|~dp0)[^"&|<>^]*"?\s+"?%NPM_CLI_JS%"?\s+%\*$/i.test(line)) continue;
      if (/^[()]$/.test(line)) continue;
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isStockWindowsPiCmdShim(cmdPath) {
  try {
    const content = readFileSync(cmdPath, "utf8");
    if (content.length > 4096) return false;
    // Standard npm cmd-shim invokes node_modules\@earendil-works\pi-coding-agent\dist\...
    // without setting custom environment variables or running extra commands.
    const hasPiRef = /node_modules[\\/]+@earendil-works[\\/]+pi-coding-agent[\\/]+dist[\\/]+/i.test(content);
    if (!hasPiRef) return false;
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("::") || /^@?rem\b/i.test(line)) continue;
      if (/^@?echo\s+off$/i.test(line)) continue;
      if (/^(?:goto\s+start|:(?:start|find_dp0))$/i.test(line)) continue;
      if (/^setlocal$/i.test(line) || /^endlocal$/i.test(line) || /^exit\s+\/b$/i.test(line)) continue;
      if (/^call\s+:find_dp0$/i.test(line)) continue;
      if (/^set\s+"?(?:dp0|_prog|_pkg|PATHEXT)=[^&|<>^"]+"?$/i.test(line)) continue;
      if (/^if\s+(?:not\s+)?exist\s+"%dp0%[\\/]+node\.exe"\s*\(?$/i.test(line)) continue;
      if (/^\)?\s*else\s*\(?$/i.test(line) || /^[()]$/.test(line)) continue;
      if (/^endLocal\s*&\s*goto\s+#_undefined_#\s+2>NUL\s*\|\|\s*title\s+%COMSPEC%\s*&\s*"%_prog%"\s+"%dp0%[\\/]+node_modules[\\/]+@earendil-works[\\/]+pi-coding-agent[\\/]+dist[\\/]+[^"&|<>^]+?"\s+%\*$/i.test(line)) {
        continue;
      }
      if (/^"%_prog%"\s+"%dp0%[\\/]+node_modules[\\/]+@earendil-works[\\/]+pi-coding-agent[\\/]+dist[\\/]+[^"&|<>^]+?"\s+%\*$/i.test(line)) {
        continue;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Locate the real installed npm package root on PATH (never matches synthetic test stubs
 * or customized Windows `.cmd` wrappers).
 */
export function resolveRealNpmRoot({ platform = process.platform, env = process.env } = {}) {
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const pathValue = env[pathKey] ?? "";
  const pathDelimiter = platform === "win32" ? ";" : ":";
  const candidates = platform === "win32" ? ["npm.cmd", "npm"] : ["npm"];

  for (const dir of pathValue.split(pathDelimiter)) {
    if (!dir) continue;
    for (const file of candidates) {
      const candidate = join(dir, file);
      if (!existsSync(candidate)) continue;
      try {
        const stat = statSync(candidate);
        if (!stat.isFile()) continue;
        if (platform !== "win32") {
          accessSync(candidate, constants.X_OK);
        }
        // Only treat a Windows npm.cmd shim as real npm when its contents match a stock shim.
        if (platform === "win32" && file.toLowerCase().endsWith(".cmd")) {
          if (isStockWindowsNpmCmdShim(candidate)) {
            const siblingNpm = join(dir, "node_modules", "npm");
            if (isRealNpmRoot(siblingNpm)) return siblingNpm;
          }
          return null;
        }
        const resolved = realpathSync(candidate);
        let current = dirname(resolved);
        for (let depth = 0; depth < 4; depth++) {
          if (isRealNpmRoot(current)) return current;
          const parent = dirname(current);
          if (parent === current) break;
          current = parent;
        }
        // First executable `npm` on PATH is not a real npm root (e.g., wrapper or test stub).
        return null;
      } catch {
        continue;
      }
    }
  }
  return null;
}

function isRealPiPackageDir(candidate) {
  if (!candidate) return false;
  try {
    const pkgPath = join(candidate, "package.json");
    if (!existsSync(pkgPath)) return false;
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    if (pkg?.name !== "@earendil-works/pi-coding-agent") return false;
    return (
      existsSync(join(candidate, "dist", "core", "package-manager.js")) &&
      existsSync(join(candidate, "dist", "core", "settings-manager.js"))
    );
  } catch {
    return false;
  }
}

/**
 * Locate the real installed `@earendil-works/pi-coding-agent` package root from PATH.
 * Returns null if the active `pi` command is a wrapper or synthetic test stub.
 */
export function resolveRealPiPackageDir({ platform = process.platform, env = process.env } = {}) {
  const pathKey = Object.keys(env).find((key) => key.toLowerCase() === "path") ?? "PATH";
  const pathValue = env[pathKey] ?? "";
  const pathDelimiter = platform === "win32" ? ";" : ":";
  const candidates = platform === "win32" ? ["pi.cmd", "pi"] : ["pi"];

  for (const dir of pathValue.split(pathDelimiter)) {
    if (!dir) continue;
    for (const file of candidates) {
      const candidate = join(dir, file);
      if (!existsSync(candidate)) continue;
      try {
        const stat = statSync(candidate);
        if (!stat.isFile()) continue;
        if (platform !== "win32") {
          accessSync(candidate, constants.X_OK);
        }
        if (platform === "win32" && file.toLowerCase().endsWith(".cmd")) {
          if (isStockWindowsPiCmdShim(candidate)) {
            const siblingPi = join(dir, "node_modules", "@earendil-works", "pi-coding-agent");
            if (isRealPiPackageDir(siblingPi)) return siblingPi;
          }
          return null;
        }
        const resolved = realpathSync(candidate);
        let current = dirname(resolved);
        for (let depth = 0; depth < 5; depth++) {
          if (isRealPiPackageDir(current)) return current;
          const parent = dirname(current);
          if (parent === current) break;
          current = parent;
        }
        // First executable `pi` on PATH is a stub or custom wrapper; preserve CLI invocation.
        return null;
      } catch {
        continue;
      }
    }
  }
  return null;
}

/**
 * Load npm's in-process registry client (`@npmcli/config` + `pacote`) once for
 * the current process so all package queries share one config load, HTTP pool,
 * and npm cache with exact registry/auth/proxy/offline fidelity.
 */
export async function loadInProcessNpmClient(
  npmRoot,
  { cwd = process.cwd(), env = process.env, platform = process.platform } = {},
) {
  if (!npmRoot) return null;
  try {
    const npmReq = createRequire(join(npmRoot, "package.json"));
    const Config = npmReq("@npmcli/config");
    const defs = npmReq("@npmcli/config/lib/definitions");
    const pacote = npmReq("pacote");
    if (typeof pacote?.packument !== "function") {
      return null;
    }

    const cfg = new Config({
      npmPath: npmRoot,
      definitions: defs.definitions,
      shorthands: defs.shorthands,
      flatten: defs.flatten,
      argv: ["node", "npm"],
      env,
      cwd,
    });
    await cfg.load();

    const offline = cfg.get("offline") === true;
    const preferOffline = cfg.get("prefer-offline") === true;
    const cacheDir = cfg.get("cache");
    const packumentOptions = {
      ...cfg.flat,
      fullMetadata: false,
      preferOnline: !offline && !preferOffline,
      timeout: PACKUMENT_TIMEOUT_MS,
      retry: { retries: 1, minTimeout: 250, maxTimeout: 1000 },
    };
    if (typeof cacheDir === "string" && cacheDir.length > 0) {
      packumentOptions.cache = join(cacheDir, "_cacache");
    }

    const globalPrefix = cfg.globalPrefix;
    const globalRoot =
      typeof globalPrefix === "string" && globalPrefix.length > 0
        ? platform === "win32"
          ? join(globalPrefix, "node_modules")
          : join(globalPrefix, "lib", "node_modules")
        : "";

    return {
      globalRoot,
      async lookupLatest(packageName) {
        try {
          const packument = await pacote.packument(packageName, packumentOptions);
          const latest = packument?.["dist-tags"]?.latest;
          if (typeof latest === "string" && latest.trim().length > 0) {
            return { status: "ok", version: latest.trim() };
          }
          return { status: "fallback" };
        } catch (error) {
          if (error?.statusCode === 404 || error?.code === "E404") {
            return { status: "not_found" };
          }
          return { status: "fallback" };
        }
      },
    };
  } catch {
    return null;
  }
}

function runCommandCapture(command, args, { env = process.env, cwd = process.cwd(), timeoutMs = NPM_VIEW_TIMEOUT_MS } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      shell: process.platform === "win32" && /\.(?:cmd|bat)$/i.test(command),
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        child.kill();
      } catch {
        // Ignore already-exited child.
      }
    }, timeoutMs);
    timer.unref?.();

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code: 1, stdout, stderr: `${stderr}${error.message}\n` });
    });
    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({
        code: timedOut ? 124 : (code ?? 1),
        stdout,
        stderr: timedOut ? `${stderr}Command timed out after ${timeoutMs}ms\n` : stderr,
      });
    });
  });
}

function resolveCliCommand(name, platform = process.platform) {
  return platform === "win32" ? `${name}.cmd` : name;
}

export async function npmViewLatest(packageName, { env = process.env, cwd = process.cwd(), timeoutMs = NPM_VIEW_TIMEOUT_MS } = {}) {
  const npmCmd = resolveCliCommand("npm");
  const viewEnv = {
    ...env,
    npm_config_update_notifier: "false",
  };
  const result = await runCommandCapture(npmCmd, ["view", `${packageName}@latest`, "version"], {
    env: viewEnv,
    cwd,
    timeoutMs,
  });
  if (result.code !== 0) {
    return "";
  }
  let latest = "";
  for (const rawLine of result.stdout.split("\n")) {
    const line = rawLine.replace(/\r/g, "");
    if (line.length > 0) {
      latest = line;
    }
  }
  return latest;
}

async function resolveLegacyNpmGlobalRoot({ env = process.env, cwd = process.cwd() } = {}) {
  const npmCmd = resolveCliCommand("npm");
  const result = await runCommandCapture(npmCmd, ["root", "-g"], {
    env: { ...env, npm_config_update_notifier: "false" },
    cwd,
    timeoutMs: NPM_ROOT_TIMEOUT_MS,
  });
  if (result.code !== 0) {
    return "";
  }
  return result.stdout.replace(/\r/g, "").trim();
}

function formatDuration(seconds) {
  const clamped = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (hours > 0) {
    return `${hours}h${String(minutes).padStart(2, "0")}m${String(secs).padStart(2, "0")}s`;
  }
  if (minutes > 0) {
    return `${minutes}m${String(secs).padStart(2, "0")}s`;
  }
  return `${secs}s`;
}

function renderCheckProgress(current, total, startMs, stream = process.stdout) {
  if (total <= 0) return;
  const elapsedSeconds = Math.floor((Date.now() - startMs) / 1000);
  const remainingSeconds = current > 0 ? Math.floor((elapsedSeconds * (total - current)) / current) : 0;
  const percent = Math.floor((current * 100) / total);
  const filledWidth = Math.floor((current * PROGRESS_BAR_WIDTH) / total);
  const emptyWidth = PROGRESS_BAR_WIDTH - filledWidth;
  const filledBar = "#".repeat(filledWidth);
  const emptyBar = "-".repeat(emptyWidth);
  const pctStr = String(percent).padStart(3, " ");
  stream.write(
    `\rChecking package statuses: [${filledBar}${emptyBar}] ${pctStr}% (${current}/${total}) elapsed ${formatDuration(elapsedSeconds)}, left ${formatDuration(remainingSeconds)}`,
  );
}

/**
 * Discover local Pi package.json files under `rootDir` in category glob order.
 */
export function discoverLocalPackageJsonFiles(rootDir) {
  let entries;
  try {
    entries = readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const buckets = PACKAGE_CATEGORIES.map((category) => ({ ...category, items: [] }));
  for (const entry of entries) {
    const dirName = entry.name;
    const bucket = buckets.find((candidate) => dirName.startsWith(candidate.prefix));
    if (!bucket) continue;
    const dirPath = join(rootDir, dirName);
    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      try {
        isDir = statSync(dirPath).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (!isDir) continue;
    const pkgJsonPath = join(dirPath, "package.json");
    try {
      if (statSync(pkgJsonPath).isFile()) {
        bucket.items.push({ path: pkgJsonPath, kind: bucket.kind, dirName });
      }
    } catch {
      // Ignore directories without a readable package.json file.
    }
  }

  const discovered = [];
  for (const bucket of buckets) {
    bucket.items.sort((a, b) => (a.dirName < b.dirName ? -1 : a.dirName > b.dirName ? 1 : 0));
    discovered.push(...bucket.items);
  }
  return discovered;
}

function createSemaphore(limit) {
  const max = Math.max(1, limit);
  let active = 0;
  const queue = [];
  return async function runLimited(fn) {
    if (active >= max) {
      await new Promise((resolvePromise) => queue.push(resolvePromise));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = queue.shift();
      if (next) next();
    }
  };
}

function readManagedInstalledVersion(agentDir, packageName) {
  const managedPackageJsonPath = join(agentDir, "npm", "node_modules", ...packageName.split("/"), "package.json");
  if (!existsSync(managedPackageJsonPath)) {
    return { installedInManaged: false, installedVersion: "" };
  }
  try {
    const pkg = JSON.parse(readFileSync(managedPackageJsonPath, "utf8"));
    const installedVersion = typeof pkg?.version === "string" ? pkg.version : String(pkg?.version || "");
    return { installedInManaged: true, installedVersion };
  } catch {
    return { installedInManaged: true, installedVersion: "" };
  }
}

/**
 * Discover local packages, inspect Pi user state, and resolve npm latest versions.
 */
export async function runStatusCheck({
  rootDir,
  concurrency,
  concurrencyExplicit = false,
  showProgress = false,
  env = process.env,
  cwd = process.cwd(),
  progressStream = process.stdout,
  errorStream = process.stderr,
  npmViewImpl = npmViewLatest,
  legacyNpmRootImpl = resolveLegacyNpmGlobalRoot,
  inProcessNpmClientOverride,
  realNpmRootOverride,
}) {
  const discovered = discoverLocalPackageJsonFiles(rootDir);
  if (discovered.length === 0) {
    return { discoveredCount: 0, entries: [] };
  }

  const agentDir = resolveAgentDir(env);
  const settingsFile = join(agentDir, "settings.json");
  const configuredPackages = new Set();
  if (existsSync(settingsFile)) {
    let settings;
    try {
      settings = JSON.parse(readFileSync(settingsFile, "utf8"));
    } catch (error) {
      errorStream.write(`ERROR: could not parse Pi user settings at ${settingsFile}: ${error.message}\n`);
      return { fatalError: true };
    }
    const packages = Array.isArray(settings?.packages) ? settings.packages : [];
    for (const entry of packages) {
      const source = typeof entry === "string" ? entry : entry && typeof entry === "object" ? entry.source : null;
      const name = npmPackageName(source);
      if (name) configuredPackages.add(name);
    }
  }

  progressStream.write(`Discovered ${discovered.length} local Pi package(s) (extensions/skills/packages).\n`);
  const startMs = Date.now();
  if (showProgress) {
    renderCheckProgress(0, discovered.length, startMs, progressStream);
  } else {
    progressStream.write(
      `Checking package statuses (${discovered.length} packages, up to ${concurrency} concurrent npm queries)...\n`,
    );
  }

  const entries = discovered.map((item) => {
    let name = "";
    let version = "";
    try {
      const parsed = JSON.parse(readFileSync(item.path, "utf8"));
      if (typeof parsed?.name === "string" && parsed.name.length > 0) {
        name = parsed.name;
      }
      if (typeof parsed?.version === "string" && parsed.version.length > 0) {
        version = parsed.version;
      }
    } catch {
      // Handled via missing name/version warnings below.
    }
    const managedState = name
      ? readManagedInstalledVersion(agentDir, name)
      : { installedInManaged: false, installedVersion: "" };
    return {
      path: item.path,
      kind: item.kind,
      name,
      repoVersion: version,
      configured: name ? configuredPackages.has(name) : false,
      installedInManaged: managedState.installedInManaged,
      installedVersion: managedState.installedVersion,
      npmLatestVersion: "",
      skipReason: !name ? "missing_name" : !version ? "missing_version" : null,
    };
  });

  const queryableEntries = entries.filter((entry) => !entry.skipReason);
  const allowInProcessNpm = env.PI_NPM_DIRECT_FETCH !== "0";
  const npmRoot =
    realNpmRootOverride !== undefined
      ? realNpmRootOverride
      : allowInProcessNpm
        ? resolveRealNpmRoot({ env })
        : null;
  const npmClient =
    inProcessNpmClientOverride !== undefined
      ? inProcessNpmClientOverride
      : npmRoot && allowInProcessNpm
        ? await loadInProcessNpmClient(npmRoot, { cwd, env })
        : null;

  const needsLegacyLookup = queryableEntries.some((entry) => !entry.installedInManaged);
  const legacyNpmRootPromise = !needsLegacyLookup
    ? Promise.resolve("")
    : npmClient?.globalRoot
      ? Promise.resolve(npmClient.globalRoot)
      : legacyNpmRootImpl({ env, cwd }).catch(() => "");

  const fallbackConcurrency = concurrencyExplicit
    ? concurrency
    : Math.min(concurrency, MAX_DEFAULT_FALLBACK_SUBPROCESSES);
  const runNpmViewLimited = createSemaphore(fallbackConcurrency);

  let completedCount = entries.length - queryableEntries.length;
  let lastProgressRenderMs = 0;
  const updateProgress = (force = false) => {
    if (!showProgress) return;
    const now = Date.now();
    if (!force && now - lastProgressRenderMs < PROGRESS_THROTTLE_MS) return;
    lastProgressRenderMs = now;
    renderCheckProgress(completedCount, entries.length, startMs, progressStream);
  };
  if (completedCount > 0) {
    updateProgress(true);
  }

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), Math.max(1, queryableEntries.length));
  async function worker() {
    while (cursor < queryableEntries.length) {
      const entry = queryableEntries[cursor++];
      let resolvedVersion = "";
      let resolvedDefinitively = false;

      if (npmClient) {
        const lookup = await npmClient.lookupLatest(entry.name);
        if (lookup.status === "ok") {
          resolvedVersion = lookup.version;
          resolvedDefinitively = true;
        } else if (lookup.status === "not_found") {
          resolvedVersion = "";
          resolvedDefinitively = true;
        }
      }

      if (!resolvedDefinitively) {
        resolvedVersion = await runNpmViewLimited(() => npmViewImpl(entry.name, { env, cwd }));
      }

      entry.npmLatestVersion = resolvedVersion;
      completedCount++;
      updateProgress(completedCount === entries.length);
    }
  }

  await Promise.all([
    legacyNpmRootPromise,
    ...Array.from({ length: workerCount }, () => worker()),
  ]);

  if (showProgress) {
    renderCheckProgress(entries.length, entries.length, startMs, progressStream);
    progressStream.write("\n");
  }

  const legacyNpmRoot = await legacyNpmRootPromise;
  if (legacyNpmRoot) {
    for (const entry of queryableEntries) {
      if (entry.installedInManaged) continue;
      const legacyPackageJsonPath = join(legacyNpmRoot, ...entry.name.split("/"), "package.json");
      if (!existsSync(legacyPackageJsonPath)) continue;
      try {
        const parsed = JSON.parse(readFileSync(legacyPackageJsonPath, "utf8"));
        entry.installedVersion = typeof parsed?.version === "string" ? parsed.version : String(parsed?.version || "");
      } catch {
        entry.installedVersion = "";
      }
    }
  }

  return {
    discoveredCount: entries.length,
    agentDir,
    entries,
  };
}

function formatPassLine(packageName, actionDescription) {
  const padded = packageName.padEnd(61, " ");
  return `[PASS] ${padded} ${actionDescription}\n`;
}

function formatFailLine(packageName, exitCode) {
  const padded = packageName.padEnd(59, " ");
  return `[FAILED] ${padded} exit code ${exitCode}\n`;
}

async function runSinglePiInstall(item, logPath, { env = process.env, cwd = process.cwd() } = {}) {
  const piCmd = resolveCliCommand("pi");
  const result = await runCommandCapture(piCmd, ["install", `npm:${item.packageName}`], {
    env,
    cwd,
    timeoutMs: 10 * 60_000,
  });
  writeFileSync(logPath, `${result.stdout}${result.stderr}`, "utf8");
  return { ok: result.code === 0, exitCode: result.code, logPath };
}

function parseFailedCommandExitCode(error) {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/failed with code (\d+)/);
  return match ? Number(match[1]) : 1;
}

/**
 * Execute selected package installs/registrations.
 *
 * When real `@earendil-works/pi-coding-agent` is active on PATH (and sequential
 * mode is not forced), installs all selected packages in a single
 * `DefaultPackageManager.installNpmBatch` pass (preserving npm's full transitive
 * dependency repair semantics) and persists all entries via `SettingsManager`,
 * falling back to per-package `pi install` on batch failure so independent
 * packages still succeed and failing packages retain exact diagnostics.
 */
export async function runInstallPlan({
  items,
  agentDir,
  logDir,
  cwd = process.cwd(),
  env = process.env,
  stdout = process.stdout,
  piPackageDirOverride,
  singleInstallImpl = runSinglePiInstall,
}) {
  const outcomes = new Array(items.length);
  let logIndex = 0;
  const nextLogPath = () => join(logDir, `install-${logIndex++}.log`);

  const useSequential = env.PI_INSTALL_SEQUENTIAL === "1";
  const piPackageDir =
    piPackageDirOverride !== undefined
      ? piPackageDirOverride
      : useSequential
        ? null
        : resolveRealPiPackageDir({ env });

  let packageManager = null;
  let settingsManager = null;
  if (piPackageDir) {
    try {
      const [{ DefaultPackageManager }, { SettingsManager }] = await Promise.all([
        import(pathToFileURL(join(piPackageDir, "dist", "core", "package-manager.js")).href),
        import(pathToFileURL(join(piPackageDir, "dist", "core", "settings-manager.js")).href),
      ]);
      if (
        typeof SettingsManager?.create === "function" &&
        typeof DefaultPackageManager === "function" &&
        typeof DefaultPackageManager.prototype?.installNpmBatch === "function" &&
        typeof DefaultPackageManager.prototype?.addSourceToSettings === "function"
      ) {
        settingsManager = SettingsManager.create(cwd, agentDir, { projectTrusted: false });
        packageManager = new DefaultPackageManager({
          cwd,
          agentDir,
          settingsManager,
          commandOutput: "capture",
        });
      }
    } catch {
      packageManager = null;
      settingsManager = null;
    }
  }

  if (!packageManager || !settingsManager) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const res = await singleInstallImpl(item, nextLogPath(), { env, cwd });
      outcomes[i] = res;
      if (res.ok) {
        stdout.write(formatPassLine(item.packageName, item.actionDescription));
      } else {
        stdout.write(formatFailLine(item.packageName, res.exitCode));
      }
    }
    return buildInstallSummary(items, outcomes);
  }

  const allIndexes = items.map((_, index) => index);
  const fallbackIndexes = [];

  if (allIndexes.length > 0) {
    const uniqueNames = [...new Set(items.map((item) => item.packageName))];
    const specs = uniqueNames.map((name) => `${name}@latest`);
    try {
      await packageManager.installNpmBatch(specs, "user");

      const managedNodeModules = join(agentDir, "npm", "node_modules");
      const verifiedNames = [];
      const missingNames = new Set();
      for (const name of uniqueNames) {
        const pkgJsonPath = join(managedNodeModules, ...name.split("/"), "package.json");
        if (existsSync(pkgJsonPath)) {
          verifiedNames.push(name);
        } else {
          missingNames.add(name);
        }
      }

      if (verifiedNames.length > 0) {
        for (const name of verifiedNames) {
          packageManager.addSourceToSettings(`npm:${name}`, { local: false });
        }
        await settingsManager.flush();
        const settingsErrors = typeof settingsManager.drainErrors === "function" ? settingsManager.drainErrors() : [];
        if (settingsErrors.length > 0) {
          fallbackIndexes.push(...allIndexes);
        } else {
          for (const idx of allIndexes) {
            if (missingNames.has(items[idx].packageName)) {
              fallbackIndexes.push(idx);
            } else {
              outcomes[idx] = { ok: true, exitCode: 0, logPath: "" };
            }
          }
        }
      } else {
        fallbackIndexes.push(...allIndexes);
      }
    } catch (error) {
      if (uniqueNames.length === 1) {
        const exitCode = parseFailedCommandExitCode(error);
        const logPath = nextLogPath();
        writeFileSync(logPath, `${error instanceof Error ? error.message : String(error)}\n`, "utf8");
        for (const idx of allIndexes) {
          outcomes[idx] = { ok: false, exitCode, logPath };
        }
      } else {
        fallbackIndexes.push(...allIndexes);
      }
    }
  }

  if (fallbackIndexes.length > 0) {
    fallbackIndexes.sort((a, b) => a - b);
    for (const idx of fallbackIndexes) {
      const item = items[idx];
      outcomes[idx] = await singleInstallImpl(item, nextLogPath(), { env, cwd });
    }
  }

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const outcome = outcomes[i];
    if (outcome.ok) {
      stdout.write(formatPassLine(item.packageName, item.actionDescription));
    } else {
      stdout.write(formatFailLine(item.packageName, outcome.exitCode));
    }
  }

  return buildInstallSummary(items, outcomes);
}

function buildInstallSummary(items, outcomes) {
  const registered = [];
  const reinstalled = [];
  const updated = [];
  const newlyInstalled = [];
  const failed = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const outcome = outcomes[i];
    if (outcome.ok) {
      switch (item.resultCategory) {
        case "registered":
          registered.push(item.resultEntry);
          break;
        case "reinstalled":
          reinstalled.push(item.resultEntry);
          break;
        case "updated":
          updated.push(item.resultEntry);
          break;
        case "new":
          newlyInstalled.push(item.resultEntry);
          break;
      }
    } else {
      failed.push({
        packageName: item.packageName,
        exitCode: outcome.exitCode,
        logPath: outcome.logPath,
      });
    }
  }

  return { registered, reinstalled, updated, newlyInstalled, failed };
}

function sanitizeField(value) {
  return String(value ?? "").replace(/[\x1f\r\n]/g, " ");
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "status") {
    const [rootDir, concurrencyStr, concurrencyExplicitStr, showProgressStr, outputRecordsPath] = args;
    const concurrency = Number(concurrencyStr);
    const result = await runStatusCheck({
      rootDir,
      concurrency,
      concurrencyExplicit: concurrencyExplicitStr === "1",
      showProgress: showProgressStr === "1",
    });
    if (result.fatalError) {
      process.exit(1);
    }
    const lines = result.entries.map((entry) =>
      [
        sanitizeField(entry.path),
        sanitizeField(entry.kind),
        sanitizeField(entry.name),
        sanitizeField(entry.repoVersion),
        sanitizeField(entry.npmLatestVersion),
        entry.configured ? "1" : "0",
        sanitizeField(entry.installedVersion),
        sanitizeField(entry.skipReason ?? ""),
        "end",
      ].join(FIELD_SEP),
    );
    writeFileSync(outputRecordsPath, lines.length > 0 ? `${lines.join("\n")}\n` : "", "utf8");
    return;
  }

  if (command === "install") {
    const [planRecordsPath, logDir, summaryRecordsPath] = args;
    const raw = readFileSync(planRecordsPath, "utf8");
    const items = raw
      .split("\n")
      .filter((line) => line.length > 0)
      .map((line) => {
        const [
          packageName,
          resultCategory,
          resultEntry,
          actionDescription,
        ] = line.split(FIELD_SEP);
        return {
          packageName,
          resultCategory,
          resultEntry,
          actionDescription,
        };
      });
    const summary = await runInstallPlan({
      items,
      agentDir: resolveAgentDir(),
      logDir,
    });
    const summaryLines = [];
    for (const entry of summary.registered) summaryLines.push(["registered", sanitizeField(entry), "", "", "end"].join(FIELD_SEP));
    for (const entry of summary.newlyInstalled) summaryLines.push(["new", sanitizeField(entry), "", "", "end"].join(FIELD_SEP));
    for (const entry of summary.updated) summaryLines.push(["updated", sanitizeField(entry), "", "", "end"].join(FIELD_SEP));
    for (const entry of summary.reinstalled) summaryLines.push(["reinstalled", sanitizeField(entry), "", "", "end"].join(FIELD_SEP));
    for (const fail of summary.failed) {
      summaryLines.push(
        ["failed", sanitizeField(fail.packageName), String(fail.exitCode), sanitizeField(fail.logPath), "end"].join(
          FIELD_SEP,
        ),
      );
    }
    writeFileSync(summaryRecordsPath, summaryLines.length > 0 ? `${summaryLines.join("\n")}\n` : "", "utf8");
    return;
  }

  process.stderr.write(`ERROR: unknown helper command '${command ?? ""}'\n`);
  process.exit(2);
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isExecutedDirectly()) {
  main().catch((error) => {
    process.stderr.write(`ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
