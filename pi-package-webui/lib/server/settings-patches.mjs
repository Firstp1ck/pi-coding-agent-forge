import {
  WEBUI_SESSION_DEFAULT_THINKING_LEVELS,
  WEBUI_SIDE_PANEL_WIDTH_MAX_PX,
  WEBUI_SIDE_PANEL_WIDTH_MIN_PX,
} from "./settings-store.mjs";
import { mergeUiLayout, uiLayoutRevision, validateUiLayoutPatch } from "../ui-layout-settings.mjs";
import { OUTPUT_MODE_NORMAL, OUTPUT_MODE_COMPACT_V1 } from "../webui-output-mode.mjs";

export function requiredOutputMode(value, source) {
  const mode = String(value || "").trim();
  if (![OUTPUT_MODE_NORMAL, OUTPUT_MODE_COMPACT_V1].includes(mode)) {
    throw new Error(`${source} must be one of: ${OUTPUT_MODE_NORMAL}, ${OUTPUT_MODE_COMPACT_V1}`);
  }
  return mode;
}

export function sessionDefaultsPatch(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new TypeError("Web UI defaults body must be a JSON object");
  }
  const patch = {};
  if (Object.hasOwn(body, "model")) {
    if (body.model === null || body.model === "") {
      patch.model = null;
    } else if (body.model && typeof body.model === "object" && !Array.isArray(body.model)) {
      const provider = String(body.model.provider || "").trim();
      const modelId = String(body.model.modelId || body.model.id || "").trim();
      if (!provider || !modelId) throw new TypeError("model must include non-empty provider and modelId, or null to inherit Pi's default");
      patch.model = { provider, modelId };
    } else {
      throw new TypeError("model must be an object with provider and modelId, or null");
    }
  }
  if (Object.hasOwn(body, "thinkingLevel")) {
    if (body.thinkingLevel === null || body.thinkingLevel === "") {
      patch.thinkingLevel = null;
    } else {
      const level = String(body.thinkingLevel).trim();
      if (!WEBUI_SESSION_DEFAULT_THINKING_LEVELS.includes(level)) throw new TypeError(`thinkingLevel must be one of: ${WEBUI_SESSION_DEFAULT_THINKING_LEVELS.join(", ")}, or null`);
      patch.thinkingLevel = level;
    }
  }
  if (Object.hasOwn(body, "thinkingOutputVisible")) {
    if (body.thinkingOutputVisible === null) {
      patch.thinkingOutputVisible = null;
    } else if (typeof body.thinkingOutputVisible === "boolean") {
      patch.thinkingOutputVisible = body.thinkingOutputVisible;
    } else {
      throw new TypeError("thinkingOutputVisible must be a boolean or null");
    }
  }
  if (!Object.keys(patch).length) {
    throw new TypeError("Provide at least one default field: model, thinkingLevel, or thinkingOutputVisible");
  }
  return patch;
}

function validateInterfacePreferencesBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new TypeError("Interface preference save body must be an object.");
  const allowed = new Set(["sidePanelWidth", "layout", "expectedLayoutRevision"]);
  const unknown = Object.keys(body).filter((key) => !allowed.has(key));
  if (unknown.length) throw new TypeError(`Interface preference save contains unsupported field${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}.`);
  const hasWidth = Object.hasOwn(body, "sidePanelWidth");
  const hasLayout = Object.hasOwn(body, "layout");
  if (!hasWidth && !hasLayout) throw new TypeError("Interface preference save must include sidePanelWidth or layout.");
  if (hasWidth) {
    if (typeof body.sidePanelWidth !== "number" || !Number.isFinite(body.sidePanelWidth) || body.sidePanelWidth < WEBUI_SIDE_PANEL_WIDTH_MIN_PX || body.sidePanelWidth > WEBUI_SIDE_PANEL_WIDTH_MAX_PX) {
      throw new TypeError(`sidePanelWidth must be between ${WEBUI_SIDE_PANEL_WIDTH_MIN_PX} and ${WEBUI_SIDE_PANEL_WIDTH_MAX_PX} pixels`);
    }
  }
  if (hasLayout) {
    if (!Object.hasOwn(body, "expectedLayoutRevision") || typeof body.expectedLayoutRevision !== "string" || !/^[a-f0-9]{64}$/u.test(body.expectedLayoutRevision)) {
      throw new TypeError("layout saves require the latest layoutRevision as expectedLayoutRevision.");
    }
    validateUiLayoutPatch(body.layout);
  } else if (Object.hasOwn(body, "expectedLayoutRevision")) {
    throw new TypeError("expectedLayoutRevision is only valid with a layout save.");
  }
  return { hasWidth, hasLayout };
}

export function interfacePreferencesUpdater(body) {
  const { hasWidth, hasLayout } = validateInterfacePreferencesBody(body);
  return (current) => {
    if (hasLayout && body.expectedLayoutRevision !== uiLayoutRevision(current.uiLayout)) {
      const error = new Error("stale interface layout revision");
      error.code = "UI_LAYOUT_STALE_REVISION";
      throw error;
    }
    const patch = {};
    if (hasWidth) patch.interfacePreferences = { sidePanelWidth: Math.round(body.sidePanelWidth) };
    if (hasLayout) patch.uiLayout = mergeUiLayout(current.uiLayout, body.layout);
    return patch;
  };
}
