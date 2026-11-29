import { signal } from "@oh-my-pi/pi-tui";
import { backAndCloseActions, createOmpPicker } from "./picker.mjs";

export function createTuiSetupOptionSelector(config, _theme, callbacks) {
  const items = config.options.map((option) => ({ id: option, label: option }));
  const selected = signal(items[0]?.id ?? null);
  const pick = (id) => { if (items.some((item) => item.id === id)) callbacks.onSelect(id); };
  return createOmpPicker({
    title: config.title,
    items,
    selected,
    actions: [{ id: "select", label: "Select", keys: ["enter"], primary: true }, ...backAndCloseActions],
  }, {
    onSelect: (id) => selected.set(id),
    onActivate: pick,
    onBack: callbacks.onBack,
    onExit: callbacks.onExit,
    onAction: (action) => {
      if (action === "select") pick(selected());
      else if (action === "back") callbacks.onBack();
      else if (action === "close") callbacks.onExit();
    },
  });
}

export async function selectTuiSetupOption(ctx, config) {
  return ctx.ui.custom((_ui, theme, _keybindings, done) => createTuiSetupOptionSelector(config, theme, {
    onSelect: done,
    onBack: () => done(undefined),
    onExit: () => done(null),
  }));
}
