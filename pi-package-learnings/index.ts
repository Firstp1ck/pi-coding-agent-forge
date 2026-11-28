import { getSettingsListTheme, type ExtensionAPI, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Container, Input, Key, matchesKey, type SettingItem, SettingsList, truncateToWidth } from "@earendil-works/pi-tui";
import { registerLearnings, type SetupSettings } from "./core.ts";
import * as path from "node:path";
import * as os from "node:os";

function normalizeDir(input: string): string {
  return path.resolve(input.startsWith("~/") ? path.join(os.homedir(), input.slice(2)) : input);
}
function yesNo(value: boolean): "yes" | "no" { return value ? "yes" : "no"; }

async function configureSetupSettings(
  ctx: ExtensionCommandContext,
  initial: SetupSettings,
): Promise<SetupSettings | undefined> {
  const values = { ...initial };
  let cancelled = false;

  await ctx.ui.custom((tui, theme, _keybindings, done) => {
    let submenuActive = false;
    const inputSubmenu = (label: string, fallbackValue: string, getInitialValue?: () => string) => (currentValue: string, submit: (selectedValue?: string) => void) => {
      submenuActive = true;
      const initialValue = getInitialValue?.() || currentValue.replace(/\s*->.*$/, "") || fallbackValue;
      const input = new Input();
      input.setValue(initialValue);
      input.onSubmit = (value) => {
        submenuActive = false;
        submit(value.trim() || initialValue);
      };
      input.onEscape = () => {
        submenuActive = false;
        submit(undefined);
      };
      return {
        render(width: number) {
          return [
            truncateToWidth(theme.fg("accent", theme.bold(`Edit ${label}`)), width, ""),
            truncateToWidth(theme.fg("dim", "Enter saves input · Esc cancels input"), width, ""),
            "",
            ...input.render(width),
          ];
        },
        invalidate() {},
        handleInput(data: string) {
          input.handleInput(data);
        },
      };
    };

    const items: SettingItem[] = [
      { id: "targetDir", label: "Archive directory", currentValue: values.targetDir, submenu: inputSubmenu("Archive directory", values.targetDir) },
      { id: "envFile", label: "Env file", currentValue: values.envFile, submenu: inputSubmenu("Env file", values.envFile) },
      { id: "stableSymlink", label: "Stable symlink", currentValue: `${values.stableSymlink} -> ${values.targetDir}`, submenu: inputSubmenu("Stable symlink target directory", values.targetDir, () => values.targetDir) },
      { id: "timer", label: "Daily timer", currentValue: values.useTimer ? values.timer : "disabled", values: [values.timer, "disabled"], submenu: inputSubmenu("Daily timer", values.useTimer ? values.timer : "disabled") },
      { id: "installScripts", label: "Install scripts into archive", currentValue: yesNo(values.installScripts), values: ["yes", "no"] },
      { id: "createReadme", label: "Create README if missing", currentValue: yesNo(values.createReadme), values: ["yes", "no"] },
      { id: "generateSummary", label: "Generate summary/index now", currentValue: yesNo(values.generateSummary), values: ["yes", "no"] },
      { id: "backupExisting", label: "Back up existing replaced files", currentValue: yesNo(values.backupExisting), values: ["yes", "no"] },
      { id: "notes", label: "Existing troubleshooting notes", currentValue: "keep", values: ["keep", "skip"] },
      { id: "notifications", label: "Sync notifications", currentValue: "yes if notify-send exists", values: ["yes if notify-send exists", "no"] },
    ];

    const container = new Container();
    container.addChild(
      new (class {
        render(width: number) {
          return [
            truncateToWidth(theme.fg("accent", theme.bold("LEARNINGS setup settings")), width, ""),
            truncateToWidth(theme.fg("dim", "Toggle yes/no values in the right column."), width, ""),
            "",
          ];
        }
        invalidate() {}
      })(),
    );

    const settingsTheme = getSettingsListTheme();
    let settingsList: SettingsList;
    settingsList = new SettingsList(
      items,
      Math.min(items.length + 2, 20),
      {
        ...settingsTheme,
        hint: (text) => text.includes("Enter/Space to change") ? "" : settingsTheme.hint(text),
      },
      (id, newValue) => {
        const enabled = newValue === "yes";
        if (id === "targetDir") values.targetDir = normalizeDir(newValue);
        else if (id === "envFile") values.envFile = normalizeDir(newValue);
        else if (id === "stableSymlink") values.targetDir = normalizeDir(newValue.replace(/\s*->.*$/, ""));
        else if (id === "timer") {
          const lowered = newValue.toLowerCase();
          values.useTimer = !(lowered === "disabled" || lowered === "none" || lowered === "no" || lowered === "skip");
          if (values.useTimer) values.timer = newValue;
        }
        else if (id === "installScripts") values.installScripts = enabled;
        else if (id === "createReadme") values.createReadme = enabled;
        else if (id === "generateSummary") values.generateSummary = enabled;
        else if (id === "backupExisting") values.backupExisting = enabled;

        settingsList.updateValue("targetDir", values.targetDir);
        settingsList.updateValue("envFile", values.envFile);
        settingsList.updateValue("stableSymlink", `${values.stableSymlink} -> ${values.targetDir}`);
        settingsList.updateValue("timer", values.useTimer ? values.timer : "disabled");
      },
      () => {
        cancelled = true;
        done(undefined);
      },
    );

    container.addChild(settingsList);
    container.addChild(
      new (class {
        render(width: number) {
          return [
            truncateToWidth(theme.fg("dim", "  ↑/↓ or j/k move · Enter/Space change/edit · Ctrl+S save setup · Esc/Ctrl+C cancel"), width, ""),
          ];
        }
        invalidate() {}
      })(),
    );

    return {
      render(width: number) {
        return container.render(width);
      },
      invalidate() {
        container.invalidate();
      },
      handleInput(data: string) {
        if (!submenuActive && matchesKey(data, Key.ctrl("s"))) done(undefined);
        else if (!submenuActive && data === "j") settingsList.handleInput?.("\u001b[B");
        else if (!submenuActive && data === "k") settingsList.handleInput?.("\u001b[A");
        else settingsList.handleInput?.(data);
        tui.requestRender();
      },
    };
  });

  return cancelled ? undefined : values;
}


export default function learningsExtension(pi: ExtensionAPI): void {
  registerLearnings(pi, configureSetupSettings);
}
