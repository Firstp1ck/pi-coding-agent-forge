import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `Missing function ${name}`);
  let depth = 0;
  let inBrace = false;
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") {
      depth += 1;
      inBrace = true;
    } else if (ch === "}") {
      depth -= 1;
      if (inBrace && depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Unterminated function ${name}`);
}

test("formatNoticeToastMessage strips multi-line and inline stack traces while keeping normal messages", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const fnSource = extractFunction(app, "formatNoticeToastMessage");
  const formatNoticeToastMessage = vm.runInNewContext(`(${fnSource})`);

  assert.equal(
    formatNoticeToastMessage("TypeError: boom\n    at nativeSettingsPayload (file:///home/x/bin/pi-webui.mjs:8858:45)\n    at Server.emit (node:events:514:20)"),
    "TypeError: boom",
  );
  assert.equal(
    formatNoticeToastMessage("TypeError: settingsManager.getEnableInstallTelemetry is not a function at nativeSettingsPayload (file:///home/x/bin/pi-webui.mjs:8858:45)"),
    "TypeError: settingsManager.getEnableInstallTelemetry is not a function",
  );
  assert.equal(
    formatNoticeToastMessage("cwd does not exist"),
    "cwd does not exist",
  );
  const veryLong = "x".repeat(300);
  const condensed = formatNoticeToastMessage(veryLong);
  assert.ok(condensed.length <= 220 && condensed.endsWith("…"));
});

test("nativeSettingsPayload handles Pi SDK SettingsManager without getEnableInstallTelemetry", async () => {
  const server = await readFile(new URL("../bin/pi-webui.mjs", import.meta.url), "utf8");
  const helperSrc = extractFunction(server, "readOptionalSettingsAccessor");
  const payloadSrc = extractFunction(server, "nativeSettingsPayload");
  const sandbox = {
    THINKING_LEVELS: ["off", "high"],
    SETTINGS_TRANSPORT_CHOICES: ["auto"],
    SETTINGS_HTTP_IDLE_TIMEOUT_CHOICES: [0],
    SETTINGS_DOUBLE_ESCAPE_ACTIONS: ["none"],
    SETTINGS_TREE_FILTER_MODES: ["default"],
    SETTINGS_IMAGE_WIDTH_CELLS: [60],
    SETTINGS_EDITOR_PADDING_X: [0],
    SETTINGS_AUTOCOMPLETE_MAX_VISIBLE: [8],
    path: { join: (...parts) => parts.join("/") },
    agentDir: "/tmp/agent",
    options: { cwd: "/tmp/cwd" },
    settingsManagerForTab: () => ({}),
  };
  const nativeSettingsPayload = vm.runInNewContext(`${helperSrc}\n(${payloadSrc})`, sandbox);

  const sdk180 = {
    getTransport: () => "auto",
    getHttpIdleTimeoutMs: () => 0,
    getImageAutoResize: () => true,
    getBlockImages: () => false,
    getEnableSkillCommands: () => true,
    getHideThinkingBlock: () => false,
    getShowImages: () => true,
    getImageWidthCells: () => 60,
    getCollapseChangelog: () => false,
    getQuietStartup: () => false,
    getDoubleEscapeAction: () => "none",
    getTreeFilterMode: () => "default",
    getShowHardwareCursor: () => false,
    getEditorPaddingX: () => 0,
    getAutocompleteMaxVisible: () => 8,
    getClearOnShrink: () => false,
    getShowTerminalProgress: () => true,
    getWarnings: () => ({}),
  };

  const payload180 = nativeSettingsPayload(sdk180);
  assert.equal(payload180.capabilities.enableInstallTelemetry, false);
  assert.equal("enableInstallTelemetry" in payload180.settings, false);

  const sdk191 = {
    ...sdk180,
    getEnableInstallTelemetry: () => false,
    setEnableInstallTelemetry: () => {},
  };
  const payload191 = nativeSettingsPayload(sdk191);
  assert.equal(payload191.capabilities.enableInstallTelemetry, true);
  assert.equal(payload191.settings.enableInstallTelemetry, false);
});

test("formatWebuiVersion rejects unknown placeholders and componentUpdateStatusText never renders vunknown", async () => {
  const app = await readFile(new URL("../public/app.js", import.meta.url), "utf8");
  const formatSrc = extractFunction(app, "formatWebuiVersion");
  const statusSrc = extractFunction(app, "componentUpdateStatusText");
  const sandbox = {
    componentUpdateLabel: (target) => (target === "pi" ? "Pi" : "Web UI"),
    nativeUpdateJob: () => null,
    latestUpdateStatus: {
      pi: {
        checked: true,
        currentVersion: "1.8.0",
        activeRuntimeVersion: "1.8.0",
        pathInstallationVersion: "unknown",
        latestVersion: "1.9.1",
        updateAvailable: true,
        pathGuidance: "",
      },
    },
    nativeJobPollError: "",
    piVersion: "1.8.0",
    webuiVersion: "0.11.6",
  };
  const { formatWebuiVersion, componentUpdateStatusText } = vm.runInNewContext(
    `${formatSrc}\n${statusSrc}\n({ formatWebuiVersion, componentUpdateStatusText })`,
    sandbox,
  );

  assert.equal(formatWebuiVersion("unknown"), "");
  assert.equal(formatWebuiVersion("UNKNOWN"), "");
  assert.equal(formatWebuiVersion(""), "");
  assert.equal(formatWebuiVersion("1.9.1"), "v1.9.1");
  assert.equal(formatWebuiVersion("v1.9.1"), "v1.9.1");

  const withUnknownPath = componentUpdateStatusText("pi");
  assert.equal(withUnknownPath.text, "Pi v1.8.0 → v1.9.1 is available.");
  assert.ok(!withUnknownPath.text.includes("vunknown"));

  sandbox.latestUpdateStatus.pi = {
    checked: true,
    currentVersion: "1.9.1",
    activeRuntimeVersion: "1.8.0",
    pathInstallationVersion: "1.9.1",
    latestVersion: "1.9.1",
    updateAvailable: false,
    pathGuidance: "Active dev checkout bundles Pi v1.8.0; PATH Pi is v1.9.1.",
  };
  const alignedPath = componentUpdateStatusText("pi");
  assert.match(alignedPath.text, /Pi is up to date\./);
  assert.match(alignedPath.text, /Active dev checkout bundles Pi v1\.8\.0; PATH Pi is v1\.9\.1\./);
});
