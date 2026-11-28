import { buildSessionContext, getActiveSkills } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiAPI, ExtensionCommandContext as PiContext } from "@earendil-works/pi-coding-agent";
import { wrap } from "@oh-my-pi/pi-tui/text/width";
import { jsx, signal } from "@oh-my-pi/pi-tui";
import { selectTuiSetupOption } from "@firstpick/pi-utils/omp/tui-setup-option-selector";
import { estimateInitialPromptInput, formatTokens } from "@firstpick/pi-utils/tokens";
import { createStatsExtension, statsToolInfo } from "./stats.ts";

type Context = PiContext & { native: ExtensionCommandContext };
const views = {
  "Daily dashboard": "firstpick-stats",
  "Initial prompt details": "stats-pi",
  "Current context": "stats-tokens",
  "Model comparison": "stats-model-compare",
  "Most expensive sessions": "stats-most-expense",
  "Cost trend": "stats-cost-trend",
  "Cache share": "stats-cache",
  "Active days": "stats-last",
} as const;

export default function statsExtension(pi: ExtensionAPI) {
  const commands = new Map<string, { handler: (args: string, ctx: PiContext) => Promise<void> }>();
  let lifetime = new AbortController();
  let stopped = false;
  const reset = () => {
    lifetime.abort();
    lifetime = new AbortController();
  };
  for (const event of ["session_start", "session_switch", "session_branch", "session_tree"] as const) pi.on(event, reset);
  pi.on("session_shutdown", () => { stopped = true; lifetime.abort(); });

  const context = (ctx: ExtensionCommandContext): Context => new Proxy(ctx, {
    get(target, key) {
      if (key === "native") return target;
      // This copy is analysis-only. Never return replacement prompt blocks to the host.
      if (key === "getContextUsage") return () => {
        const usage = target.getContextUsage();
        // Native occupancy includes heuristic tokens, even before a provider response.
        return usage ? { tokens: null, contextWindow: usage.contextWindow, percent: null } : null;
      };
      if (key === "getSystemPrompt") return () => target.getSystemPrompt().join("");
      return Reflect.get(target, key);
    },
  }) as unknown as Context;

  const chooseView = async (ctx: Context, args: string) => {
    if (!ctx.native.hasUI) {
      ctx.ui.notify("Stats views require the interactive OMP terminal. Use a focused stats command for text output.", "info");
      return;
    }
    const signal = lifetime.signal;
    const chooserContext = new Proxy(ctx.native, {
      get(target, key) {
        if (key !== "ui") return Reflect.get(target, key);
        return new Proxy(target.ui, {
          get(ui, property) {
            if (property === "custom") return (factory: Parameters<typeof ui.custom>[0]) => ui.custom(factory, { signal });
            return Reflect.get(ui, property);
          },
        });
      },
    });
    const choice = await selectTuiSetupOption(chooserContext, { title: "Stats views", options: Object.keys(views) });
    if (signal.aborted || !choice) return;
    const command = views[choice as keyof typeof views];
    await commands.get(command)?.handler(command === "stats-pi" ? "detailed" : args, ctx);
  };

  const api = new Proxy(pi, {
    get(target, key) {
      if (key === "registerCommand") return (name: string, definition: { handler: (args: string, ctx: PiContext) => Promise<void> }) => {
        commands.set(name, definition);
        target.registerCommand(name, {
          ...definition,
          handler: async (args, ctx) => {
            const mapped = context(ctx);
            const commandSignal = lifetime.signal;
            try {
              if (name === "firstpick-stats" && args.trim().toLowerCase() === "views") await chooseView(mapped, "");
              else await definition.handler(args, mapped);
            } catch (error) {
              if (!commandSignal.aborted && !stopped && !(error instanceof Error && error.name === "AbortError")) throw error;
            }
          },
        });
      };
      if (key === "on") return (name: string, handler: (event: unknown, ctx: PiContext) => unknown) =>
        target.on(name as "session_start", (event, ctx) => handler(event, context(ctx as ExtensionCommandContext)));
      return Reflect.get(target, key);
    },
  }) as unknown as PiAPI;

  createStatsExtension(api, {
    native: true,
    registerLifecycle: (reset) => {
      for (const event of ["session_start", "session_switch", "session_branch", "session_tree", "session_shutdown"] as const) pi.on(event, reset);
    },
    contextNote: (ctx) => {
      const usage = (ctx as Context).native.getContextUsage();
      return usage ? `OMP current-context estimate from host: ~${formatTokens(usage.tokens)} tok (${usage.percent.toFixed(1)}%). Provider-recorded usage is in session totals.` : "OMP current-context estimate unavailable.";
    },
    buildSessionContext,
    formatSkillsForPrompt: () => "",
    promptOptions: (ctx) => {
      const nativeBlocks = (ctx as Context).native.getSystemPrompt().slice();
      const text = nativeBlocks.join("");
      const skillSections = [...text.matchAll(/<skills>([\s\S]*?)<\/skills>/g)].map((match) => match[1]);
      const xml = (name: string) => name.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
      return {
        nativeBlocks,
        nativeCwd: (ctx as Context).native.cwd,
        skills: getActiveSkills().filter((skill) => skillSections.some((section) => section.includes(`<skill name="${xml(skill.name)}">`) || section.split("\n").some((line) => line.startsWith(`- ${xml(skill.name)}:`)))),
      };
    },
    snapshot: async (_api, ctx, getCalibration) => {
      const systemPrompt = ctx.getSystemPrompt();
      const active = new Set(pi.getActiveTools());
      const tools = pi.getAllTools().filter((tool) => active.has(tool.name)).map(statsToolInfo);
      return {
        key: `${ctx.sessionManager.getSessionId()}:${ctx.model?.provider}/${ctx.model?.id}`,
        systemPrompt,
        tools,
        estimate: estimateInitialPromptInput({ systemPrompt, activeTools: [...active], allTools: tools, calibration: getCalibration(ctx) }),
        source: "fallback",
        settled: true,
        attempts: 1,
        warning: "Heuristic estimate from native OMP prompt blocks and active tool schemas. Resource attribution inside blocks is unavailable; provider-recorded usage remains separate.",
      };
    },
    startCalibration: async (ctx, prompt) => {
      const native = (ctx as Context).native;
      const parentSession = native.sessionManager.getSessionFile();
      if (!parentSession) {
        ctx.ui.notify("Isolated calibration requires a saved session and is unavailable with --no-session. Your conversation is unchanged.", "warning");
        return;
      }
      ctx.ui.notify("Starting isolated calibration session…", "info");
      let targetFile: string | undefined;
      const result = await native.newSession({
        parentSession,
        setup: async (manager) => { targetFile = manager.getSessionFile(); },
      });
      if (result.cancelled || stopped || !targetFile || native.sessionManager.getSessionFile() !== targetFile) return;
      await pi.sendUserMessage(prompt);
    },
    show: async (ctx, lines, title) => {
      const mapped = ctx as Context;
      if (!mapped.native.hasUI) { ctx.ui.notify(lines.join("\n"), "info"); return; }
      const signalAtOpen = lifetime.signal;
      const selected = signal("0");
      const action = await mapped.native.ui.custom<string>((ui, _theme, _keys, done) => {
        const rows = () => lines.flatMap((line) => wrap(line || " ", Math.max(12, ui.size().columns - 10)));
        return jsx("picker", {
          title,
          subtitle: "Recorded session usage and separate prompt estimates",
          layout: "rows",
          preview: "none",
          size: "lg",
          items: () => rows().map((line, index) => ({ id: String(index), label: line })),
          selected,
          term: () => ({ maxRows: Math.max(5, Math.min(32, ui.size().rows - 12)), rows: Object.fromEntries(rows().map((line, index) => [String(index), line])) }),
          actions: [
            { id: "details", label: "Prompt details", keys: ["ctrl", "d"] },
            { id: "views", label: "Views", keys: ["ctrl", "v"] },
            { id: "close", label: "Close", keys: ["esc"] },
          ],
          onSelect: (id: string) => selected.set(id),
          onAction: done,
          onKey: (key: { id: string; kind: string }) => {
            if (key.kind !== "release" && ["escape", "ctrl+c"].includes(key.id)) { done("close"); return true; }
            return false;
          },
        });
      }, { signal: signalAtOpen });
      if (signalAtOpen.aborted) return;
      if (action === "details") await commands.get("stats-pi")?.handler("detailed", ctx);
      else if (action === "views") await chooseView(mapped, "");
    },
  });
}
