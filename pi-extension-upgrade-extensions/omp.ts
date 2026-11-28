import { getPluginsPackageJson } from "@oh-my-pi/pi-utils";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { selectTuiResources } from "@firstpick/pi-utils/omp/tui-resource-selector";
import { commandJson, latestVersion, registryPlugins, upgradeResult } from "./omp-update.mjs";

export default function upgradeOmpExtensions(omp: ExtensionAPI) {
  let running = false;
  let lifetime = new AbortController();
  omp.on("session_shutdown", () => lifetime.abort());
  const resetLifetime = () => { lifetime.abort(); lifetime = new AbortController(); };
  omp.on("session_switch", resetLifetime);
  omp.on("session_branch", resetLifetime);
  omp.on("session_tree", resetLifetime);
  omp.on("session_clear", resetLifetime);
  omp.registerCommand("extensions-update", {
    description: "Check npm-installed OMP plugins; choose updates or use 'all'",
    handler: async (args, ctx) => {
      const argument = args.trim().toLowerCase();
      if (argument && argument !== "all") {
        ctx.ui.notify("Use /extensions-update or /extensions-update all.", "warning");
        return;
      }
      if (running) { ctx.ui.notify("An extension update is already running.", "warning"); return; }
      if (argument !== "all" && ctx.mode !== "tui") {
        ctx.ui.notify("Select updates in interactive OMP, or explicitly use /extensions-update all.", "warning");
        return;
      }
      running = true;
      const signal = lifetime.signal;
      const notify = (message: string, level: "info" | "warning" | "error" = "info") => ctx.ui.notify(message, level);
      const native = (argv: string[], operation: string, timeout = 30_000) =>
        commandJson(ctx.cwd, "omp", argv, operation, { signal, timeout });
      try {
        const list = await native(["plugin", "list", "--json"], "List OMP plugins");
        const plugins = await registryPlugins(list, getPluginsPackageJson(), notify);
        if (!plugins.length) { notify("No registry-installed npm plugins to check.", "warning"); return; }
        const candidates: { name: string; installed: string; latest: string }[] = [];
        let lookupFailures = 0;
        for (const plugin of plugins) {
          signal.throwIfAborted();
          try {
            const latest = latestVersion(await commandJson(ctx.cwd, "npm", ["view", plugin.name, "version", "--json"],
              `Look up ${plugin.name}`, { signal }), plugin.name);
            if (Bun.semver.order(plugin.installed, latest) < 0) candidates.push({ ...plugin, latest });
          } catch (error) {
            signal.throwIfAborted();
            lookupFailures++;
            notify(`Skip ${plugin.name}: ${error instanceof Error ? error.message : String(error)}`, "warning");
          }
        }
        if (!candidates.length) {
          notify(lookupFailures ? `No updates found among checked plugins; ${lookupFailures} lookup(s) failed.` :
            "All checked npm plugins are up-to-date.", lookupFailures ? "warning" : "info");
          return;
        }
        const selected = argument === "all" ? candidates.map(({ name }) => name) : await selectTuiResources({ ui: {
          custom: (factory: any) => ctx.ui.custom(factory, { signal }),
        } }, {
          title: "Select OMP plugin updates",
          subtitle: "Enter toggles a plugin. Ctrl+S starts selected updates. Escape cancels.",
          resources: candidates.map(({ name }) => name), enabledResourceNames: [],
          resourcePresentation: candidates.map(({ name, installed, latest }) => ({
            name, label: name, discovery: `${installed} -> ${latest}`, description: `Upgrade ${name} through OMP's plugin manager.`,
          })),
        });
        signal.throwIfAborted();
        if (selected == null) { notify("Update cancelled."); return; }
        if (!selected.length) { notify("No extensions selected.", "warning"); return; }
        let updated = 0;
        for (const candidate of candidates.filter(({ name }) => selected.includes(name))) {
          signal.throwIfAborted();
          notify(`Updating ${candidate.name} -> latest`);
          try {
            const result = upgradeResult(await native(["plugin", "upgrade", candidate.name, "--json"],
              `Upgrade ${candidate.name}`, 120_000), candidate.name);
            updated++;
            notify(`${result.changed ? "Updated" : "Already current"} ${candidate.name}@${result.to}`, "info");
          } catch (error) {
            signal.throwIfAborted();
            notify(error instanceof Error ? error.message : String(error), "error");
          }
        }
        notify(`extensions-update finished. Updated: ${updated}/${selected.length}`);
        if (updated && ctx.mode === "tui") {
          const reload = await ctx.ui.select("Reload OMP now?", ["Yes", "No"], { signal });
          signal.throwIfAborted();
          if (reload === "Yes") await ctx.reload();
        }
      } catch (error) {
        notify(signal.aborted ? "Extension update cancelled. Check OMP plugin state before retrying an interrupted upgrade." :
          (error instanceof Error ? error.message : String(error)), signal.aborted ? "warning" : "error");
      } finally { running = false; }
    },
  });
}
