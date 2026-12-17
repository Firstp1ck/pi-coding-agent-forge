import path from "node:path";
import { resolveNpmCommandInvocation } from "../npm-command.mjs";

function pathApiForPlatform(platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

function lastNonEmptyLine(text) {
  return String(text || "").trim().split(/\r?\n/).filter(Boolean).at(-1) || "";
}

function isAbsentCommandResult(result) {
  if (!result || typeof result !== "object") return true;
  if (result.errorCode === "ENOENT" || result.errorCode === "ENOTDIR") return true;
  // A spawn error with no exit code and no timeout means the executable could
  // not be launched (absent or unexecutable), so it contributes no roots.
  if (result.error && result.exitCode === undefined && !result.timedOut) return true;
  return false;
}

/**
 * Probe npm's global `node_modules` directory without throwing on absent or
 * failing npm installations.
 */
export async function probeNpmGlobalNodeModulesRoot({
  runCommand,
  resolveNpmInvocation = resolveNpmCommandInvocation,
  timeoutMs = 10_000,
  maxOutputLength = 8_000,
} = {}) {
  const invocation = resolveNpmInvocation(["root", "-g"]);
  const result = await runCommand(invocation.command, invocation.args, { timeoutMs, maxOutputLength });
  if (!result || result.exitCode !== 0 || result.timedOut || result.error) return null;
  return lastNonEmptyLine(result.stdout) || null;
}

/**
 * Probe Bun's global `node_modules` directories with a single `bun pm bin -g`
 * call (no separate `bun --version` existence probe).
 *
 * Contract:
 * - Absent executable (spawn `ENOENT`/`ENOTDIR`/launch error): returns `[]`.
 * - Executable present but `bun pm bin -g` exits non-zero or times out: keeps
 *   Bun's default global root (`<homeDir>/.bun/install/global/node_modules`).
 * - Executable present and exits 0: returns the default global root plus the
 *   reported bin parent's `install/global/node_modules` (deduplicated).
 */
export async function probeBunGlobalNodeModulesRoots({
  runCommand,
  homeDir,
  platform = process.platform,
  bunCommand = "bun",
  timeoutMs = 10_000,
  maxOutputLength = 8_000,
} = {}) {
  const pathApi = pathApiForPlatform(platform);
  const binResult = await runCommand(bunCommand, ["pm", "bin", "-g"], { timeoutMs, maxOutputLength });
  if (isAbsentCommandResult(binResult)) return [];

  const roots = [];
  const seen = new Set();
  const add = (candidate) => {
    if (!candidate) return;
    const normalized = pathApi.resolve(candidate);
    const key = platform === "win32" ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) return;
    seen.add(key);
    roots.push(normalized);
  };

  if (homeDir) {
    add(pathApi.join(homeDir, ".bun", "install", "global", "node_modules"));
  }
  if (binResult.exitCode === 0 && !binResult.timedOut && !binResult.error) {
    const binDir = lastNonEmptyLine(binResult.stdout);
    if (binDir) {
      add(pathApi.join(pathApi.dirname(binDir), "install", "global", "node_modules"));
    }
  }
  return roots;
}

/**
 * Resolve optional-feature `node_modules` roots with parallel npm and Bun
 * probes while preserving deterministic priority order: static roots, then
 * npm global root, then Bun global roots.
 */
export async function resolveOptionalPackageNodeModulesRoots({
  staticRoots = [],
  runCommand,
  resolveNpmInvocation = resolveNpmCommandInvocation,
  homeDir,
  platform = process.platform,
  bunCommand = "bun",
  timeoutMs = 10_000,
  maxOutputLength = 8_000,
} = {}) {
  const pathApi = pathApiForPlatform(platform);
  const roots = [];
  const seen = new Set();
  const add = (root) => {
    if (!root) return;
    const normalized = pathApi.resolve(root);
    const key = platform === "win32" ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) return;
    seen.add(key);
    roots.push(normalized);
  };

  for (const root of staticRoots) add(root);

  const [npmGlobalRoot, bunRoots] = await Promise.all([
    probeNpmGlobalNodeModulesRoot({ runCommand, resolveNpmInvocation, timeoutMs, maxOutputLength }),
    probeBunGlobalNodeModulesRoots({ runCommand, homeDir, platform, bunCommand, timeoutMs, maxOutputLength }),
  ]);

  if (npmGlobalRoot) add(npmGlobalRoot);
  for (const bunRoot of bunRoots) add(bunRoot);
  return roots;
}
