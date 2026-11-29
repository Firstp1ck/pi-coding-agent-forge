import { signal } from "@oh-my-pi/pi-tui";
import { padTo, truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { fuzzyFilter } from "@oh-my-pi/pi-coding-agent/utils/fuzzy";
import { filterResources, getSortPreference } from "../resource-selector-search.mjs";
import { backAndCloseActions, createOmpPicker } from "./picker.mjs";

export function createTuiResourceSelector(config, _theme, callbacks) {
  const resources = [...new Set(config.resources)];
  const presentation = new Map((config.resourcePresentation ?? []).map((item) => [item.name, item]));
  const enabled = signal(new Set(config.enabledResourceNames.filter((name) => resources.includes(name))));
  const query = signal("");
  const dirty = signal(false);
  const preference = () => getSortPreference(query(), enabled(), (name) => presentation.get(name)?.discovery ?? "", "omp built-in");
  const names = () => filterResources(resources, presentation, query(), preference(), fuzzyFilter);
  const selected = signal(resources[0] ?? null);
  const refresh = (name = selected()) => selected.set(names().includes(name) ? name : (names()[0] ?? null));
  const toggle = (name) => {
    if (!resources.includes(name)) return;
    const index = names().indexOf(name);
    const next = new Set(enabled());
    if (next.has(name)) next.delete(name);
    else next.add(name);
    enabled.set(next);
    dirty.set(true);
    const preferred = preference();
    if (preferred?.column === "Status" && !preferred.matches(name)) {
      const matches = names().filter(preferred.matches);
      refresh(matches[Math.min(index, matches.length - 1)] ?? name);
    } else refresh(name);
  };
  const bulk = (value) => {
    const next = new Set(enabled());
    for (const name of query() ? names() : resources) {
      if (value) next.add(name);
      else next.delete(name);
    }
    enabled.set(next);
    dirty.set(true);
    refresh();
  };
  const nameWidth = Math.max(4, ...resources.map((name) => visibleWidth(presentation.get(name)?.label ?? name)));
  const discoveryWidth = Math.max(9, ...resources.map((name) => visibleWidth(presentation.get(name)?.discovery ?? "")));
  const save = () => callbacks.onSave(resources.filter((name) => enabled().has(name)));
  const subtitle = () => [config.subtitle, `${enabled().size}/${resources.length} enabled${dirty() ? " (unsaved)" : ""}`,
    preference() ? `Sort only by ${preference().column}; bulk actions affect all rows` : ""].filter(Boolean).join("\n");
  return createOmpPicker({
    title: config.title,
    subtitle,
    noun: "resources",
    search: true,
    selected,
    items: () => names().map((name) => ({
      id: name,
      label: presentation.get(name)?.label ?? name,
      detail: presentation.get(name)?.description,
      facts: { discovery: presentation.get(name)?.discovery ?? "", status: enabled().has(name) ? "enabled" : "disabled" },
    })),
    term: () => ({
      head: [subtitle(), `${padTo("Name", nameWidth)}  ${padTo("Discovery", discoveryWidth)}  Status`],
      rows: Object.fromEntries(names().map((name) => [name, [
        { t: `${padTo(presentation.get(name)?.label ?? name, nameWidth)}  ${padTo(presentation.get(name)?.discovery ?? "", discoveryWidth)}  ` },
        { s: enabled().has(name) ? "success" : "dim", t: enabled().has(name) ? "enabled" : "disabled" },
      ]])),
      // Built-in tool descriptions can contain entire instruction documents.
      notes: [truncate((presentation.get(selected())?.description ?? "").replace(/\s+/g, " "), 240)],
    }),
    columns: [{ id: "discovery", label: "Discovery" }, { id: "status", label: "Status" }],
    empty: "No matching resources",
    actions: [
      { id: "toggle", label: "Toggle", keys: ["enter"] },
      { id: "save", label: "Save", keys: ["ctrl", "s"], primary: true },
      { id: "enable", label: "Enable all", keys: ["ctrl", "a"] },
      { id: "disable", label: "Disable all", keys: ["ctrl", "x"] },
      ...backAndCloseActions,
    ],
  }, {
    onSelect: (name) => selected.set(name),
    onActivate: toggle,
    onBack: callbacks.onCancel,
    onExit: callbacks.onExit ?? callbacks.onCancel,
    onQuery: (text) => { query.set(text); refresh(); },
    onKey: (key) => {
      if (key.id === "ctrl+s") save();
      else if (key.id === "ctrl+a") bulk(true);
      else if (key.id === "ctrl+x") bulk(false);
      else return false;
      return true;
    },
    onAction: (action) => {
      if (action === "toggle") toggle(selected());
      else if (action === "save") save();
      else if (action === "enable") bulk(true);
      else if (action === "disable") bulk(false);
      else if (action === "back") callbacks.onCancel();
      else if (action === "close") (callbacks.onExit ?? callbacks.onCancel)();
    },
  });
}

export async function selectTuiResources(ctx, config) {
  return ctx.ui.custom((_ui, theme, _keybindings, done) => createTuiResourceSelector(config, theme, {
    onSave: done,
    onCancel: () => done(undefined),
    onExit: () => done(null),
  }));
}
