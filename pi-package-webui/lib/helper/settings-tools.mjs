import { Type } from "typebox";
import { readWebuiSettings, updateWebuiSettings, WEBUI_SESSION_DEFAULT_THINKING_LEVELS } from "../server/settings-store.mjs";
import { interfacePreferencesUpdater, requiredOutputMode, sessionDefaultsPatch } from "../server/settings-patches.mjs";
import { UI_LAYOUT_REQUEST_MAX_BYTES, uiLayoutRevision } from "../ui-layout-settings.mjs";
import { OUTPUT_MODE_NORMAL, OUTPUT_MODE_COMPACT_V1 } from "../webui-output-mode.mjs";

const closed = { additionalProperties: false };
const optionalDefault = (schema) => Type.Optional(Type.Union([schema, Type.Null()]));
const modelFields = {
  provider: Type.String({ minLength: 1 }),
  modelId: Type.String({ minLength: 1 }),
};
const defaultFields = {
  model: optionalDefault(Type.Object(modelFields, closed)),
  thinkingLevel: optionalDefault(Type.String({ enum: WEBUI_SESSION_DEFAULT_THINKING_LEVELS })),
  thinkingOutputVisible: optionalDefault(Type.Boolean()),
};
const writeFields = {
  outputModeDefault: Type.Optional(Type.String({ enum: [OUTPUT_MODE_NORMAL, OUTPUT_MODE_COMPACT_V1] })),
  sessionDefaults: Type.Optional(Type.Object(defaultFields, { ...closed, minProperties: 1 })),
  layout: Type.Optional(Type.Object({}, {
    additionalProperties: true,
    description: 'Partial durable layout using keys from webui_get_settings, e.g. {"sidePanel":{"placement":"left"}}. Requires expectedLayoutRevision.',
  })),
  expectedLayoutRevision: Type.Optional(Type.String({ description: "layoutRevision from webui_get_settings, only for layout edits." })),
};

// The host can transform the registered schema before the first tool call.
function checkFields(value, fields) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a settings object.");
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(fields, key)) throw new Error(`Unsupported Web UI setting: ${key}`);
  }
}

function result(settings) {
  const details = {
    outputModeDefault: settings.outputModeDefault,
    sessionDefaults: settings.sessionDefaults,
    layout: settings.uiLayout,
    layoutRevision: uiLayoutRevision(settings.uiLayout),
  };
  return { content: [{ type: "text", text: JSON.stringify(details) }], details };
}

async function accessSettings(operation) {
  try {
    return result(await operation());
  } catch (error) {
    if (error?.code === "UI_LAYOUT_INVALID" || error?.name === "AbortError") throw error;
    if (error?.code === "UI_LAYOUT_STALE_REVISION") throw new Error("Layout changed. Run webui_get_settings again before retrying.");
    if (error?.code === "WEBUI_SETTINGS_LOCK_TIMEOUT") throw new Error("Web UI settings are busy. Retry shortly.");
    // Storage errors may contain a private path or a snippet of malformed JSON.
    throw new Error("Could not access Web UI settings. Check the settings file and permissions.");
  }
}

async function setSettings(_id, params, signal, _onUpdate, ctx) {
  checkFields(params, writeFields);
  if (!Object.keys(params).length) throw new Error("Provide at least one Web UI setting.");
  if (Buffer.byteLength(JSON.stringify(params)) > UI_LAYOUT_REQUEST_MAX_BYTES) throw new Error("Web UI settings patch is too large.");
  const patch = {};
  if (Object.hasOwn(params, "outputModeDefault")) {
    if (typeof params.outputModeDefault !== "string") throw new Error("Expected an output mode string.");
    patch.outputModeDefault = requiredOutputMode(params.outputModeDefault, "outputModeDefault");
  }
  if (Object.hasOwn(params, "sessionDefaults")) {
    const input = params.sessionDefaults;
    checkFields(input, defaultFields);
    if (input.model !== undefined && input.model !== null) {
      checkFields(input.model, modelFields);
      for (const id of [input.model.provider, input.model.modelId]) {
        if (typeof id !== "string" || !id.trim() || /[\u0000-\u001f\u007f]/u.test(id)) throw new Error("Expected a provider and model ID.");
      }
    }
    if (Object.hasOwn(input, "thinkingLevel") && input.thinkingLevel !== null && !WEBUI_SESSION_DEFAULT_THINKING_LEVELS.includes(input.thinkingLevel)) {
      throw new Error("Invalid thinking level.");
    }
    patch.sessionDefaults = sessionDefaultsPatch(input);
  }

  let updateLayout;
  if (Object.hasOwn(params, "layout")) {
    const right = params.layout?.sidePanel?.panelWidths?.right;
    updateLayout = interfacePreferencesUpdater({
      layout: params.layout, expectedLayoutRevision: params.expectedLayoutRevision,
      ...(typeof right === "number" ? { sidePanelWidth: right } : {}),
    });
  } else if (Object.hasOwn(params, "expectedLayoutRevision")) {
    throw new Error("expectedLayoutRevision requires layout.");
  }

  signal?.throwIfAborted();
  if (Object.hasOwn(patch.sessionDefaults ?? {}, "model")) {
    const target = patch.sessionDefaults.model;
    const choice = target ? `${target.provider}/${target.modelId}` : "the host default";
    if (!ctx?.hasUI || typeof ctx.ui?.confirm !== "function" || await ctx.ui.confirm(
      "Change the default model for new Web UI sessions?",
      `Use ${choice} for future sessions across all projects? This may change which provider receives your prompts.`,
      { signal, timeout: 60_000 },
    ) !== true) throw new Error("Default model change requires user confirmation. No settings saved.");
  }
  return accessSettings(() => updateWebuiSettings((current) => {
    signal?.throwIfAborted();
    return { ...patch, ...updateLayout?.(current) };
  }));
}

export function registerSettingsTools(pi) {
  pi.registerTool({
    name: "webui_get_settings",
    label: "Read Web UI settings",
    description: "Read saved Web UI output mode, defaults for new sessions and layout with its revision. Launch overrides and the active session may differ.",
    parameters: Type.Object({}, closed),
    async execute(_id, params) {
      checkFields(params, {});
      return accessSettings(() => readWebuiSettings());
    },
  });
  pi.registerTool({
    name: "webui_set_settings",
    label: "Change Web UI settings",
    description: "Save only the shared Web UI preferences the user requested. Set a session default to null to inherit. Model changes require user confirmation. Read the layout before editing it. Returns saved values.",
    parameters: Type.Object(writeFields, { ...closed, minProperties: 1 }),
    execute: setSettings,
  });
}
