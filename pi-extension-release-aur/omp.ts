import type { ExtensionAPI, ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import type { ExtensionAPI as PiAPI, ExtensionCommandContext as PiContext } from "@earendil-works/pi-coding-agent";
import releaseAur from "./core.ts";
import { createReleaseLifetime } from "./native-lifetime.mjs";
import { createOutputPanel } from "./omp-ui.ts";

export default function ompReleaseAur(omp: ExtensionAPI) {
  const lifetime = createReleaseLifetime();
  const signals = new WeakMap<object, AbortSignal>();
  let closePanel: (() => void) | undefined;
  let reopenPanel: (() => void) | undefined;
  let current: ExtensionCommandContext | undefined;
  let core: ReturnType<typeof releaseAur>;
  const invalidate = () => {
    lifetime.invalidate();
    closePanel?.();
    reopenPanel = undefined;
    core?.cancel();
    current?.ui.setWidget("release-aur:setup", undefined);
    current?.ui.setStatus("release-aur", undefined);
  };
  omp.on("session_start", invalidate);
  omp.on("session_switch", invalidate);
  omp.on("session_branch", invalidate);
  omp.on("session_tree", invalidate);
  omp.on("session_clear", invalidate);
  omp.on("session_shutdown", async () => {
    invalidate();
    await core.shutdown();
  });

  const adapted = new Proxy(omp, { get(target, key) {
    if (key !== "registerCommand") return Reflect.get(target, key);
    return (name: string, command: any) => target.registerCommand(name, { ...command,
      handler: async (args: string, ctx: ExtensionCommandContext) => {
        const control = /^(abort|toggle|logs close)\s*$/.test(args.trim());
        if (!control && !core.isRunning()) invalidate();
        current = ctx;
        const owned = lifetime.signal;
        const active = () => !owned.aborted;
        const widgets = new Map<string, string[]>();
        let panel: ReturnType<typeof createOutputPanel> | undefined;
        let finish: (() => void) | undefined;
        let panelController: AbortController | undefined;
        let inputOwner: object | undefined;
        const refresh = () => panel?.update(
          widgets.get("release-aur:logs") ?? widgets.get("release-aur:output") ?? [],
          widgets.get("release-aur:footer") ?? [],
        );
        const close = () => { finish?.(); panelController?.abort(); panel = undefined; finish = undefined; };
        const dialog = async <T,>(open: () => Promise<T>): Promise<T> => {
          owned.throwIfAborted();
          closePanel?.();
          // Let the focused output view unmount before native dialog presentation.
          // A session boundary during this scheduled hop must not open a dialog.
          await new Promise<void>((resolve) => ctx.setTimeout(() => resolve(), 0));
          return lifetime.answer(owned, open);
        };
        const mapped = { ...ctx, ui: { ...ctx.ui,
          select: (title: string, options: string[]) => dialog(() => ctx.ui.select(title, options, { signal: owned })),
          confirm: (title: string, message: string) => dialog(() => ctx.ui.confirm(title, message, { signal: owned })),
          input: (title: string, placeholder?: string) => dialog(() => ctx.ui.input(title, placeholder, { signal: owned })),
          notify: (message: string, level?: "info" | "warning" | "error") => { if (active()) ctx.ui.notify(message, level); },
          setStatus: (key: string, text?: string) => { if (active()) ctx.ui.setStatus(key, text); },
          setWorkingMessage: (text?: string) => { if (active()) ctx.ui.setWorkingMessage(text); },
          setWidget: (key: string, content?: string[], options?: any) => {
            if (!active()) return;
            if (key === "release-aur:setup") { ctx.ui.setWidget(key, content, options); return; }
            if (content) widgets.set(key, content); else widgets.delete(key);
            refresh();
          },
          onTerminalInput: (input: (data: string) => unknown) => {
            let viewOwner: object | undefined;
            let subscribed = true;
            const runningOutput = widgets.has("release-aur:output");
            const open = () => {
              if (!subscribed) return;
              owned.throwIfAborted();
              closePanel?.();
              panelController = new AbortController();
              const signal = AbortSignal.any([owned, panelController.signal]);
              const owner = {};
              viewOwner = owner;
              inputOwner = owner;
              const closeOwned = () => { if (inputOwner === owner) close(); };
              closePanel = closeOwned;
              void ctx.ui.custom<void>((ui, _theme, _keys, done) => {
                signal.throwIfAborted();
                finish = () => done();
                panel = createOutputPanel(ui, closeOwned, input);
                refresh();
                return panel.node;
              }, { signal }).catch((error: unknown) => {
                if (!signal.aborted) ctx.ui.notify(`release-aur output failed: ${String(error)}`, "error");
              });
            };
            // Saved logs are secondary views; they must not take the running
            // workflow's reopen handle when its output is temporarily hidden.
            if (runningOutput) reopenPanel = open;
            open();
            return () => {
              subscribed = false;
              if (reopenPanel === open) reopenPanel = undefined;
              if (inputOwner === viewOwner) close();
            };
          },
        } } as unknown as PiContext;
        signals.set(mapped, owned);
        // Start native work after command dispatch releases the terminal input
        // transaction. Otherwise an explicit-target run can hold redraws until
        // its subprocess and subsequent confirmation have both finished.
        ctx.setTimeout(async () => {
          if (owned.aborted) return;
          if (args.trim() === "toggle") reopenPanel?.();
          try { await command.handler(args, mapped); }
          catch (error) {
            if (!owned.aborted) throw error;
          }
        }, 0);
      },
    });
  } });
  core = releaseAur(adapted as unknown as PiAPI, { signal: (ctx) => signals.get(ctx)! });
}
