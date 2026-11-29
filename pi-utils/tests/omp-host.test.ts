import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { widgetFor } from "@oh-my-pi/pi-tui/term/widgets";
import { setWidgetKeymap } from "@oh-my-pi/pi-tui/term/keymap";
import { createTuiSetupOptionSelector } from "../src/omp/tui-setup-option-selector.mjs";
import { createTuiResourceSelector, selectTuiResources } from "../src/omp/tui-resource-selector.mjs";
import { createTuiModelProfileSelector } from "../src/omp/tui-model-profile-selector.mjs";
import { registerScopedResourceCommand } from "../src/omp/scoped-resource-command.mjs";
import { readResourceDefaults } from "../src/resource-management.mjs";
import { sha256Text, textToolResult, getAgentDir } from "../index.ts";

// Run inside the installed OMP host so bundled imports, nodes and native widgets are real.
export default function testExtension(pi) {
  pi.on("session_start", async (_event, ctx) => {
    const results = [];
    try {
      function key(node, id, text) {
        const event = { id, text, raw: "", kind: "press" };
        if (node.handlers.onKey?.(event)) return;
        widgetFor(node)?.key?.(node, event, {
          keypath: "test",
          pageRows: 10,
          state() { throw new Error("unexpected picker visual state"); },
          focus() {},
          emit(event) {
            if (event.type === "select") node.handlers.onSelect?.(event.item, event);
            else if (event.type === "activate") node.handlers.onActivate?.(event.item, event);
            else if (event.type === "action") node.handlers.onAction?.(event.act, event);
          },
        });
      }
      const theme = { fg: (_color, value) => value, bold: (value) => value };
      const setup = [];
      const menu = createTuiSetupOptionSelector({ title: "Tools setup", options: ["Session only", "Global default"] }, theme, {
        onSelect: (value) => setup.push(value), onBack: () => setup.push(undefined), onExit: () => setup.push(null),
      });
      assert.equal(menu.kind, "picker");
      key(menu, "down"); key(menu, "enter"); key(menu, "escape"); key(menu, "ctrl+c");
      assert.deepEqual(setup, ["Global default", undefined, null]);
      setWidgetKeymap({ "select.down": ["ctrl+n"], "select.confirm": ["ctrl+j"] });
      key(menu, "ctrl+n"); key(menu, "ctrl+j");
      assert.equal(setup.at(-1), "Session only");
      setWidgetKeymap();
      results.push("setup selection, Back/Close and host key remaps");

      const saved = [];
      let backed = 0, closed = 0;
      const config = {
        title: "Tools Configuration", subtitle: "Save explicitly", resources: ["read", "write", "bash", "read"],
        enabledResourceNames: ["read", "unavailable"],
        resourcePresentation: [
          { name: "read", discovery: "OMP built-in", description: "Read a fixture" },
          { name: "write", discovery: "local", description: "Write a fixture" },
          { name: "bash", discovery: "auto", description: "Shell commands" },
        ],
      };
      const resources = createTuiResourceSelector(config, theme, {
        onSave: (names) => saved.push(names), onCancel: () => backed++, onExit: () => closed++,
      });
      key(resources, "down"); key(resources, "enter");
      assert.equal(saved.length, 0, "toggling cannot save implicitly");
      assert.match(resources.props().subtitle, /2\/3 enabled \(unsaved\)/);
      assert.match(resources.props().term.head[0], /2\/3 enabled \(unsaved\)/);
      assert.equal(resources.props().term.rows.write.at(-1).t, "enabled");
      assert.match(resources.props().term.head[1], /Name.*Discovery.*Status/);
      key(resources, "escape"); key(resources, "ctrl+c");
      assert.equal(backed, 1); assert.equal(closed, 1); assert.equal(saved.length, 0);
      key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), ["read", "write"]);
      for (const char of "write") key(resources, char, char);
      assert.deepEqual(resources.props().items.map((item) => item.id), ["write"]);
      key(resources, "ctrl+x"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), ["read"]);
      key(resources, "ctrl+a"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), ["read", "write"]);
      key(resources, "ctrl+u");
      resources.handlers.onPaste({ text: "disabled", raw: "" });
      assert.deepEqual(resources.props().items.map((item) => item.id), ["bash", "read", "write"]);
      assert.match(resources.props().subtitle, /Sort only by Status; bulk actions affect all rows/);
      key(resources, "ctrl+a"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), ["read", "write", "bash"]);
      key(resources, "ctrl+x"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), []);
      key(resources, "ctrl+u");
      resources.handlers.onPaste({ text: "auto", raw: "" });
      assert.deepEqual(resources.props().items.map((item) => item.id), ["bash", "read", "write"]);
      key(resources, "ctrl+u");
      resources.handlers.onPaste({ text: "OMP built-in", raw: "" });
      assert.deepEqual(resources.props().items.map((item) => item.id), ["read", "write", "bash"]);
      assert.match(resources.props().subtitle, /Sort only by Discovery/);
      key(resources, "ctrl+a"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), ["read", "write", "bash"]);
      key(resources, "ctrl+x"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), []);
      key(resources, "ctrl+u");
      resources.handlers.onPaste({ text: "no-such-resource", raw: "" });
      assert.equal(resources.props().items.length, 0);
      key(resources, "enter"); key(resources, "ctrl+s"); assert.deepEqual(saved.pop(), []);
      results.push("resource toggles, explicit save, cancel, fuzzy search, paste, sort and bulk scope");

      const modelA = { provider: "fixture", id: "one", name: "First model" };
      const modelB = { provider: "fixture", id: "two", name: "Second model" };
      const picks = [];
      const models = createTuiModelProfileSelector({
        title: "Model profile", models: [modelA, modelB, modelB, {}], activeModelKey: "fixture\0two",
        configuredModelKeys: ["fixture\0one"],
      }, theme, { onSelect: (model) => picks.push(model), onCancel() {}, onExit() {} });
      assert.equal(models.props().items.length, 2);
      key(models, "enter"); assert.equal(picks.pop(), modelB);
      for (const char of "First") key(models, char, char);
      key(models, "enter"); assert.equal(picks.pop(), modelA);
      results.push("model identity, deduplication, active selection and search");

      // Exercise the exported async contract against a real native node, not a synthetic result.
      const selection = await selectTuiResources({ ui: { custom: (factory) => new Promise((done) => {
        const node = factory({}, theme, {}, done); key(node, "ctrl+x"); key(node, "ctrl+s");
      }) } }, config);
      assert.deepEqual(selection, []);
      let command;
      const entries = [];
      registerScopedResourceCommand({ registerCommand: (_name, value) => { command = value; }, appendEntry: (...args) => entries.push(args) }, {
        commandName: "fixture-tools", resourceType: "tools", resourceLabel: "Tools", selectionKey: "enabledTools", customType: "fixture-tools",
        getVisibleNames: () => ["read", "write"], getRuntimeNames: () => ["read"], getEnabledNames: () => ["read", "late-tool"], recompute() {},
      });
      let screen = 0;
      await command.handler("", { ...ctx, mode: "tui", ui: { notify() {}, custom: (factory) => new Promise((done) => {
        const node = factory({}, theme, {}, done);
        if (screen++ < 2) key(node, "enter");
        else { key(node, "ctrl+x"); key(node, "ctrl+s"); }
      }) } });
      assert.deepEqual(entries, [["fixture-tools", { version: 2, mode: "explicit", enabledTools: ["late-tool"] }]]);
      // Global writes use the actual locking/persistence boundary in the isolated home.
      screen = 0;
      await command.handler("", { ...ctx, mode: "tui", ui: { notify() {}, custom: (factory) => new Promise((done) => {
        const node = factory({}, theme, {}, done);
        if (screen === 0) { key(node, "down"); key(node, "enter"); }
        else if (screen === 1) key(node, "enter");
        else { key(node, "ctrl+x"); key(node, "ctrl+a"); key(node, "ctrl+s"); }
        screen++;
      }) } });
      assert.deepEqual((await readResourceDefaults()).tools.enabledTools, ["read", "write"]);
      results.push("scoped command session preservation and locked global persistence");
      assert.equal(sha256Text("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
      assert.equal(textToolResult("fixture").content[0].text, "fixture");
      assert.equal(getAgentDir(), process.env.PI_CODING_AGENT_DIR);
      results.push("root exports and host-configured agent path");
      writeFileSync(process.env.OMP_UTILS_TEST_RESULT, JSON.stringify({ ok: true, results }, null, 2));
    } catch (error) {
      writeFileSync(process.env.OMP_UTILS_TEST_RESULT, JSON.stringify({ ok: false, results, error: String(error), stack: error.stack }, null, 2));
    } finally {
      setWidgetKeymap();
      ctx.shutdown();
    }
  });
}
