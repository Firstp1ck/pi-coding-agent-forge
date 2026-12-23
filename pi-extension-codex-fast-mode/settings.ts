import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

export type FastMode = "normal" | "fast" | "ultrafast";
export const modes = ["normal", "fast", "ultrafast"] as const;
export function isFastMode(value: unknown): value is FastMode {
  return modes.some(mode => value === mode);
}

// The host's model registry includes retired models and has no subscription speed metadata.
// https://learn.chatgpt.com/docs/pricing#speed-multipliers
export const speedModels = new Map<string, boolean>([
  ["gpt-6.3-astra", false],
  ["gpt-6.2-astra", true],
  ["gpt-6.2-sol", true],
  ["gpt-6.1-sol", true],
  ["gpt-6.1-terra", false],
  ["gpt-6-astra", true],
  ["gpt-6-sol", false],
  ["gpt-6-luna", false],
]);

const choices = {
  defaultMode: modes,
  remember: ["No", "Yes"],
  activation: ["Interactive only", "All sessions"],
  confirmation: ["Always", "Once per session", "Never"],
  warnings: ["Always", "First time", "Never"],
  footer: ["Always", "When enabled", "Hidden"],
  startup: ["Off", "On"],
} as const;
type Option = keyof typeof choices;
export type Settings = { [K in Option]: typeof choices[K][number] } & {
  models: Record<string, FastMode>;
  last?: FastMode;
  warned: FastMode[];
};

export function defaults(): Settings {
  return {
    defaultMode: "normal", remember: "No", models: {}, activation: "Interactive only",
    confirmation: "Always", warnings: "First time", footer: "When enabled", startup: "Off", warned: [],
  };
}

export function settingsPath(): string {
  const root = process.env.XDG_CONFIG_HOME;
  return join(root && isAbsolute(root) ? root : join(homedir(), ".config"), "codex-fast-mode", "settings.json");
}

function validSettings(value: Settings): boolean {
  return !!value && (Object.keys(choices) as Option[]).every(key =>
    (choices[key] as readonly string[]).includes(value[key])) &&
    (value.last === undefined || isFastMode(value.last)) &&
    Array.isArray(value.warned) && value.warned.every(isFastMode) &&
    !!value.models && Object.getPrototypeOf(value.models) === Object.prototype &&
    Object.entries(value.models).every(([id, mode]) =>
      speedModels.has(id) && isFastMode(mode) && (mode !== "ultrafast" || speedModels.get(id)));
}

export function loadSettings(path: string): Settings {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return defaults();
    throw error;
  }
  const data = JSON.parse(raw);
  if (!validSettings(data)) throw new Error("Invalid speed preferences");
  return data;
}

// Pi and OMP can share this file. Reserve the pending write before reading the
// latest values so a warning update cannot restore stale confirmation settings.
export function updateSettings(path: string, change: (current: Settings) => Settings): Settings {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = path + ".pending";
  const fd = openSync(temporary, "wx", 0o600);
  let committed = false;
  try {
    const settings = change(loadSettings(path));
    if (!validSettings(settings)) throw new Error("Invalid speed preferences");
    writeFileSync(fd, JSON.stringify(settings, null, 2) + "\n");
    renameSync(temporary, path);
    committed = true;
    return settings;
  } finally {
    closeSync(fd);
    if (!committed) rmSync(temporary, { force: true });
  }
}

export function startingMode(settings: Settings): FastMode {
  return settings.remember === "Yes" && settings.last ? settings.last : settings.defaultMode;
}

const labels = {
  defaultMode: "Default mode", remember: "Remember last used mode", models: "Per-model preferences",
  activation: "Automatic activation", confirmation: "Ultrafast confirmation",
  warnings: "Usage warnings", footer: "Footer indicator", startup: "Startup notification",
};
const titleCase = (text: string) => text[0].toUpperCase() + text.slice(1);
type UI = ExtensionCommandContext["ui"];

async function editModels(ui: UI, draft: Settings): Promise<void> {
  const ids = [...speedModels.keys()];
  while (true) {
    const rows = ids.map(id => id.padEnd(17) + (speedModels.get(id) ? "Fast / Ultrafast" : "Fast").padEnd(20)
      + titleCase(draft.models[id] ?? "Inherit"));
    const choice = await ui.select("Codex models · Supported speeds · Preference", [...rows, "Back"]);
    const id = ids[rows.indexOf(choice ?? "")];
    if (!id) return;
    const options = ["Inherit", "Normal", "Fast"];
    if (speedModels.get(id)) options.push("Ultrafast");
    const selected = (await ui.select(id, options))?.toLowerCase();
    if (selected === "inherit") delete draft.models[id];
    else if (isFastMode(selected)) draft.models[id] = selected;
  }
}

export async function editSettings(ui: UI, saved: Settings): Promise<Settings | undefined> {
  let draft = structuredClone(saved);
  const keys = Object.keys(labels) as (keyof typeof labels)[];
  while (true) {
    const rows = keys.map(key => labels[key].padEnd(28) +
      (key === "models" ? Object.keys(draft.models).length + " configured ›" : titleCase(draft[key])));
    const selected = await ui.select("Codex Fast Mode · Settings", [...rows, "Reset to defaults", "Save and close", "Cancel"]);
    if (!selected || selected === "Cancel") return;
    if (selected === "Save and close") return draft;
    if (selected === "Reset to defaults") {
      if (await ui.confirm("Reset speed settings?", "Clear model preferences and remembered choices when you save?")) draft = defaults();
      continue;
    }
    const key = keys[rows.indexOf(selected)];
    if (key === "models") {
      await editModels(ui, draft);
      continue;
    }
    const options = choices[key].map(titleCase);
    const choice = await ui.select(labels[key], options);
    if (!choice) continue;
    Object.assign(draft, { [key]: choices[key][options.indexOf(choice)] });
  }
}
