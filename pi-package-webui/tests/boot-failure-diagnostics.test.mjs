import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [html, app, serviceWorker] = await Promise.all([
  readFile(join(root, "public", "index.html"), "utf8"),
  readFile(join(root, "public", "app.js"), "utf8"),
  readFile(join(root, "public", "service-worker.js"), "utf8"),
]);

const loaderMatch = html.match(/<script id="webuiBootLoader"[^>]*>([\s\S]*?)<\/script>/);
assert.ok(loaderMatch, "index.html should contain the inline WebUI boot loader");
const loaderSource = loaderMatch[1];

class FakeElement {
  constructor(values = {}) {
    Object.assign(this, values);
    this.listeners = new Map();
    this.hidden ??= true;
    this.value ??= "";
    this.textContent ??= "";
  }

  addEventListener(name, listener) {
    this.listeners.set(name, listener);
  }

  focus() {}
  select() { this.selected = true; }
}

class FakeResponse {
  constructor(url, status, { type = "text/plain", text = "", json = null } = {}) {
    this.url = url;
    this.status = status;
    this.ok = status >= 200 && status < 300;
    this._text = text;
    this._json = json;
    this.headers = { get: (name) => name.toLowerCase() === "content-type" ? type : null };
    this.body = { cancel: async () => {} };
  }

  clone() { return new FakeResponse(this.url, this.status, { type: this.headers.get("content-type"), text: this._text, json: this._json }); }
  async text() { return this._text; }
  async json() { return this._json; }
}

function makeEnvironment({
  importApp,
  stylesheetLoaded = true,
  stylesheetStatus = 200,
  workflowModuleStatus = 404,
  manifestStatus = 200,
  manifestText = '{"name":"Pi Web UI"}',
  hangingHealth = false,
  appSourceText = null,
  customFetch = null,
  virtualClock = false,
} = {}) {
  const elements = {
    panel: new FakeElement({ hidden: true }),
    reason: new FakeElement(),
    report: new FakeElement({ value: "Collecting diagnostics…" }),
    copy: new FakeElement(),
    reload: new FakeElement(),
    classic: new FakeElement(),
    copyStatus: new FakeElement(),
  };
  const styleLink = new FakeElement({ href: "http://127.0.0.1:31415/styles.css?v=1", sheet: stylesheetLoaded ? {} : null });
  const listeners = new Map();
  const timers = new Map();
  let timerId = 0;
  let nowMs = 1_700_000_000_000;
  let copied = "";
  let reloaded = false;
  const fetchCalls = [];

  class VirtualDate extends Date {
    constructor(...args) {
      super(...(args.length ? args : [nowMs]));
    }
    static now() { return nowMs; }
  }

  const location = {
    href: "http://127.0.0.1:31415/?pin=SUPERSECRET#private",
    origin: "http://127.0.0.1:31415",
    reload() { reloaded = true; },
  };
  const window = {
    location,
    __PI_WEBUI_BOOT_IMPORT__: importApp,
    addEventListener(name, listener) { listeners.set(name, listener); },
    removeEventListener(name) { listeners.delete(name); },
  };
  const document = {
    currentScript: new FakeElement({ dataset: { appSrc: "/app.js?v=1" } }),
    readyState: "complete",
    querySelector(selector) {
      return {
        "#webuiBootFailurePanel": elements.panel,
        "#webuiBootFailureReason": elements.reason,
        "#webuiBootFailureReport": elements.report,
        "#copyWebuiBootFailureReportButton": elements.copy,
        "#reloadWebuiAfterBootFailureButton": elements.reload,
        "#classicWebuiAfterBootFailureLink": elements.classic,
        "#webuiBootFailureCopyStatus": elements.copyStatus,
        'link[rel="stylesheet"]': styleLink,
      }[selector] || null;
    },
    execCommand() { return true; },
  };

  async function fetch(input, init) {
    const url = String(input);
    fetchCalls.push(url);
    if (customFetch) {
      const handled = customFetch(url, init);
      if (handled !== undefined) return handled;
    }
    if (url.includes("/api/health")) {
      if (hangingHealth) return new Promise(() => {});
      return new FakeResponse(url, 200, { type: "application/json", json: { ok: true, webuiVersion: "0.7.6", remoteAuthPin: "1234" } });
    }
    if (url.includes("/app.js")) {
      return new FakeResponse(url, 200, {
        type: "text/javascript",
        text: appSourceText ?? 'import "./workflow-status-stack.mjs";\nimport "./fast-output-live.mjs";',
      });
    }
    if (url.includes("workflow-status-stack.mjs")) return new FakeResponse(url, workflowModuleStatus, { type: workflowModuleStatus === 200 ? "text/javascript" : "application/json" });
    if (url.includes("fast-output-live.mjs")) return new FakeResponse(url, 200, { type: "text/javascript" });
    if (url.includes("manifest.webmanifest")) return new FakeResponse(url, manifestStatus, { type: manifestStatus === 200 ? "application/manifest+json" : "text/html", text: manifestText });
    if (url.includes("styles.css")) return new FakeResponse(url, stylesheetStatus, { type: "text/css" });
    return new FakeResponse(url, 404);
  }

  const context = {
    window,
    document,
    navigator: {
      userAgent: "Boot diagnostics test browser",
      clipboard: { async writeText(value) { copied = value; } },
    },
    fetch,
    URL,
    Error,
    Date: virtualClock ? VirtualDate : Date,
    Promise,
    console,
    setTimeout(callback, delay = 0) {
      const id = ++timerId;
      timers.set(id, { callback, dueAt: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
  };

  return {
    context,
    elements,
    listeners,
    timers,
    fetchCalls,
    fireTimers() {
      for (const [id, entry] of [...timers]) {
        timers.delete(id);
        entry.callback();
      }
    },
    async advanceTime(ms) {
      const target = nowMs + ms;
      while (true) {
        let nextId = null;
        let nextEntry = null;
        for (const [id, entry] of timers) {
          if (entry.dueAt <= target && (!nextEntry || entry.dueAt < nextEntry.dueAt)) {
            nextId = id;
            nextEntry = entry;
          }
        }
        if (!nextEntry) break;
        nowMs = nextEntry.dueAt;
        timers.delete(nextId);
        nextEntry.callback();
        await settleAsyncWork();
      }
      nowMs = target;
    },
    copied: () => copied,
    reloaded: () => reloaded,
  };
}

async function settleAsyncWork() {
  for (let index = 0; index < 8; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

const missingModule = makeEnvironment({
  importApp: async () => { throw new Error("Failed to fetch dynamically imported module: http://127.0.0.1:31415/workflow-status-stack.mjs?pin=SUPERSECRET"); },
});
vm.runInNewContext(loaderSource, missingModule.context, { filename: "webui-boot-loader.js" });
await settleAsyncWork();
assert.equal(missingModule.elements.panel.hidden, false, "a rejected app import should expose the boot-failure panel");
assert.equal(new URL(missingModule.elements.classic.href).searchParams.get("shell"), "classic");
assert.equal(new URL(missingModule.elements.classic.href).searchParams.get("pin"), "SUPERSECRET");
assert.equal(new URL(missingModule.elements.classic.href).hash, "#private");
assert.match(missingModule.elements.report.value, /Pi Web UI startup failure/);
assert.match(missingModule.elements.report.value, /Diagnosis[\s\S]*Summary: Missing startup module: \/workflow-status-stack\.mjs \(HTTP 404\)\./, "the diagnosis should name the actual missing transitive import before the full checks list");
assert.match(missingModule.elements.report.value, /Likely cause: The backend is healthy, but the running server's static asset allowlist is out of sync with app\.js\./);
assert.match(missingModule.elements.report.value, /Browser note: a transitive import failure may be reported as app\.js/);
assert.match(missingModule.elements.report.value, /Failing checks[\s\S]*HTTP 404 application\/json/, "the report should isolate failing probes");
assert.match(missingModule.elements.report.value, /Recheck the failing asset: curl -i http:\/\/127\.0\.0\.1:31415\/workflow-status-stack\.mjs/);
assert.match(missingModule.elements.report.value, /backend health: HTTP 200 application\/json \(ok=true, webuiVersion=0\.7\.6\)/);
assert.equal(missingModule.elements.reason.textContent, "Missing startup module: /workflow-status-stack.mjs (HTTP 404).", "the visible summary should expose the diagnosed file without requiring report inspection");
assert.match(missingModule.elements.report.value, /\/webui-status detailed/);
assert.doesNotMatch(missingModule.elements.report.value, /SUPERSECRET|remoteAuthPin|1234/, "diagnostics must omit URL secrets and unselected health fields");
await missingModule.elements.copy.listeners.get("click")();
assert.equal(missingModule.copied(), missingModule.elements.report.value, "Copy troubleshooting report should copy the complete generated report");
assert.equal(missingModule.elements.copyStatus.textContent, "Troubleshooting report copied.");
missingModule.elements.reload.listeners.get("click")();
assert.equal(missingModule.reloaded(), true, "Reload page should remain available without app.js");

const successfulBoot = makeEnvironment({ importApp: async () => ({}) });
vm.runInNewContext(loaderSource, successfulBoot.context, { filename: "webui-boot-loader.js" });
await settleAsyncWork();
assert.equal(successfulBoot.elements.panel.hidden, true, "a successful app import should keep the failure panel hidden");
assert.equal(successfulBoot.timers.size, 0, "successful startup should cancel the watchdog");
assert.equal(successfulBoot.listeners.has("error"), false, "successful startup should remove temporary global error capture");
assert.equal(successfulBoot.fetchCalls.length, 0, "successful startup must not trigger diagnostic network requests");

const stylesheetFailure = makeEnvironment({ importApp: async () => ({}), stylesheetLoaded: false, stylesheetStatus: 404, workflowModuleStatus: 200 });
vm.runInNewContext(loaderSource, stylesheetFailure.context, { filename: "webui-boot-loader.js" });
await settleAsyncWork();
assert.equal(stylesheetFailure.elements.panel.hidden, false, "a missing critical stylesheet should expose the boot-failure panel");
assert.match(stylesheetFailure.elements.report.value, /Critical stylesheet returned HTTP 404/);

const syntaxFailureWithManifestNoise = makeEnvironment({
  importApp: async () => {
    const error = new Error("Unexpected token '}'");
    error.name = "SyntaxError";
    throw error;
  },
  workflowModuleStatus: 200,
  manifestText: "<!doctype html><title>wrong response</title>",
});
vm.runInNewContext(loaderSource, syntaxFailureWithManifestNoise.context, { filename: "webui-boot-loader.js" });
await settleAsyncWork();
assert.match(syntaxFailureWithManifestNoise.elements.reason.textContent, /JavaScript failed during startup: SyntaxError: Unexpected token/);
assert.match(syntaxFailureWithManifestNoise.elements.report.value, /entry module: HTTP 200 text\/javascript/);
assert.match(syntaxFailureWithManifestNoise.elements.report.value, /optional web manifest: HTTP 200 application\/manifest\+json.*invalid JSON/);
assert.match(syntaxFailureWithManifestNoise.elements.report.value, /web manifest has a separate problem.*does not execute or block app\.js startup/i, "manifest parse noise should be identified as non-blocking");

const stalledBoot = makeEnvironment({
  importApp: async () => new Promise(() => {}),
  workflowModuleStatus: 200,
});
vm.runInNewContext(loaderSource, stalledBoot.context, { filename: "webui-boot-loader.js" });
stalledBoot.fireTimers();
await settleAsyncWork();
assert.match(stalledBoot.elements.reason.textContent, /WebUI startup stalled even though the current HTTP checks succeeded/);
assert.match(stalledBoot.elements.report.value, /Error: Error: Startup watchdog timed out/);

const hangingDiagnostic = makeEnvironment({
  importApp: async () => { throw new Error("Startup module failed before diagnostics"); },
  workflowModuleStatus: 200,
  hangingHealth: true,
});
vm.runInNewContext(loaderSource, hangingDiagnostic.context, { filename: "webui-boot-loader.js" });
await settleAsyncWork();
hangingDiagnostic.fireTimers();
await settleAsyncWork();
assert.equal(hangingDiagnostic.elements.panel.hidden, false, "the failure panel should remain usable while a diagnostic request hangs");
assert.doesNotMatch(hangingDiagnostic.elements.report.value, /Collecting diagnostics/, "bounded probes must always replace the collecting placeholder");
assert.match(hangingDiagnostic.elements.reason.textContent, /diagnostic check timed out while probing \/api\/health/i);
assert.match(hangingDiagnostic.elements.report.value, /backend health: diagnostic timed out after 3 seconds/);

const startupModuleNames = [...new Set([...app.matchAll(/(?:\bfrom\s+|\bimport\s*(?:\(\s*)?)["']\.\/([^"'?]+)(?:\?[^"']*)?["']/g)].map((match) => match[1]))];
assert.ok(startupModuleNames.length > 24, "app.js currently has more than 24 direct imports so late-import coverage must be guarded");
for (const moduleName of startupModuleNames) {
  assert.ok(serviceWorker.includes(`"/${moduleName}"`), `the PWA app shell should include every app.js startup module: ${moduleName}`);
}
assert.match(serviceWorker, /pi-webui-pwa-v\d+/, "the app-shell cache should retain a versioned identity");
assert.match(html, /id="webuiBootLoader"[^>]*data-app-src="\/app\.js(?:\?v=\d+)?"/, "the inline loader should own app module startup");
assert.doesNotMatch(html, /<script type="module" src="\/app\.js/, "the app module should not bypass the guarded loader");

// Regression: late direct imports in actual app.js (beyond the historical 24-import cutoff,
// including both mid-list imports such as Settings and the very last direct import) must be
// probed with bounded concurrency, prioritized in the bounded report, and sanitized.
for (const targetModule of [startupModuleNames[32], startupModuleNames.at(-1)]) {
  assert.ok(targetModule, "expected a late direct import in app.js");
  let inFlightImports = 0;
  let maxConcurrentImports = 0;
  const probedImportPaths = [];
  const lateMissing = makeEnvironment({
    importApp: async () => {
      throw new Error(`TypeError: Failed to fetch dynamically imported module: http://127.0.0.1:31415/app.js?pin=LATESECRET#frag`);
    },
    appSourceText: app,
    manifestStatus: 500,
    manifestText: "broken manifest",
    customFetch(url) {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/health" || parsed.pathname === "/app.js" || parsed.pathname === "/manifest.webmanifest" || parsed.pathname === "/styles.css") {
        return undefined;
      }
      probedImportPaths.push(parsed.pathname);
      inFlightImports += 1;
      maxConcurrentImports = Math.max(maxConcurrentImports, inFlightImports);
      return Promise.resolve().then(() => {
        inFlightImports -= 1;
        if (parsed.pathname === `/${targetModule}`) {
          return new FakeResponse(url, 404, { type: "text/plain" });
        }
        return new FakeResponse(url, 200, { type: "text/javascript" });
      });
    },
  });
  vm.runInNewContext(loaderSource, lateMissing.context, { filename: "webui-boot-loader.js" });
  await settleAsyncWork();
  assert.equal(lateMissing.elements.panel.hidden, false, `missing late import /${targetModule} should expose boot failure panel`);
  assert.equal(probedImportPaths.length, startupModuleNames.length, `all ${startupModuleNames.length} current direct imports in app.js must be probed without a hidden cutoff`);
  assert.ok(maxConcurrentImports >= 1 && maxConcurrentImports <= 6, `import probe concurrency must stay bounded (observed ${maxConcurrentImports})`);
  assert.equal(lateMissing.elements.reason.textContent, `Missing startup module: /${targetModule} (HTTP 404).`, `late missing import /${targetModule} should be surfaced in the visible summary`);
  assert.match(lateMissing.elements.report.value, new RegExp(`Failing checks[\\s\\S]*HTTP 404 text/plain — http://127\\.0\\.0\\.1:31415/${targetModule.replaceAll(".", "\\.")}`), `late missing import /${targetModule} must appear in Failing checks`);
  const allChecksSection = lateMissing.elements.report.value.split("All checks\n----------\n")[1]?.split("\n\nRelated browser checks")[0] || "";
  assert.match(allChecksSection, new RegExp(`/${targetModule.replaceAll(".", "\\.")}`), `late missing import /${targetModule} must be prioritized inside the bounded All checks section`);
  assert.ok(allChecksSection.split("\n").length <= 40, `All checks section must stay bounded (got ${allChecksSection.split("\n").length} lines)`);
  assert.match(lateMissing.elements.report.value, /optional web manifest: HTTP 500[\s\S]*does not execute or block app\.js startup/i, "optional manifest issues must remain non-blocking alongside late import failures");
  assert.doesNotMatch(lateMissing.elements.report.value, /LATESECRET|SUPERSECRET|#frag|remoteAuthPin|1234/, "report must sanitize URL secrets and fragments");
  assert.equal(lateMissing.timers.size, 0, "completed diagnostics must leave no active timers");
}

// Regression: total work, cross-origin filtering, report length, and secret sanitization remain
// strictly bounded when app.js declares far more direct imports than the cap.
{
  const syntheticImports = Array.from({ length: 160 }, (_, index) => {
    const suffix = index === 89 ? "?token=IMPORTSECRET#secret-hash" : "";
    return `import "./synthetic-mod-${String(index + 1).padStart(3, "0")}.mjs${suffix}";`;
  });
  syntheticImports.unshift('import "https://external.example/track.mjs?token=CROSSSECRET";');
  const syntheticApp = syntheticImports.join("\n");

  let inFlight = 0;
  let maxConcurrent = 0;
  const probed = [];
  const overCapClean = makeEnvironment({
    importApp: async () => { throw new Error("TypeError: Failed to fetch dynamically imported module: http://127.0.0.1:31415/app.js"); },
    appSourceText: syntheticApp,
    customFetch(url) {
      const parsed = new URL(url);
      if (parsed.origin !== "http://127.0.0.1:31415") {
        throw new Error(`Cross-origin URL must not be probed: ${url}`);
      }
      if (parsed.pathname === "/api/health" || parsed.pathname === "/app.js" || parsed.pathname === "/manifest.webmanifest" || parsed.pathname === "/styles.css") {
        return undefined;
      }
      probed.push(parsed.pathname);
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      return Promise.resolve().then(() => {
        inFlight -= 1;
        return new FakeResponse(url, 200, { type: "text/javascript" });
      });
    },
  });
  vm.runInNewContext(loaderSource, overCapClean.context, { filename: "webui-boot-loader.js" });
  await settleAsyncWork();
  assert.ok(probed.length >= startupModuleNames.length && probed.length <= 128, `probe count must cover current direct imports while staying capped (got ${probed.length})`);
  assert.ok(probed.length < 160, "probe count must remain strictly bounded below an oversized 160-import graph");
  assert.ok(maxConcurrent <= 6, `oversized import probing must keep concurrency bounded (got ${maxConcurrent})`);
  assert.doesNotMatch(overCapClean.elements.report.value, /external\.example|CROSSSECRET|IMPORTSECRET|secret-hash/, "cross-origin URLs and query secrets must never leak into the report");
  assert.match(overCapClean.elements.reason.textContent, /not probed within diagnostic limits/i, "when imports exceed the cap and no probed URL failed, summary must disclose unprobed imports");
  assert.match(overCapClean.elements.report.value, /probe cap reached: checked \d+ of 160 direct imports/i, "report must explicitly record when the bounded probe cap was reached");
  assert.equal(overCapClean.timers.size, 0, "capped diagnostics must leave no active timers");

  // Many failures: verify bounded Failing checks, bounded Summary, failure prioritization, and sanitization.
  const manyFailures = makeEnvironment({
    importApp: async () => { throw new Error("TypeError: Failed to fetch dynamically imported module: /synthetic-mod-090.mjs?pin=RELSECRET"); },
    appSourceText: syntheticApp,
    customFetch(url) {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/health" || parsed.pathname === "/app.js" || parsed.pathname === "/manifest.webmanifest" || parsed.pathname === "/styles.css") {
        return undefined;
      }
      const match = parsed.pathname.match(/synthetic-mod-(\d+)\.mjs$/);
      const number = match ? Number(match[1]) : 0;
      if (number >= 51 && number <= 90) {
        return Promise.resolve(new FakeResponse(url, 404, { type: "text/plain" }));
      }
      return Promise.resolve(new FakeResponse(url, 200, { type: "text/javascript" }));
    },
  });
  vm.runInNewContext(loaderSource, manyFailures.context, { filename: "webui-boot-loader.js" });
  await settleAsyncWork();
  assert.match(manyFailures.elements.reason.textContent, /\(\+\d+ more\) \(HTTP 404\)\./, "visible summary must bound long failing-module lists");
  assert.doesNotMatch(manyFailures.elements.report.value, /RELSECRET|IMPORTSECRET|secret-hash|SUPERSECRET/, "failure report must redact query secrets and fragments");
  const failingSection = manyFailures.elements.report.value.split("Failing checks\n--------------\n")[1]?.split("\n\nAll checks")[0] || "";
  assert.ok(failingSection.split("\n").length <= 35, `Failing checks section must stay bounded (got ${failingSection.split("\n").length} lines)`);
  assert.match(failingSection, /additional failing checks? omitted/i, "truncated failing checks must state the omission count");
}

// Regression: bounded total wall-clock time and concurrency when all imported module probes hang.
{
  const hangingApp = Array.from({ length: 40 }, (_, index) => `import "./hang-mod-${String(index + 1).padStart(2, "0")}.mjs";`).join("\n");
  let inFlight = 0;
  let maxConcurrent = 0;
  const startedImports = [];
  const allHanging = makeEnvironment({
    importApp: async () => { throw new Error("TypeError: Failed to fetch dynamically imported module: http://127.0.0.1:31415/app.js"); },
    appSourceText: hangingApp,
    virtualClock: true,
    customFetch(url) {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/health" || parsed.pathname === "/app.js" || parsed.pathname === "/manifest.webmanifest" || parsed.pathname === "/styles.css") {
        return undefined;
      }
      startedImports.push(parsed.pathname);
      inFlight += 1;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      return new Promise(() => {});
    },
  });
  vm.runInNewContext(loaderSource, allHanging.context, { filename: "webui-boot-loader.js" });
  await settleAsyncWork();
  assert.ok(startedImports.length >= 1 && startedImports.length <= 6, `hung imports must start at most one bounded worker wave at a time (started ${startedImports.length})`);
  assert.ok(maxConcurrent <= 6, `hung import concurrency must stay bounded (observed ${maxConcurrent})`);
  assert.equal(allHanging.elements.report.value, "Collecting diagnostics…", "panel should still be collecting before request/budget timeouts fire");

  await allHanging.advanceTime(3_000);
  assert.ok(startedImports.length <= 12, `after one 3s request timeout wave, at most two bounded waves should have started (started ${startedImports.length})`);

  await allHanging.advanceTime(3_000);
  await settleAsyncWork();
  assert.ok(startedImports.length < 40, `overall diagnostic time budget must stop launching further waves for hung imports (started ${startedImports.length} of 40)`);
  assert.doesNotMatch(allHanging.elements.report.value, /Collecting diagnostics/, "bounded time budget must always complete the report even when every import hangs");
  assert.match(allHanging.elements.reason.textContent, /diagnostic check timed out while probing \/hang-mod-01\.mjs/i);
  assert.match(allHanging.elements.report.value, /probe time budget reached:/i, "report must explain when remaining hung imports were skipped by the diagnostic time budget");
  assert.equal(allHanging.timers.size, 0, "all diagnostic timers must be cleared once the budget stops probing");
}

// Regression: a single hung early import must not hide or prevent diagnosing a late 404 import.
{
  const mixedApp = Array.from({ length: 40 }, (_, index) => `import "./mix-mod-${String(index + 1).padStart(2, "0")}.mjs";`).join("\n");
  const mixedHanging = makeEnvironment({
    importApp: async () => { throw new Error("TypeError: Failed to fetch dynamically imported module: http://127.0.0.1:31415/app.js"); },
    appSourceText: mixedApp,
    virtualClock: true,
    customFetch(url) {
      const parsed = new URL(url);
      if (parsed.pathname === "/api/health" || parsed.pathname === "/app.js" || parsed.pathname === "/manifest.webmanifest" || parsed.pathname === "/styles.css") {
        return undefined;
      }
      if (parsed.pathname === "/mix-mod-01.mjs") return new Promise(() => {});
      if (parsed.pathname === "/mix-mod-35.mjs") return Promise.resolve(new FakeResponse(url, 404, { type: "text/plain" }));
      return Promise.resolve(new FakeResponse(url, 200, { type: "text/javascript" }));
    },
  });
  vm.runInNewContext(loaderSource, mixedHanging.context, { filename: "webui-boot-loader.js" });
  await settleAsyncWork();
  await mixedHanging.advanceTime(3_000);
  await settleAsyncWork();
  assert.equal(mixedHanging.elements.reason.textContent, "Missing startup module: /mix-mod-35.mjs (HTTP 404).", "concrete HTTP 404 must take priority over a single timed-out probe");
  const failingSection = mixedHanging.elements.report.value.split("Failing checks\n--------------\n")[1]?.split("\n\nAll checks")[0] || "";
  assert.match(failingSection, /HTTP 404 text\/plain — http:\/\/127\.0\.0\.1:31415\/mix-mod-35\.mjs[\s\S]*diagnostic timed out after 3 seconds — http:\/\/127\.0\.0\.1:31415\/mix-mod-01\.mjs/, "Failing checks must list the 404 before the timeout");
  assert.equal(mixedHanging.timers.size, 0, "mixed probe completion must clear all timers");
}

console.log("boot-failure-diagnostics.test.mjs passed");
