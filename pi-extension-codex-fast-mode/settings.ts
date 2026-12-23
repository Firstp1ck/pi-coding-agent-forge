import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";

export type FastMode = keyof typeof choices.defaultMode;
export function isFastMode(value: unknown): value is FastMode {
  return typeof value === "string" && Object.hasOwn(choices.defaultMode, value);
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
  defaultMode: { normal: "normal", fast: "fast", ultrafast: "ultrafast" },
  remember: { off: "No", on: "Yes" },
  activation: { interactive: "Interactive only", all: "All sessions" },
  confirmation: { always: "Always", once: "Once per session", never: "Never" },
  warnings: { always: "Always", first: "First time", never: "Never" },
  footer: { always: "Always", enabled: "When enabled", hidden: "Hidden" },
  startup: { off: "Off", on: "On" },
} as const;
export const modes = Object.values(choices.defaultMode);
type Option = keyof typeof choices;
const optionKeys = Object.keys(choices) as Option[];
type Value<T> = T[keyof T];
export type Settings = { [K in Option]: Value<typeof choices[K]> } & {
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
  return !!value && optionKeys.every(key => Object.values<string>(choices[key]).includes(value[key])) &&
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

function modelOptions(id: string): string[] {
  if (!speedModels.has(id)) return [];
  return ["inherit", ...modes.filter(mode => mode !== "ultrafast" || speedModels.get(id))];
}

function setModelPreference(draft: Settings, id: string, mode: string): void {
  if (mode === "inherit") delete draft.models[id];
  else if (isFastMode(mode)) draft.models[id] = mode;
}

function modelRows(settings: Settings): string[] {
  return [...speedModels].map(([id, ultra]) => id.padEnd(17) + (ultra ? "Fast / Ultrafast" : "Fast").padEnd(20)
    + titleCase(settings.models[id] ?? "Inherit"));
}

async function editModels(ui: UI, draft: Settings): Promise<void> {
  const ids = [...speedModels.keys()];
  while (true) {
    const rows = modelRows(draft);
    const choice = await ui.select("Codex models · Supported speeds · Preference", [...rows, "Back"]);
    const id = ids[rows.indexOf(choice ?? "")];
    if (!id) return;
    const selected = await ui.select(id, modelOptions(id).map(titleCase));
    if (selected) setModelPreference(draft, id, selected.toLowerCase());
  }
}

export async function editSettings(ui: UI, draft: Settings): Promise<Settings | undefined> {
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
    const values = Object.values<string>(choices[key]);
    const options = values.map(titleCase);
    const choice = await ui.select(labels[key], options);
    if (!choice) continue;
    Object.assign(draft, { [key]: values[options.indexOf(choice)] });
  }
}

export type SettingsEdit = (draft: Settings) => Settings | undefined | Promise<Settings | undefined>;

function suggestions(values: string[], prefix: string, lead = "") {
  return values.filter(value => value.startsWith(prefix)).map(label => ({ label, value: lead + label }));
}

function modelSuggestions(prefix: string) {
  const [id, mode, extra] = prefix.trimStart().toLowerCase().split(/\s+/);
  if (extra !== undefined) return [];
  if (mode === undefined) return suggestions([...speedModels.keys()], id);
  // Pi replaces the entire argument string, including the already selected model.
  return suggestions(modelOptions(id), mode, id + " ");
}

export function registerSettingsCommands(
  pi: ExtensionAPI,
  read: (ctx: ExtensionCommandContext) => Settings,
  change: (ctx: ExtensionCommandContext, edit: SettingsEdit) => Promise<void>,
): void {
  for (const key of optionKeys) {
    const name = "fast-mode-" + (key === "defaultMode" ? "default" : key);
    const options: Record<string, string> = choices[key];
    const tokens = Object.keys(options);
    const usage = `/${name} <${tokens.join("|")}>`;
    pi.registerCommand(name, {
      description: `${labels[key]} · ${tokens.join(" / ")}`,
      getArgumentCompletions: prefix => suggestions(tokens, prefix.trimStart().toLowerCase()),
      handler: async (args, ctx) => {
        const token = args.trim().toLowerCase();
        if (!Object.hasOwn(options, token)) return ctx.ui.notify(`Usage: ${usage}`, "warning");
        await change(ctx, draft => ({ ...draft, [key]: options[token] }));
      },
    });
  }

  pi.registerCommand("fast-mode-model", {
    description: "Set a model speed or use inherit to remove its override",
    getArgumentCompletions: modelSuggestions,
    handler: async (args, ctx) => {
      const [id, mode, extra] = args.trim().toLowerCase().split(/\s+/);
      const options = modelOptions(id);
      if (extra !== undefined || !options.includes(mode)) {
        const usage = options.length ? `${id} <${options.join("|")}>` : "<model> <speed>";
        return ctx.ui.notify(`Usage: /fast-mode-model ${usage}. See /fast-mode-models.`, "warning");
      }
      await change(ctx, draft => {
        setModelPreference(draft, id, mode);
        return draft;
      });
    },
  });

  pi.registerCommand("fast-mode-models", {
    description: "List Codex models, supported speeds and saved overrides",
    handler: async (args, ctx) => {
      if (args.trim()) return ctx.ui.notify("Usage: /fast-mode-models", "warning");
      ctx.ui.notify(["Codex models · Supported speeds · Preference", ...modelRows(read(ctx))].join("\n"), "info");
    },
  });

  pi.registerCommand("fast-mode-settings", {
    description: "Show saved Codex speed settings and model overrides",
    handler: async (args, ctx) => {
      if (args.trim()) return ctx.ui.notify("Usage: /fast-mode-settings", "warning");
      const saved = read(ctx);
      const rows = optionKeys.map(key => `${labels[key]}: ${titleCase(saved[key])}`);
      if (saved.remember === "Yes") rows.push(`Last mode: ${saved.last ?? "unset"}`);
      const overrides = Object.entries(saved.models).map(([id, mode]) => `${id} = ${mode}`);
      rows.push(`Per-model preferences: ${overrides.join(", ") || "None"}`);
      ctx.ui.notify(rows.join("\n"), "info");
    },
  });

  pi.registerCommand("fast-mode-reset", {
    description: "Reset saved Codex speed preferences after confirmation",
    handler: async (args, ctx) => {
      if (args.trim()) return ctx.ui.notify("Usage: /fast-mode-reset", "warning");
      await change(ctx, async () => await ctx.ui.confirm("Reset speed settings?",
        "Clear all speed preferences, model overrides and warning history?") ? defaults() : undefined);
    },
  });
}
