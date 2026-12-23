// A draft has no RPC session yet. Only advertise commands supported by the installed companion.
export const codexSpeedSettingsCommands = Object.freeze({
  "fast-mode-default": "Set the starting speed · normal / fast / ultrafast",
  "fast-mode-remember": "Remember the last mode · on / off",
  "fast-mode-model": "Set a model speed or remove its override with inherit",
  "fast-mode-models": "List supported models and speed preferences",
  "fast-mode-activation": "Apply preferences to sessions · interactive / all",
  "fast-mode-confirmation": "Confirm Ultrafast · always / once / never",
  "fast-mode-warnings": "Show usage warnings · always / first / never",
  "fast-mode-footer": "Show speed in the footer · always / enabled / hidden",
  "fast-mode-startup": "Show the startup notice · on / off",
  "fast-mode-settings": "Show saved speed settings",
  "fast-mode-reset": "Reset speed settings after confirmation",
});

export function isCodexSpeedMode(value) {
  return value === "normal" || value === "fast" || value === "ultrafast";
}

export function codexSpeedModeFromStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  if (status === "off") return "normal";
  if (status === "on") return "fast";
  if (status === "ultrafast") return "ultrafast";
  return null;
}

export function codexSpeedModeFromData(data) {
  if (Object.hasOwn(data || {}, "mode")) return isCodexSpeedMode(data.mode) ? data.mode : null;
  return data?.statusKnown === true ? (data.enabled === true ? "fast" : "normal") : null;
}

/** Legacy boolean writes select Normal or Fast; an explicit mode must not contradict them. */
export function codexSpeedModeFromIntent(body) {
  if (Object.hasOwn(body || {}, "mode")) {
    if (!isCodexSpeedMode(body.mode)) throw new TypeError("Codex speed requires mode normal, fast, or ultrafast");
    if (Object.hasOwn(body, "enabled") && (typeof body.enabled !== "boolean" || body.enabled !== (body.mode !== "normal"))) {
      throw new TypeError("Codex speed mode and enabled must agree");
    }
    return body.mode;
  }
  if (typeof body?.enabled !== "boolean") throw new TypeError("Codex speed requires an explicit mode or enabled boolean");
  return body.enabled ? "fast" : "normal";
}

export function codexSpeedModeLabel(mode) {
  if (mode === "normal") return "Normal";
  if (mode === "fast") return "Fast";
  if (mode === "ultrafast") return "Ultrafast";
  return "Unknown";
}
