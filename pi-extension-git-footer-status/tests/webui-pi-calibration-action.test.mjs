import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const testRoot = await mkdtemp(path.join(tmpdir(), "git-footer-pi-cal-"));
const settingsFile = path.join(testRoot, "agent", "git-footer-visibility.json");
process.env.PI_GIT_FOOTER_SETTINGS_FILE = settingsFile;
process.env.PI_GIT_FOOTER_FETCH = "0";
process.env.PI_GIT_FOOTER_AUTO_REFRESH_MS = "0";

let calibrationCalls = 0;
let calibrationSamples = 3;
let promptRefreshCalls = 0;

globalThis.__gitFooterPiCalTest = {
  collectCalibration() {
    calibrationCalls += 1;
    return {
      multiplier: 1.0,
      samples: calibrationSamples,
      lowMultiplier: 0.95,
      highMultiplier: 1.05,
    };
  },
  onPromptRefresh(getCalibration, ctx) {
    promptRefreshCalls += 1;
    const cal = getCalibration(ctx);
    return {
      key: `k-${cal?.samples ?? 0}`,
      estimate: {
        total: 1200,
        uncalibratedTotal: 1200,
        promptText: 800,
        toolSchemas: 300,
        framing: 100,
        toolCount: 4,
        calibrationMultiplier: cal?.multiplier ?? 1,
        calibrationSamples: cal?.samples ?? 0,
        low: 1140,
        high: 1260,
      },
      systemPrompt: "sys",
      tools: [],
      source: "export-html",
      settled: true,
      attempts: 1,
    };
  },
};

const envFlag = (name, fallback) => {
  const raw = process.env[name]?.trim().toLowerCase();
  if (raw === undefined || raw === "") return fallback;
  return !["0", "false", "no", "off"].includes(raw);
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@firstpick/pi-utils") return { url: "virtual:pi-utils", shortCircuit: true };
    if (specifier === "@earendil-works/pi-tui") return { url: "virtual:pi-tui", shortCircuit: true };
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "virtual:pi-utils") {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export const collectInitialPromptCalibration = () => globalThis.__gitFooterPiCalTest.collectCalibration();
          export const createInitialPromptEstimateService = ({ getCalibration, onUpdate }) => {
            let snapshot = null;
            return {
              refresh: async (ctx) => {
                snapshot = globalThis.__gitFooterPiCalTest.onPromptRefresh(getCalibration, ctx);
                onUpdate?.(snapshot, ctx);
                return { status: "updated", snapshot };
              },
              getSnapshot: () => snapshot,
              getFallbackSnapshot: () => snapshot,
              clear: () => { snapshot = null; },
            };
          };
          export const envFlag = ${envFlag.toString()};
          export const normalizeTimestampMs = (timestamp) => timestamp < 1e11 ? timestamp * 1000 : timestamp > 1e14 ? Math.floor(timestamp / 1000) : timestamp;
          export const estimateStableInitialPromptFromPiContext = async () => null;
          export const estimateTokensFromCharCount = (chars) => Math.ceil(chars / 4);
          export const formatTokens = (n) => String(n);
          export const formatUserPath = (p) => String(p);
          export const pathExists = () => false;
        `,
      };
    }
    if (url === "virtual:pi-tui") {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export class Container { addChild() {} render() { return []; } invalidate() {} }
          export const Key = { ctrl: (key) => \`ctrl+\${key}\` };
          export const matchesKey = (data, key) => data === key;
          export class SettingsList { handleInput() {} render() { return []; } invalidate() {} }
          export const truncateToWidth = (s) => String(s);
          export const visibleWidth = (s) => String(s).length;
        `,
      };
    }
    return nextLoad(url, context);
  },
});

const { default: gitFooterStatus } = await import("../index.ts");

after(async () => {
  delete globalThis.__gitFooterPiCalTest;
  await rm(testRoot, { recursive: true, force: true });
});

function createRpcHarness() {
  const handlers = new Map();
  const commands = new Map();
  const statuses = new Map();
  const notifications = [];
  const pi = {
    on(name, fn) {
      handlers.set(name, [...(handlers.get(name) ?? []), fn]);
    },
    registerCommand(name, command) {
      commands.set(name, command);
    },
    registerShortcut() {},
    getActiveTools: () => [],
    getAllTools: () => [],
    getThinkingLevel: () => "off",
  };
  gitFooterStatus(pi);
  const ctx = {
    cwd: testRoot,
    hasUI: true,
    mode: "rpc",
    model: { provider: "test", id: "model", contextWindow: 100000 },
    modelRegistry: { isUsingOAuth: () => false },
    getSystemPrompt: () => "test prompt",
    getContextUsage: () => ({ tokens: 0, contextWindow: 100000, percent: 0 }),
    sessionManager: {
      getEntries: () => [],
      getBranch: () => [],
      getSessionDir: () => testRoot,
      getSessionFile: () => undefined,
      getSessionName: () => undefined,
    },
    ui: {
      theme: { fg: (_tone, text) => text },
      setStatus(key, value) {
        if (value === undefined) statuses.delete(key);
        else statuses.set(key, value);
      },
      setFooter() {},
      notify(message, level) {
        notifications.push({ message, level });
      },
    },
  };
  const emit = async (name, event = {}) => {
    for (const fn of handlers.get(name) ?? []) await fn(event, ctx);
  };
  const webuiPayload = () => {
    const raw = statuses.get("git-footer-webui");
    return raw ? JSON.parse(raw) : null;
  };
  return { commands, ctx, emit, webuiPayload, notifications };
}

test("the WebUI PI chip advertises the isolated /calibrate probe action only when webui-pi-calibration is visible", async () => {
  const h = createRpcHarness();
  try {
    await h.emit("session_start");
    await h.commands.get("git-footer-refresh").handler("--webui-silent", h.ctx);
    const enabledPayload = h.webuiPayload();
    assert.ok(enabledPayload, "RPC refresh should publish git-footer-webui payload");
    const piChipEnabled = enabledPayload.main.find((chip) => chip.key === "pi");
    assert.ok(piChipEnabled, "pi chip should be present in WebUI footer payload");
    assert.equal(piChipEnabled.action, "calibrate-probe");
    assert.match(piChipEnabled.title, /Click to run \/calibrate in an isolated background probe and refresh this value when it finishes\./);

    await h.commands.get("git-footer-visibility").handler("hide webui-pi-calibration", h.ctx);
    const disabledPayload = h.webuiPayload();
    const piChipDisabled = disabledPayload.main.find((chip) => chip.key === "pi");
    assert.ok(piChipDisabled, "pi chip should remain visible when only calibration action is hidden");
    assert.equal(piChipDisabled.action, undefined);
    assert.doesNotMatch(piChipDisabled.title, /calibrate-current|Click to run \/calibrate/);

    await h.commands.get("git-footer-visibility").handler("show webui-pi-calibration", h.ctx);
  } finally {
    await h.emit("session_shutdown");
  }
});

test("git-footer-refresh bypasses cached calibration records before republishing", async () => {
  calibrationCalls = 0;
  calibrationSamples = 3;
  promptRefreshCalls = 0;
  const h = createRpcHarness();
  try {
    await h.emit("session_start");
    await h.commands.get("git-footer-refresh").handler("--webui-silent", h.ctx);
    assert.equal(calibrationCalls, 1, "first refresh should populate the calibration cache");
    assert.match(h.webuiPayload().main.find((chip) => chip.key === "pi").title, /calibrated from 3 samples/);

    calibrationSamples = 9;
    await h.commands.get("git-footer-refresh").handler("--webui-silent", h.ctx);
    assert.equal(calibrationCalls, 2, "explicit /git-footer-refresh must bypass the 60s calibration cache");
    assert.equal(promptRefreshCalls, 2, "explicit refresh must re-run prompt injection estimate");
    assert.match(h.webuiPayload().main.find((chip) => chip.key === "pi").title, /calibrated from 9 samples/);
  } finally {
    await h.emit("session_shutdown");
  }
});
