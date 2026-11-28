import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import { registerLearnings, type SetupSettings } from "./core.ts";

async function configureSetup(ctx: ExtensionCommandContext, initial: SetupSettings, signal?: AbortSignal): Promise<SetupSettings | undefined> {
  const draft = { ...initial };
  while (true) {
    const rows = [
      `Archive directory: ${draft.targetDir}`,
      `Env file: ${draft.envFile}`,
      `Stable symlink: ${draft.stableSymlink} -> ${draft.targetDir}`,
      `Daily timer: ${draft.useTimer ? draft.timer : "disabled"}`,
      `Install scripts into archive: ${draft.installScripts ? "yes" : "no"}`,
      `Create README if missing: ${draft.createReadme ? "yes" : "no"}`,
      `Generate summary/index now: ${draft.generateSummary ? "yes" : "no"}`,
      `Back up existing replaced files: ${draft.backupExisting ? "yes" : "no"}`,
      "Apply setup",
      "Cancel",
    ];
    const selected = await ctx.ui.select("LEARNINGS setup settings", rows, { signal });
    if (signal?.aborted || selected === undefined || selected === "Cancel") return undefined;
    if (selected === "Apply setup") return draft;
    const index = rows.indexOf(selected);
    if (index >= 4 && index <= 7) {
      const key = (["installScripts", "createReadme", "generateSummary", "backupExisting"] as const)[index - 4];
      draft[key] = !draft[key];
    } else if (index >= 0 && index <= 3) {
      // Native input uses a placeholder, so keep the current value on an empty submission.
      const key = (["targetDir", "envFile", "targetDir", "timer"] as const)[index];
      const value = await ctx.ui.input(index === 3 ? "Daily timer, HH:MM or disabled" : rows[index].split(":")[0], draft[key], { signal });
      if (signal?.aborted) return undefined;
      if (value === undefined || !value.trim()) continue;
      if (index === 3) {
        draft.useTimer = !["disabled", "none", "no", "skip"].includes(value.trim().toLowerCase());
        if (draft.useTimer) draft.timer = value.trim();
      } else {
        const trimmed = value.trim();
        draft[key] = resolve(trimmed.startsWith("~/") ? join(homedir(), trimmed.slice(2)) : trimmed);
      }
    }
  }
}

export default function learningsExtension(omp: ExtensionAPI): void {
  let pending: AbortController | undefined;
  const cancel = () => { pending?.abort(); };
  omp.on("session_shutdown", cancel);
  omp.on("session_switch", cancel);
  omp.on("session_branch", cancel);
  omp.on("session_tree", cancel);
  omp.on("session_clear", cancel);
  registerLearnings<ExtensionCommandContext>({
    registerTool(tool) {
      const native = { ...tool, concurrency: "exclusive" as const, loadMode: "essential" as const };
      omp.registerTool(native);
    },
    registerCommand: (name, command) => omp.registerCommand(name, {
      ...command,
      async handler(args, ctx) {
        if (pending) {
          ctx.ui.notify("LEARNINGS setup is already open.", "warning");
          return;
        }
        pending = new AbortController();
        try { await command.handler(args, ctx); }
        finally { pending = undefined; }
      },
    }),
  }, (ctx, initial) => configureSetup(ctx, initial, pending?.signal));
}
