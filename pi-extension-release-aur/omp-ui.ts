import { jsx, signal } from "@oh-my-pi/pi-tui";
import { widgetKeyMatches } from "@oh-my-pi/pi-tui/term/keymap";

/** Focused native output; keys and paste never reach the composer behind it. */
export function createOutputPanel(ui: any, done: () => void, input: (data: string) => unknown) {
  const lines = signal<string[]>([]);
  const footer = signal<string[]>([]);
  const selected = signal("0");
  const node = jsx("picker", {
    title: "release-aur output / saved log",
    subtitle: () => footer().join(" · "),
    size: "lg", layout: "rows", preview: "none", query: null,
    items: () => lines().map((line, index) => ({ id: String(index), label: line || " " })),
    selected,
    term: () => ({ head: footer(), maxRows: Math.max(5, Math.min(28, ui.size().rows - 16)),
      rows: Object.fromEntries(lines().map((line, index) => [String(index), line || " "])) }),
    actions: [
      { id: "toggle", label: "Expand / collapse", keys: ["ctrl", "o"] },
      { id: "abort", label: "Abort", keys: ["ctrl", "c"] },
      { id: "close", label: "Close view", keys: ["esc"] },
    ],
    onSelect: (id: string) => selected.set(id),
    onAction: (action: string) => {
      if (action === "toggle") input("\x0f");
      else if (action === "abort") input("\x03");
      else { input("\x1b"); done(); }
    },
    onKey: (key: Parameters<typeof widgetKeyMatches>[0]) => {
      if (key.kind === "release") return true;
      if (key.id === "ctrl+o") { input("\x0f"); return true; }
      if (key.id === "ctrl+c") { input("\x03"); return true; }
      if (["escape", "q"].includes(key.id)) { input("\x1b"); done(); return true; }
      // Native picker handles navigation, including PageUp/PageDown. Everything
      // else stays in this view instead of editing/submitting the core input.
      return !["home", "end"].includes(key.id) && !(["select.up", "select.down", "select.pageUp", "select.pageDown"] as const).some((action) => widgetKeyMatches(key, action));
    },
    onPaste: () => true,
  });
  return { node, update(output: string[], controls: string[]) {
    lines.set(output); footer.set(controls);
    if (Number(selected()) >= output.length) selected.set(String(Math.max(0, output.length - 1)));
    ui.requestRender();
  } };
}
