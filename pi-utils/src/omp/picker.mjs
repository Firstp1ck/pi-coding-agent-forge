import { jsx, read, signal } from "@oh-my-pi/pi-tui";
import { widgetKeyMatches } from "@oh-my-pi/pi-tui/term/keymap";
import { fieldWidget } from "@oh-my-pi/pi-tui/term/widgets/editor";

// Keep keyboard editing in OMP's field widget, including Unicode, paste and user key remaps.
// The picker owns focus, so its search field receives only keys the picker did not use.
export function createOmpPicker(config, callbacks) {
  const query = signal("");
  const cursor = signal(0);
  const history = [];
  const field = jsx("input", { text: query, cursor, sendable: false });
  const state = new Map();
  const context = {
    keypath: "",
    pageRows: 10,
    focus() {},
    state(name, init) {
      if (!state.has(name)) state.set(name, signal(init()));
      return state.get(name);
    },
    emit(event) {
      if (event.type === "undo") {
        const previous = history.pop();
        if (!previous) return;
        query.set(previous.text);
        cursor.set(previous.cursor);
        callbacks.onQuery?.(previous.text);
      } else if (event.type === "edit" && event.len === query().length) {
        const text = query().slice(0, event.from) + event.text + query().slice(event.to);
        if (text !== query()) {
          history.push({ text: query(), cursor: cursor() });
          if (history.length > 100) history.shift();
        }
        query.set(text);
        cursor.set(event.cursor);
        callbacks.onQuery?.(text);
      }
    },
  };
  return jsx("picker", {
    title: config.title,
    subtitle: config.subtitle,
    noun: config.noun ?? "options",
    size: "md",
    layout: "rows",
    preview: "none",
    query: config.search ? query : null,
    cursor,
    items: config.items,
    selected: config.selected,
    columns: config.columns,
    empty: config.empty ?? "No matching options",
    actions: config.actions,
    term: () => ({ maxRows: 10, head: config.subtitle ? [read(config.subtitle)] : [], ...read(config.term) }),
    onSelect: callbacks.onSelect,
    onActivate: callbacks.onActivate,
    onAction: callbacks.onAction,
    onKey(key) {
      if (key.kind === "release") return false;
      // Escape is Back; Ctrl+C is Close even when the host maps both to select.cancel.
      if (key.id === "ctrl+c") { callbacks.onExit(); return true; }
      if (key.id === "escape" || widgetKeyMatches(key, "select.cancel")) { callbacks.onBack(); return true; }
      if (callbacks.onKey?.(key)) return true;
      if (!config.search) return false;
      for (const action of ["select.up", "select.down", "select.pageUp", "select.pageDown", "select.confirm"]) {
        if (widgetKeyMatches(key, action)) return false;
      }
      return fieldWidget.key(field, key, context);
    },
    onPaste(paste) {
      return config.search ? fieldWidget.paste(field, paste, context) : false;
    },
  });
}

export const backAndCloseActions = [
  { id: "back", label: "Back", keys: ["esc"] },
  { id: "close", label: "Close", keys: ["ctrl", "c"] },
];
