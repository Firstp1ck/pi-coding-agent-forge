import { signal } from "@oh-my-pi/pi-tui";
import { fuzzyFilter } from "@oh-my-pi/pi-coding-agent/utils/fuzzy";
import { backAndCloseActions, createOmpPicker } from "./picker.mjs";

function modelKey(model) {
  return `${model.provider}\0${model.id}`;
}

export function createTuiModelProfileSelector(config, _theme, callbacks) {
  const seen = new Set();
  const models = config.models.filter((model) => {
    if (!model?.provider || !model?.id || seen.has(modelKey(model))) return false;
    seen.add(modelKey(model));
    return true;
  });
  const configured = new Set(config.configuredModelKeys ?? []);
  const initial = models.find((model) => modelKey(model) === config.activeModelKey)
    ?? models.find((model) => configured.has(modelKey(model))) ?? models[0];
  const selected = signal(initial ? modelKey(initial) : null);
  const query = signal("");
  const visible = () => query() ? fuzzyFilter(models, query(), (model) => `${model.provider} ${model.id} ${model.name || ""}`) : models;
  const pick = (id) => {
    const model = models.find((model) => modelKey(model) === id);
    if (model) callbacks.onSelect(model);
  };
  return createOmpPicker({
    title: config.title,
    subtitle: config.subtitle,
    noun: "models",
    search: true,
    selected,
    items: () => visible().map((model) => ({
      id: modelKey(model),
      label: model.id,
      detail: `Model Name: ${model.name || model.id} · Profile: ${configured.has(modelKey(model)) ? "configured" : "inherited"}`,
      facts: { provider: model.provider },
      badges: [
        ...(modelKey(model) === config.activeModelKey ? [{ text: "active", tone: "success" }] : []),
        ...(configured.has(modelKey(model)) ? [{ text: "profile", tone: "warning" }] : []),
      ],
    })),
    term: () => ({
      rows: Object.fromEntries(visible().map((model) => [modelKey(model), [
        { t: `${model.id} [${model.provider}]` },
        ...(modelKey(model) === config.activeModelKey ? [{ s: "success", t: " [active]" }] : []),
        ...(configured.has(modelKey(model)) ? [{ s: "warning", t: " [profile]" }] : []),
      ]])),
      notes: [visible().find((model) => modelKey(model) === selected())?.name ?? ""],
    }),
    columns: [{ id: "provider", label: "Provider" }],
    empty: "No matching models",
    actions: [{ id: "select", label: "Select", keys: ["enter"], primary: true }, ...backAndCloseActions],
  }, {
    onSelect: (id) => selected.set(id),
    onActivate: pick,
    onBack: callbacks.onCancel,
    onExit: callbacks.onExit ?? callbacks.onCancel,
    onQuery: (text) => {
      query.set(text);
      if (!visible().some((model) => modelKey(model) === selected())) selected.set(visible()[0] ? modelKey(visible()[0]) : null);
    },
    onAction: (action) => {
      if (action === "select") pick(selected());
      else if (action === "back") callbacks.onCancel();
      else if (action === "close") (callbacks.onExit ?? callbacks.onCancel)();
    },
  });
}

export async function selectTuiModelProfile(ctx, config) {
  return ctx.ui.custom((_ui, theme, _keybindings, done) => createTuiModelProfileSelector(config, theme, {
    onSelect: done,
    onCancel: () => done(undefined),
    onExit: () => done(null),
  }));
}
