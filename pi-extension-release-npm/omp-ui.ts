import { jsx, signal } from "@oh-my-pi/pi-tui";
import { widgetKeyMatches } from "@oh-my-pi/pi-tui/term/keymap";
import type { ExtensionCommandContext } from "@oh-my-pi/pi-coding-agent";
import type { PlannedPublishTarget } from "./core.ts";
import type { ReleaseOutputSnapshot, ReleaseOutputWindow } from "./release-ui.ts";

const navigation = (key: Parameters<typeof widgetKeyMatches>[0]) =>
  (["select.up", "select.down", "select.pageUp", "select.pageDown"] as const).some(action => widgetKeyMatches(key, action));

/** Native check and publication drafts settle only on explicit confirmation. */
export async function pickPackages<T>(ctx: ExtensionCommandContext, owned: AbortSignal, config: {
  title: string; targets: readonly T[]; label(target: T): string; checks?: boolean; summary?: string;
}): Promise<T[] | undefined> {
  owned.throwIfAborted();
  const answer = await ctx.ui.custom<T[] | undefined>((ui, _theme, _keys, done) => {
    const enabled = signal(new Set(config.checks ? config.targets.map((_, i) => i) : []));
    const pane = signal("packages");
    const positions = { packages: "0", summary: "0" };
    const selected = signal("0");
    const message = signal("");
    const summary = (config.summary ?? "").split(/\r?\n/);
    const items = () => pane() === "packages"
      ? config.targets.map((target, i) => ({ id: String(i), label: `${enabled().has(i) ? "[x]" : "[ ]"} ${config.label(target)}` }))
      : summary.map((line, i) => ({ id: String(i), label: line || " " }));
    const toggle = () => {
      if (pane() !== "packages") return;
      const index = Number(selected());
      if (!config.targets[index]) return;
      const next = new Set(enabled());
      if (next.has(index)) next.delete(index); else next.add(index);
      enabled.set(next); message.set("");
    };
    const confirm = () => {
      owned.throwIfAborted();
      if (!enabled().size) { message.set("Nothing selected. Space toggles, Esc cancels."); return; }
      done(config.targets.filter((_, i) => enabled().has(i)));
    };
    return jsx("picker", {
      title: () => `${config.title} · ${enabled().size}/${config.targets.length} selected`,
      subtitle: () => `${pane() === "summary" ? "Preflight summary" : "Packages"} · ${message() || (config.checks ? "Space toggle · Ctrl+A all · Ctrl+X none · Enter start checks · Esc cancel" : "Tab summary/packages · Space toggle · A all/none · Enter publish · Esc cancel")}`,
      query: null, size: "lg", layout: "rows", preview: "none", items, selected,
      term: () => ({ head: [pane() === "summary" ? "Preflight summary" : "Packages", message() || (config.checks ? "Space toggle · Ctrl+A all · Ctrl+X none · Enter start checks · Esc cancel" : "Tab summary/packages · Space toggle · A all/none · Enter publish · Esc cancel")], maxRows: Math.max(4, ui.size().rows - 18), rows: Object.fromEntries(items().map(item => [item.id, item.label])) }),
      actions: [{ id: "confirm", label: config.checks ? "Start checks" : "Publish selected", keys: ["enter"], primary: true }, { id: "cancel", label: "Cancel", keys: ["esc"] }],
      onSelect: (id: string) => { selected.set(id); positions[pane() as keyof typeof positions] = id; },
      onActivate: confirm,
      onAction: (action: string) => action === "confirm" ? confirm() : done(undefined),
      onKey: (key: Parameters<typeof widgetKeyMatches>[0]) => {
        if (key.kind === "release") return true;
        if (key.id === "escape" || key.id === "ctrl+c") { done(undefined); return true; }
        if (key.id === "enter") { confirm(); return true; }
        if (key.id === "space") { toggle(); return true; }
        if (!config.checks && ["tab", "shift+tab"].includes(key.id)) {
          pane.set(pane() === "packages" ? "summary" : "packages"); selected.set(positions[pane() as keyof typeof positions]); return true;
        }
        if (config.checks && ["ctrl+a", "ctrl+x"].includes(key.id)) {
          enabled.set(new Set(key.id === "ctrl+a" ? config.targets.map((_, i) => i) : [])); return true;
        }
        if (!config.checks && ["a", "shift+a"].includes(key.id.toLowerCase())) {
          enabled.set(new Set(enabled().size === config.targets.length ? [] : config.targets.map((_, i) => i))); message.set(""); return true;
        }
        if (key.id === "home" || key.id === "end") {
          selected.set(key.id === "home" ? "0" : String(Math.max(0, items().length - 1))); return true;
        }
        return !navigation(key);
      },
      onPaste: () => true,
    });
  }, { signal: owned });
  owned.throwIfAborted();
  return answer;
}

/** Focused output consumes typing and paste; hiding restores the composer. */
export function openOutput(ctx: ExtensionCommandContext, owned: AbortSignal, snapshot: () => ReleaseOutputSnapshot,
  options: { onAbort(): void; onHidden(): void; onError(message: string): void }): ReleaseOutputWindow {
  let finish: (() => void) | undefined;
  let render: (() => void) | undefined;
  let panel: AbortController | undefined;
  let closed = false;
  let visible = false;
  const selected = signal("0");
  const data = signal(snapshot());
  let follow = true;
  const hide = (notify = true) => {
    visible = false; finish?.(); finish = undefined; panel?.abort(); panel = undefined;
    if (notify) options.onHidden();
  };
  const refresh = () => {
    const next = snapshot(); data.set(next);
    if (follow) selected.set(String(next.focusLine ?? Math.max(0, next.lines.length - 1)));
    render?.();
  };
  const show = () => {
    if (closed || visible || owned.aborted) return;
    visible = true; panel = new AbortController();
    const signal = AbortSignal.any([owned, panel.signal]);
    void ctx.ui.custom<void>((ui, _theme, _keys, done) => {
      signal.throwIfAborted(); finish = () => done(); render = () => ui.requestRender(); refresh();
      return jsx("picker", {
        title: () => data().title,
        subtitle: () => `${follow ? "following" : "paused"} · ↑↓ PgUp/PgDn scroll · Home/End · Esc/Ctrl+O hide · Ctrl+C abort`,
        query: null, size: "lg", layout: "rows", preview: "none", selected,
        items: () => data().lines.map((line, i) => ({ id: String(i), label: line || " " })),
        term: () => ({ head: [...(data().footer ?? []), `${follow ? "following" : "paused"} · ↑↓ PgUp/PgDn Home/End scroll · Esc/Ctrl+O hide · Ctrl+C abort`], maxRows: Math.max(4, ui.size().rows - 16), rows: Object.fromEntries(data().lines.map((line, i) => [String(i), line || " "])) }),
        onSelect: (id: string) => selected.set(id),
        onActivate: () => {},
        onKey: (key: Parameters<typeof widgetKeyMatches>[0]) => {
          if (key.kind === "release") return true;
          if (["escape", "q", "ctrl+o"].includes(key.id)) { hide(); return true; }
          if (key.id === "ctrl+c") { options.onAbort(); return true; }
          if (key.id === "home") { follow = false; selected.set("0"); return true; }
          if (key.id === "end") { follow = true; refresh(); return true; }
          if (navigation(key)) { follow = false; return false; }
          return true;
        },
        onPaste: () => true,
      });
    }, { signal }).catch((error: unknown) => { if (!signal.aborted) options.onError(String(error)); });
  };
  show();
  return {
    refresh,
    toggle: () => visible ? hide() : show(),
    close: () => { if (closed) return; closed = true; hide(false); },
  };
}
