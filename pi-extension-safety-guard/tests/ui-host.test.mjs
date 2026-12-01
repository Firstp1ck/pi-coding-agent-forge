import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createRowsUiHost, isOmpUiHost, loadUiHost, resetUiHostForTests, setUiHostForTests, visibleWidth, wrapAnsi } from "../src/ui-host.ts";
import { showBashPrompt } from "../src/bash-dialog.ts";
import { buildBashPrompt } from "../src/bash-prompt.ts";
import { decodeTerminalKey } from "../src/terminal-keys.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("published sources do not statically import upstream pi-tui", async () => {
  const files = ["index.ts", "src/bash-dialog.ts", "src/ui-host.ts", "src/terminal-keys.ts", "src/auto-review.ts"];
  for (const file of files) {
    const source = await readFile(join(root, file), "utf8");
    assert.doesNotMatch(source, /from\s+["']@earendil-works\/pi-tui["']/);
    assert.doesNotMatch(source, /import\(\s*["']@earendil-works\/pi-tui["']\s*\)/);
  }
});

test("rows host cycles settings and selects bash choices without pi-tui", async () => {
  const host = createRowsUiHost();
  const items = [{ id: "enabled", label: "Guard", currentValue: "on", values: ["on", "off"] }];
  let saved = false;
  let changed = "";
  const overlay = host.createSettingsOverlay({
    theme: { fg: (_tone, text) => text, bold: (text) => text },
    items,
    title: "Safety guard setup",
    footer: "Ctrl+S save",
    onChange: (id, value) => { changed = `${id}:${value}`; },
    onCancel: () => { },
    onSave: () => { saved = true; },
  });
  overlay.handleInput(" ");
  assert.equal(items[0].currentValue, "off");
  assert.equal(changed, "enabled:off");
  overlay.handleInput("\x13");
  assert.equal(saved, true);
  assert.ok(overlay.render(40).join("\n").includes("Guard"));

  setUiHostForTests(host);
  try {
    const prompt = buildBashPrompt("rm -rf example", [{ text: "rm -rf example", risks: ["rm -rf"], approved: false }]);
    const choice = await showBashPrompt({
      mode: "tui",
      ui: {
        select: () => assert.fail("rows host should use custom"),
        custom: (factory) => new Promise((resolve) => {
          const component = factory({ size: () => ({ columns: 80, rows: 24 }), requestRender() { } }, {
            fg: (_tone, text) => text,
            bold: (text) => text,
          }, undefined, resolve);
          component.render(80);
          component.handleInput("\x1b[B");
          component.handleInput("\r");
        }),
      },
    }, prompt);
    assert.equal(choice, [...prompt.choices.keys()][0]);
  } finally {
    resetUiHostForTests();
  }
});
test("omp composer selects rows without importing pi-tui", async () => {
  resetUiHostForTests();
  let imported = false;
  const host = await loadUiHost({ ui: { composer: {} } }, {
    importPiTui: async () => {
      imported = true;
      throw new Error("pi-tui import must not run on omp");
    },
  });
  assert.equal(host.kind, "omp");
  assert.equal(imported, false);
  assert.equal(isOmpUiHost({ ui: { select() { } } }), false);
});

test("pi-tui peer loads the component host when installed", async () => {
  resetUiHostForTests();
  const host = await loadUiHost();
  assert.equal(host.kind, "pi");
});

test("terminal width and wrapping treat emoji like the host", () => {
  const sample = 'echo "🚀🚀🚀🚀🚀🚀🚀🚀🚀🚀" && rm -rf /important';
  assert.ok(visibleWidth(sample) >= 48);
  assert.ok(wrapAnsi(sample, 40).length > 1);
});

test("decodeTerminalKey understands CSI-u and application arrows", () => {
  assert.equal(decodeTerminalKey("\x1b[115;5u"), "ctrl+s");
  assert.equal(decodeTerminalKey("\x1b[13u"), "enter");
  assert.equal(decodeTerminalKey("\x1bOB"), "down");
});

test("rows select honors remapped host key bindings", () => {
  const host = createRowsUiHost();
  const remapped = {
    keysFor: (action) => (action === "tui.select.down" ? ["j"] : action === "tui.select.confirm" ? ["space"] : []),
    matchesId: (id, action) => (id === "j" && action === "tui.select.down") || (id === "space" && action === "tui.select.confirm"),
  };
  let picked = "";
  const list = host.createSelectList(
    [{ value: "Block", label: "Block" }, { value: "Allow", label: "Allow" }],
    2,
    {},
    { keys: remapped },
  );
  list.onSelect = (item) => { picked = item.value; };
  list.handleInput("j");
  list.handleInput(" ");
  assert.equal(picked, "Allow");
});

test("rows approval requires the configured chord and returns the original choice", async () => {
  const bindings = {
    "tui.select.down": ["ctrl+shift+down"],
    "tui.select.confirm": ["j", "ctrl+/"],
    "tui.select.cancel": ["escape"],
  };
  const keys = {
    keysFor: (action) => bindings[action] ?? [],
    matchesId: (id, action) => (bindings[action] ?? []).includes(id),
  };
  for (const confirm of ["j", "\x1b[47;5u", "\x1b[27;5;47~"]) {
    const command = "printf review-only";
    const prompt = buildBashPrompt(command, [{ text: command, risks: ["test approval"], approved: false }]);
    const choice = await showBashPrompt({
      mode: "tui",
      ui: {
        composer: {},
        custom: (factory) => new Promise((resolve) => {
          let settled = false;
          const component = factory({ size: () => ({ rows: 24 }), requestRender() {} }, {
            fg: (_tone, text) => text,
            bold: (text) => text,
          }, keys, (value) => { settled = true; resolve(value); });
          component.render(80);
          component.handleInput("\x1b[1;6B");
          assert.ok(component.render(80).includes("→ Allow once"));
          component.handleInput("\x1bj");
          assert.equal(settled, false, "Alt+j must not match plain j");
          component.handleInput(confirm);
          assert.equal(settled, true, "the configured confirmation chord must work");
        }),
      },
    }, prompt);
    assert.equal(choice, "Allow once");
  }
});

test("rows setup uses the same modified and punctuation bindings", () => {
  const bindings = {
    "tui.select.down": ["ctrl+shift+down"],
    "tui.select.confirm": ["j", "ctrl+/"],
  };
  const items = [
    { id: "enabled", label: "Guard", currentValue: "on", values: ["on", "off"] },
    { id: "auto", label: "Auto-review", currentValue: "off", values: ["on", "off"] },
  ];
  const changes = [];
  const overlay = createRowsUiHost().createSettingsOverlay({
    theme: { fg: (_tone, text) => text, bold: (text) => text },
    items, title: "Setup", footer: "",
    keys: {
      keysFor: (action) => bindings[action] ?? [],
      matchesId: (id, action) => (bindings[action] ?? []).includes(id),
    },
    onChange: (id, value) => changes.push([id, value]),
    onSave() {}, onCancel() {},
  });
  overlay.handleInput("\x1b[1;6B");
  overlay.handleInput("\x1bj");
  assert.deepEqual(changes, []);
  overlay.handleInput("\x1b[47;5u");
  assert.deepEqual(changes, [["auto", "on"]]);
  assert.equal(items[0].currentValue, "on");
});

test("rows setup reserves value width on narrow terminals", () => {
  const host = createRowsUiHost();
  const items = [{ id: "auto", label: "Auto-review · Review matched calls", currentValue: "off", values: ["on", "off"] }];
  const overlay = host.createSettingsOverlay({
    theme: { fg: (_tone, text) => text, bold: (text) => text },
    items,
    title: "setup",
    footer: "",
    onChange: () => { },
    onCancel: () => { },
    onSave: () => { },
  });
  const row = overlay.render(45).find((line) => line.includes("Auto-review"));
  assert.ok(row?.endsWith("off"));
  items[0].currentValue = "on";
  const toggled = overlay.render(45).find((line) => line.includes("Auto-review"));
  assert.ok(toggled?.endsWith("on"));
  assert.notEqual(row, toggled);
});
