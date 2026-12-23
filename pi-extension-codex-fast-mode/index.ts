import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@earendil-works/pi-coding-agent";

import {
  defaults, editSettings, isFastMode, loadSettings, registerSettingsCommands, settingsPath, updateSettings, speedModels, startingMode,
  type FastMode, type Settings, type SettingsEdit,
} from "./settings.ts";
export { isFastMode, type FastMode };

export const FAST_MODE_STATUS_KEY = "codex-fast-mode";
export const FAST_MODE_STATE_ENTRY_TYPE = "codex-fast-mode";
export const FAST_MODE_SERVICE_TIER = "priority";
export const ULTRAFAST_MODE_SERVICE_TIER = "ultrafast";
export const ULTRAFAST_MODE_MODEL_ID = "gpt-6-astra";
export const ULTRAFAST_MODE_NOTICE = "Ultrafast requires eligible plan and workspace access. It can use 6–8× included usage and up to 6× credits. Check your plan before continuing.";
const FAST_NOTICE = "Fast can use more of your Codex allowance or credits.";
export type FastModeState = { mode: FastMode; modelId?: string };

export type FastModeModel = {
  provider?: unknown;
  api?: unknown;
  id?: unknown;
};

export type FastModeCommand = "setup" | "toggle" | "on" | "off" | "status" | FastMode | "invalid";

/** Returns true only for object records that can safely receive a shallow request rewrite. */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Fast mode is limited to Pi's subscription-backed Codex Responses provider. */
export function isFastModeEligibleModel(model: FastModeModel | undefined): boolean {
  return model?.provider === "openai-codex" && model.api === "openai-codex-responses";
}

export function isUltrafastModeEligibleModel(model: FastModeModel | undefined): boolean {
  return isFastModeEligibleModel(model) && typeof model?.id === "string" && speedModels.get(model.id) === true;
}

/**
 * Applies the selected tier without mutating the serialized payload.
 * Undefined leaves the request unchanged; booleans retain the original Fast-mode contract.
 */
export function transformFastModeRequest(
  setting: FastMode | boolean,
  model: FastModeModel | undefined,
  payload: unknown,
): Record<string, unknown> | undefined {
  const mode = typeof setting === "boolean" ? (setting ? "fast" : "normal") : setting;
  if (!isFastMode(mode) || mode === "normal" || !isFastModeEligibleModel(model) || !isPlainObject(payload)) return undefined;
  if (mode === "ultrafast" && (!isUltrafastModeEligibleModel(model) || payload.model !== model?.id)) return undefined;
  return { ...payload, service_tier: mode === "ultrafast" ? ULTRAFAST_MODE_SERVICE_TIER : FAST_MODE_SERVICE_TIER };
}

/** Reconstructs the latest valid Fast-mode snapshot visible from the active session branch. */
export function reconstructFastModeState(entries: readonly unknown[]): FastModeState {
  let state: FastModeState = { mode: "normal" };

  for (const entry of entries) {
    if (!isPlainObject(entry)) continue;
    if (entry.type !== "custom" || entry.customType !== FAST_MODE_STATE_ENTRY_TYPE) continue;
    if (!isPlainObject(entry.data)) continue;
    if (Object.hasOwn(entry.data, "mode")) {
      if (!isFastMode(entry.data.mode)) continue;
      state = { mode: entry.data.mode };
      if (typeof entry.data.modelId === "string") state.modelId = entry.data.modelId;
    } else if (typeof entry.data.enabled === "boolean") {
      state = { mode: entry.data.enabled ? "fast" : "normal" };
    }
  }

  return state;
}

export function parseFastModeCommand(args: string): FastModeCommand {
  const normalized = args.trim().toLowerCase();
  if (!normalized) return "toggle";
  if (normalized === "on" || normalized === "off" || normalized === "setup" || normalized === "status" || isFastMode(normalized)) return normalized;
  return "invalid";
}

export function fastModeArgumentCompletions(prefix: string) {
  const normalized = prefix.trim().toLowerCase();
  return ["on", "off", "status", "normal", "fast", "ultrafast", "setup"]
    .filter((value) => value.startsWith(normalized))
    .map((value) => ({ value, label: value }));
}

function isBusy(ctx: Pick<ExtensionCommandContext, "isIdle" | "hasPendingMessages">): boolean {
  return !ctx.isIdle() || ctx.hasPendingMessages();
}

function interactive(ctx: ExtensionContext): boolean {
  return ctx.hasUI && ctx.mode === "tui";
}

function applies(state: FastModeState, model: FastModeModel | undefined): boolean {
  if (!isFastModeEligibleModel(model)) return false;
  // Old Ultrafast snapshots were approved only for GPT-6 Astra.
  if (state.mode === "ultrafast") return model?.id === (state.modelId ?? ULTRAFAST_MODE_MODEL_ID)
    && isUltrafastModeEligibleModel(model);
  return state.modelId === undefined || state.modelId === model?.id;
}

function selectedMode(mode: FastMode, id?: string): FastModeState {
  return id ? { mode, modelId: id } : { mode };
}

function automaticChoice(settings: Settings, model: FastModeModel | undefined): FastModeState {
  if (!isFastModeEligibleModel(model) || typeof model?.id !== "string" || !speedModels.has(model.id)) return { mode: "normal" };
  const mode = settings.models[model.id] ?? startingMode(settings);
  if (mode === "normal" || (mode === "ultrafast" && !isUltrafastModeEligibleModel(model))) return { mode: "normal" };
  return selectedMode(mode, model.id);
}

export default function codexFastModeExtension(pi: ExtensionAPI): void {
  registerFastMode(pi, settingsPath());
}

export function registerFastMode(pi: ExtensionAPI, path: string): void {
  let settings = defaults();
  let state: FastModeState = { mode: "normal" };
  let automatic: Settings | undefined;
  let confirmed = false;
  let pendingModelChange = false;

  function read(ctx: ExtensionContext): Settings {
    try {
      return loadSettings(path);
    } catch {
      ctx.ui.notify(`Cannot read ${path}. Using safe defaults. Repair the file before saving.`, "warning");
      return defaults();
    }
  }

  function publish(ctx: ExtensionContext): void {
    // RPC clients consume this key as a command acknowledgement even with a hidden footer.
    const hidden = interactive(ctx) && (settings.footer === "Hidden" || (settings.footer === "When enabled" && state.mode === "normal"));
    const status = state.mode === "ultrafast" ? "ultrafast" : state.mode === "fast" ? "on" : "off";
    if (ctx.mode === "rpc") {
      ctx.ui.setStatus("codex-fast-mode-scope", JSON.stringify({
        ultrafast: [...speedModels.keys()].filter(id => speedModels.get(id)),
        bound: state.modelId ?? (state.mode === "ultrafast" ? ULTRAFAST_MODE_MODEL_ID : undefined),
      }));
    }
    ctx.ui.setStatus(FAST_MODE_STATUS_KEY, hidden ? undefined : status);
  }

  function status(ctx: ExtensionContext): void {
    publish(ctx);
    const mode = state.mode === "normal" ? "off" : state.mode === "fast" ? "on" : "ultrafast";
    const inactive = state.mode !== "normal" && !applies(state, ctx.model) ? " Inactive for the current model." : "";
    const detail = state.mode === "ultrafast" ? " This is a preference, not confirmation of upstream acceptance." : "";
    ctx.ui.notify(`Fast mode: ${mode}.${inactive} Default: ${startingMode(settings)}.${detail}`, "info");
  }

  function persist(next: FastModeState): void {
    pi.appendEntry(FAST_MODE_STATE_ENTRY_TYPE, { ...next, enabled: next.mode !== "normal" });
    state = next;
  }

  function recordChoice(ctx: ExtensionContext, manual: boolean): void {
    const { mode } = state;
    const warn = mode !== "normal" && settings.warnings !== "Never"
      && (settings.warnings === "Always" || !settings.warned.includes(mode));
    if (warn) ctx.ui.notify(mode === "fast" ? FAST_NOTICE : ULTRAFAST_MODE_NOTICE, "warning");
    // The Web UI also sends /fast-mode off automatically when disabling its integration.
    const remember = manual && interactive(ctx) && settings.remember === "Yes";
    const firstWarning = warn && settings.warnings === "First time" && ctx.hasUI;
    if (!remember && !firstWarning) return;
    try {
      settings = updateSettings(path, current => {
        if (remember && current.remember === "Yes") current.last = mode;
        if (firstWarning && !current.warned.includes(mode)) current.warned.push(mode);
        return current;
      });
    } catch {
      ctx.ui.notify(`Session speed changed, but could not update ${path}.`, "warning");
    }
  }

  async function approveUltra(ctx: ExtensionContext, manual: boolean): Promise<boolean> {
    if (settings.confirmation === "Never" || (settings.confirmation === "Once per session" && confirmed)) return true;
    // The Web UI already confirms explicit selections before dispatching the RPC command.
    if (!interactive(ctx)) return manual && ctx.mode === "rpc";
    const previous = state;
    const id = ctx.model?.id;
    if (!await ctx.ui.confirm("Enable Ultrafast?", ULTRAFAST_MODE_NOTICE)) return false;
    if (previous !== state || ctx.model?.id !== id || !isUltrafastModeEligibleModel(ctx.model) || isBusy(ctx)) return false;
    confirmed = true;
    return true;
  }

  async function activate(ctx: ExtensionContext, model: FastModeModel | undefined): Promise<void> {
    if (!automatic) return;
    pendingModelChange = isBusy(ctx);
    if (pendingModelChange) return;
    const previous = state;
    let next = automaticChoice(automatic, model);
    if (next.mode === state.mode && next.modelId === state.modelId) return;
    if (next.mode === "ultrafast" && !await approveUltra(ctx, false)) {
      if (state !== previous || ctx.model?.id !== next.modelId || isBusy(ctx)) return;
      next = { mode: "normal" };
    }
    persist(next);
    publish(ctx);
    recordChoice(ctx, false);
  }

  function restore(ctx: ExtensionContext): void {
    automatic = undefined;
    pendingModelChange = false;
    state = reconstructFastModeState(ctx.sessionManager.getBranch());
  }

  async function start(event: { reason?: string }, ctx: ExtensionContext): Promise<void> {
    confirmed = false;
    settings = read(ctx);
    restore(ctx);
    const restored = state;
    const entries = ctx.sessionManager.getEntries?.() ?? ctx.sessionManager.getBranch();
    const fresh = (!event.reason || event.reason === "startup" || event.reason === "new") &&
      entries.every(entry => ["model_change", "thinking_level_change", "service_tier_change"].includes(entry.type));
    if (fresh && (interactive(ctx) || settings.activation === "All sessions")) {
      automatic = settings;
      await activate(ctx, ctx.model);
    }
    if (settings.startup === "On" && interactive(ctx)) status(ctx);
    else if (state === restored) publish(ctx);
  }

  pi.on("session_start", start);
  pi.on("session_tree", (_event, ctx) => {
    restore(ctx);
    publish(ctx);
  });
  pi.on("model_select", async (event, ctx) => {
    await activate(ctx, event.model);
  });

  async function applyPendingModel(_event: unknown, ctx: ExtensionContext): Promise<void> {
    if (pendingModelChange) await activate(ctx, ctx.model);
  }
  pi.on("agent_end", applyPendingModel);
  pi.on("agent_settled", applyPendingModel);

  // OMP emits these after a session switch or branch without a session_tree event.
  const omp = pi as unknown as {
    on(event: "session_switch" | "session_branch", handler: (event: { reason?: string }, ctx: ExtensionContext) => void): void;
  };
  omp.on("session_switch", start);
  omp.on("session_branch", (_event, ctx) => { confirmed = false; restore(ctx); publish(ctx); });

  pi.on("before_provider_request", (event, ctx) => {
    if (!applies(state, ctx.model)) return;
    if (state.modelId && (!isPlainObject(event.payload) || event.payload.model !== state.modelId)) return;
    return transformFastModeRequest(state.mode, ctx.model, event.payload);
  });

  async function changeSettings(ctx: ExtensionCommandContext, edit: SettingsEdit): Promise<void> {
    if (!ctx.hasUI || (ctx.mode !== "tui" && ctx.mode !== "rpc")) {
      ctx.ui.notify("Change speed preferences in a Pi or OMP chat.", "warning");
      return;
    }
    if (isBusy(ctx)) {
      ctx.ui.notify("Fast mode cannot be changed while the session is busy.", "warning");
      return;
    }
    try {
      const saved = loadSettings(path);
      const draft = await edit(structuredClone(saved));
      if (!draft) return;
      if (draft.remember === "Yes" && saved.remember === "No") draft.last = state.mode;
      if (draft.confirmation === "Never" && saved.confirmation !== "Never"
        && !await ctx.ui.confirm("Allow Ultrafast without confirmation?", ULTRAFAST_MODE_NOTICE)) return;
      if (isBusy(ctx)) {
        ctx.ui.notify("Session busy. Try again when idle.", "warning");
        return;
      }
      settings = updateSettings(path, current => {
        if (JSON.stringify(current) !== JSON.stringify(saved)) throw new Error("Preferences changed elsewhere");
        return draft;
      });
      publish(ctx);
      ctx.ui.notify("Settings saved. Speed defaults apply to new sessions.", "info");
    } catch {
      ctx.ui.notify(`Could not load or save ${path}. Check permissions, concurrent edits and pending writes.`, "error");
    }
  }

  function setup(ctx: ExtensionCommandContext) {
    if (!interactive(ctx)) {
      ctx.ui.notify("Open /fast-mode-setup in a Pi or OMP terminal.", "warning");
      return;
    }
    return changeSettings(ctx, draft => editSettings(ctx.ui, draft));
  }

  registerSettingsCommands(pi, read, changeSettings);
  pi.registerCommand("fast-mode-setup", {
    description: "Open the Codex speed settings menu in the terminal",
    handler: async (args, ctx) => {
      if (args.trim()) return ctx.ui.notify("Usage: /fast-mode-setup", "warning");
      return setup(ctx);
    },
  });

  const usage = "/fast-mode [on|off|normal|fast|ultrafast|status|setup]";
  pi.registerCommand("fast-mode", {
    description: `Select Codex subscription speed. Usage: ${usage}. Higher speeds can use more credits.`,
    getArgumentCompletions: fastModeArgumentCompletions,
    handler: async (args, ctx) => {
      const command = parseFastModeCommand(args);
      if (command === "status") return status(ctx);
      if (command === "invalid") return ctx.ui.notify(`Usage: ${usage}`, "warning");
      if (isBusy(ctx)) {
        ctx.ui.notify("Fast mode cannot be changed while the session is busy. Run /fast-mode status to inspect it.", "warning");
        return;
      }
      if (command === "setup") return setup(ctx);
      const mode = command === "toggle" ? (state.mode === "normal" ? "fast" : "normal")
        : command === "on" ? "fast" : command === "off" ? "normal" : command;
      if (mode === "ultrafast" && !isUltrafastModeEligibleModel(ctx.model)) {
        ctx.ui.notify("Select a supported subscription-backed Codex model first. No setting was changed.", "warning");
        return;
      }
      const id = mode === "ultrafast" && ctx.model?.id !== ULTRAFAST_MODE_MODEL_ID ? ctx.model?.id : undefined;
      if (!automatic && mode === state.mode && state.modelId === id) {
        recordChoice(ctx, true);
        return status(ctx);
      }
      if (mode === "ultrafast" && (!await approveUltra(ctx, true) || isBusy(ctx))) return;
      automatic = undefined;
      pendingModelChange = false;
      persist(selectedMode(mode, id));
      publish(ctx);
      ctx.ui.notify(mode === "ultrafast" ? "Ultrafast selected." : mode === "fast" ? "Fast mode enabled." : "Fast mode disabled.", "info");
      recordChoice(ctx, true);
    },
  });
}
