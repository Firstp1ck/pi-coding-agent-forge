import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectProductionJsFiles } from "./syntax-check.mjs";

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = path.join(PACKAGE_ROOT, "public");
const CACHE_NAME_PATTERN = /^pi-webui-pwa-v\d+$/;

async function listPublicFiles(baseDir, currentDir = baseDir, results = []) {
  const entries = await readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await listPublicFiles(baseDir, fullPath, results);
      continue;
    }
    if (entry.isFile()) {
      results.push(path.relative(baseDir, fullPath).split(path.sep).join("/"));
    }
  }
  return results.sort();
}

export function parseServiceWorkerManifest(serviceWorkerSource) {
  const cleaned = stripJsComments(serviceWorkerSource);
  const cacheNameMatch = cleaned.match(/\bconst\s+CACHE_NAME\s*=\s*(["'])([^"']+)\1\s*;/);
  const cacheName = cacheNameMatch ? cacheNameMatch[2] : null;

  const appShellMatch = cleaned.match(/\bconst\s+APP_SHELL\s*=\s*\[([\s\S]*?)\]\s*;/);
  if (!appShellMatch) {
    return { cacheName, appShell: null };
  }

  const body = appShellMatch[1];
  const entries = [];
  const itemPattern = /(["'])([^"'\r\n]+)\1/g;
  for (const match of body.matchAll(itemPattern)) {
    entries.push(match[2]);
  }
  return { cacheName, appShell: entries };
}

export function extractIndexHtmlAssetRefs(indexHtmlSource) {
  const refs = [];
  const attrPattern = /\b(src|href|data-app-src)\s*=\s*(["'])(\/[^"']*)\2/gi;
  for (const match of indexHtmlSource.matchAll(attrPattern)) {
    const attr = match[1].toLowerCase();
    const raw = match[3];
    if (raw.startsWith("//") || raw.startsWith("/api/")) continue;
    const pathname = raw.split(/[?#]/, 1)[0];
    if (!pathname || pathname === "/") continue;
    refs.push({ attr, raw, pathname });
  }
  return refs;
}

/**
 * Strips JS line/block comments while preserving string literals so commented-out
 * import statements do not produce false positives.
 */
function stripJsComments(source) {
  let out = "";
  let i = 0;
  let state = "code";
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (state === "code") {
      if (ch === "/" && next === "/") {
        state = "line-comment";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "/" && next === "*") {
        state = "block-comment";
        out += "  ";
        i += 2;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        state = ch;
        out += ch;
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }
    if (state === "line-comment") {
      if (ch === "\n") {
        state = "code";
        out += "\n";
      } else {
        out += " ";
      }
      i += 1;
      continue;
    }
    if (state === "block-comment") {
      if (ch === "*" && next === "/") {
        state = "code";
        out += "  ";
        i += 2;
      } else {
        out += ch === "\n" ? "\n" : " ";
        i += 1;
      }
      continue;
    }
    // Inside a single-, double-, or template-quoted string literal.
    if (ch === "\\") {
      out += ch + (next ?? "");
      i += next !== undefined ? 2 : 1;
      continue;
    }
    if (ch === state) {
      state = "code";
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function extractLocalStaticImports(moduleSource) {
  const cleaned = stripJsComments(moduleSource);
  const specifiers = [];
  const staticImportPattern =
    /(?:^|[;\n])\s*(?:import|export)\s+(?:(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^}]*\}|[A-Za-z_$][\w$]*(?:\s*,\s*(?:\*\s+as\s+[A-Za-z_$][\w$]*|\{[^}]*\}))?)\s+from\s+)?(["'])(\.\.?\/[^"'\r\n]+)\1/g;
  for (const match of cleaned.matchAll(staticImportPattern)) {
    specifiers.push(match[2]);
  }
  return specifiers;
}

export function validateAssetManifestCoherence({ serviceWorkerSource, indexHtmlSource, publicFiles, moduleSources }) {
  const errors = [];
  const { cacheName, appShell } = parseServiceWorkerManifest(serviceWorkerSource);

  if (!cacheName || !CACHE_NAME_PATTERN.test(cacheName)) {
    errors.push(`service-worker.js CACHE_NAME must match ${CACHE_NAME_PATTERN}; got ${JSON.stringify(cacheName)}`);
  }

  if (!Array.isArray(appShell) || appShell.length === 0) {
    errors.push("service-worker.js must declare a non-empty APP_SHELL array");
  }

  const shellEntries = Array.isArray(appShell) ? appShell : [];
  const seenShell = new Set();
  const duplicateShell = new Set();
  for (const entry of shellEntries) {
    if (seenShell.has(entry)) duplicateShell.add(entry);
    seenShell.add(entry);
  }
  for (const dup of duplicateShell) {
    errors.push(`APP_SHELL contains duplicate entry: ${dup}`);
  }
  if (!seenShell.has("/")) {
    errors.push('APP_SHELL must include "/"');
  }

  const publicFileSet = new Set(publicFiles);
  for (const file of publicFiles) {
    if (file === "service-worker.js") continue;
    const expectedPath = `/${file}`;
    if (!seenShell.has(expectedPath)) {
      errors.push(`public/${file} is missing from APP_SHELL`);
    }
  }

  for (const entry of seenShell) {
    if (entry === "/") continue;
    if (!entry.startsWith("/")) {
      errors.push(`APP_SHELL entry must start with "/": ${entry}`);
      continue;
    }
    const relativePublicPath = entry.slice(1);
    if (relativePublicPath === "service-worker.js") {
      errors.push("APP_SHELL should not precache /service-worker.js");
      continue;
    }
    if (!publicFileSet.has(relativePublicPath)) {
      errors.push(`APP_SHELL entry ${entry} does not exist under public/`);
    }
  }

  const localImports = [];
  for (const [moduleFile, source] of Object.entries(moduleSources)) {
    const importerDir = path.posix.dirname(moduleFile);
    const specifiers = extractLocalStaticImports(source);
    for (const specifier of specifiers) {
      const targetRelative = path.posix.normalize(
        importerDir === "." ? specifier : path.posix.join(importerDir, specifier),
      );
      localImports.push({ from: moduleFile, specifier, target: targetRelative });
      if (!publicFileSet.has(targetRelative)) {
        errors.push(`static import ${specifier} in public/${moduleFile} does not resolve to public/${targetRelative}`);
      }
      if (!seenShell.has(`/${targetRelative}`)) {
        errors.push(`static import ${specifier} in public/${moduleFile} resolves to /${targetRelative}, which is missing from APP_SHELL`);
      }
    }
  }

  const indexAssetRefs = extractIndexHtmlAssetRefs(indexHtmlSource);
  for (const ref of indexAssetRefs) {
    const relativePublicPath = ref.pathname.slice(1);
    if (!publicFileSet.has(relativePublicPath)) {
      errors.push(`index.html ${ref.attr}="${ref.raw}" does not resolve to public/${relativePublicPath}`);
    }
    if (!seenShell.has(ref.pathname)) {
      errors.push(`index.html ${ref.attr}="${ref.raw}" resolves to ${ref.pathname}, which is missing from APP_SHELL`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    cacheName,
    appShell: shellEntries,
    localImports,
    indexAssetRefs,
  };
}

// 1. Verify live public/ asset manifest coherence.
const publicFiles = await listPublicFiles(PUBLIC_DIR);
const [serviceWorkerSource, indexHtmlSource] = await Promise.all([
  readFile(path.join(PUBLIC_DIR, "service-worker.js"), "utf8"),
  readFile(path.join(PUBLIC_DIR, "index.html"), "utf8"),
]);

const jsModuleFiles = publicFiles.filter((file) => file.endsWith(".js") || file.endsWith(".mjs"));
const moduleSources = Object.fromEntries(
  await Promise.all(
    jsModuleFiles.map(async (file) => [file, await readFile(path.join(PUBLIC_DIR, ...file.split("/")), "utf8")]),
  ),
);

const liveResult = validateAssetManifestCoherence({
  serviceWorkerSource,
  indexHtmlSource,
  publicFiles,
  moduleSources,
});
assert.equal(liveResult.ok, true, `Live asset manifest coherence failed:\n- ${liveResult.errors.join("\n- ")}`);
assert.ok(liveResult.localImports.length > 0, "expected static ES imports under public/");
assert.ok(liveResult.indexAssetRefs.length > 0, "expected local asset references in public/index.html");

// 2. Negative control: removing an imported module from APP_SHELL must fail coherence.
const sampleImport = liveResult.localImports[0];
const sampleImportEntry = `/${sampleImport.target}`;
const mutatedSwMissingImport = serviceWorkerSource.replace(
  new RegExp(`\\s*["']${sampleImportEntry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'],?`),
  "",
);
assert.notEqual(mutatedSwMissingImport, serviceWorkerSource, "negative control must actually remove the APP_SHELL entry");
const missingImportResult = validateAssetManifestCoherence({
  serviceWorkerSource: mutatedSwMissingImport,
  indexHtmlSource,
  publicFiles,
  moduleSources,
});
assert.equal(missingImportResult.ok, false, "removing an imported module from APP_SHELL must fail coherence validation");
assert.ok(
  missingImportResult.errors.some((message) => message.includes(sampleImportEntry) && message.includes("APP_SHELL")),
  `expected missing-import error to mention ${sampleImportEntry} and APP_SHELL; got: ${missingImportResult.errors.join("; ")}`,
);

// Additional negative controls: duplicate APP_SHELL entry, invalid CACHE_NAME, missing index.html asset.
const mutatedSwDuplicate = serviceWorkerSource.replace('"/app.js",', '"/app.js",\n  "/app.js",');
const duplicateResult = validateAssetManifestCoherence({
  serviceWorkerSource: mutatedSwDuplicate,
  indexHtmlSource,
  publicFiles,
  moduleSources,
});
assert.equal(duplicateResult.ok, false, "duplicate APP_SHELL entry must fail coherence validation");
assert.ok(duplicateResult.errors.some((message) => message.includes("duplicate entry: /app.js")));

const mutatedSwBadCache = serviceWorkerSource.replace(/const CACHE_NAME = "pi-webui-pwa-v\d+";/, 'const CACHE_NAME = "invalid-cache";');
const badCacheResult = validateAssetManifestCoherence({
  serviceWorkerSource: mutatedSwBadCache,
  indexHtmlSource,
  publicFiles,
  moduleSources,
});
assert.equal(badCacheResult.ok, false, "malformed CACHE_NAME must fail coherence validation");

const mutatedHtmlBrokenRef = indexHtmlSource.replace('href="/favicon.svg"', 'href="/nonexistent-asset.svg?v=1"');
const brokenRefResult = validateAssetManifestCoherence({
  serviceWorkerSource,
  indexHtmlSource: mutatedHtmlBrokenRef,
  publicFiles,
  moduleSources,
});
assert.equal(brokenRefResult.ok, false, "missing index.html asset must fail coherence validation");

// 3. Verify syntax walker covers production entrypoints across bin/, lib/, public/, and root.
const productionJsFiles = await collectProductionJsFiles(PACKAGE_ROOT);
for (const requiredFile of [
  "public/service-worker.js",
  "lib/update/plan.mjs",
  "public/app.js",
  "bin/pi-webui.mjs",
  "webui-rpc-helper.mjs",
  "omp-webui-rpc-helper.mjs",
]) {
  assert.ok(
    productionJsFiles.includes(requiredFile),
    `collectProductionJsFiles must cover ${requiredFile}`,
  );
}
assert.ok(
  productionJsFiles.every((file) => !file.includes("node_modules/")),
  "collectProductionJsFiles must exclude node_modules",
);

console.log(
  `asset-manifest-coherence passed (${liveResult.appShell.length} APP_SHELL entries, ${liveResult.localImports.length} static imports, ${liveResult.indexAssetRefs.length} HTML refs, ${productionJsFiles.length} syntax-checked JS/MJS files)`,
);
