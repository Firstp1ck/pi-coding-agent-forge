import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCTION_DIRS = ["bin", "lib", "public"];
const DEFAULT_CONCURRENCY = 4;
const PER_FILE_TIMEOUT_MS = 30_000;

function toPosixRelativePath(rootDir, fullPath) {
  return path.relative(rootDir, fullPath).split(path.sep).join("/");
}

async function walkDirectory(rootDir, currentDir, results) {
  let entries;
  try {
    entries = await readdir(currentDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }

  for (const entry of entries) {
    if (entry.name === "node_modules") continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await walkDirectory(rootDir, fullPath, results);
      continue;
    }
    if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".mjs"))) {
      results.push(toPosixRelativePath(rootDir, fullPath));
    }
  }
}

/**
 * Collects all production JS/MJS files under `bin/`, `lib/`, `public/`, and root `*.mjs`
 * (excluding `node_modules/`), returning sorted POSIX-style relative paths.
 */
export async function collectProductionJsFiles(rootDir = DEFAULT_ROOT_DIR) {
  const resolvedRoot = path.resolve(rootDir);
  const files = [];

  const rootEntries = await readdir(resolvedRoot, { withFileTypes: true });
  for (const entry of rootEntries) {
    if (entry.isFile() && entry.name.endsWith(".mjs")) {
      files.push(entry.name);
    }
  }

  for (const dirName of PRODUCTION_DIRS) {
    await walkDirectory(resolvedRoot, path.join(resolvedRoot, dirName), files);
  }

  return files.sort();
}

function runNodeCheck(filePath) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--check", filePath],
      { timeout: PER_FILE_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ ok: true });
          return;
        }
        resolve({
          ok: false,
          status: typeof error.code === "number" ? error.code : null,
          signal: error.signal ?? null,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
          error: error.message,
        });
      },
    );
  });
}

/**
 * Runs `node --check` on every collected production JS/MJS file under `rootDir`.
 */
export async function checkSyntax(rootDir = DEFAULT_ROOT_DIR, { concurrency = DEFAULT_CONCURRENCY } = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const files = await collectProductionJsFiles(resolvedRoot);
  const failures = [];
  const workerCount = Math.max(1, Math.min(concurrency, files.length || 1));
  let nextIndex = 0;

  async function worker() {
    while (nextIndex < files.length) {
      const index = nextIndex++;
      const relativeFile = files[index];
      const fullPath = path.join(resolvedRoot, ...relativeFile.split("/"));
      const outcome = await runNodeCheck(fullPath);
      if (!outcome.ok) {
        failures.push({ file: relativeFile, ...outcome });
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  failures.sort((a, b) => a.file.localeCompare(b.file));

  return {
    rootDir: resolvedRoot,
    files,
    checkedCount: files.length,
    failures,
    ok: failures.length === 0,
  };
}

const isMainModule = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const result = await checkSyntax();
  if (!result.ok) {
    for (const failure of result.failures) {
      const detail = (failure.stderr || failure.stdout || failure.error || "unknown syntax error").trim();
      console.error(`syntax-check failed: ${failure.file}\n${detail}`);
    }
    console.error(`\nsyntax-check: ${result.failures.length}/${result.checkedCount} file(s) failed`);
    process.exit(1);
  }
  console.log(`syntax-check: verified ${result.checkedCount} files`);
}
