import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const dataModule = (text) => "data:text/javascript," + encodeURIComponent(text);
registerHooks({ resolve(name, context, next) {
  if (name === "@oh-my-pi/pi-coding-agent") return { shortCircuit: true, url: dataModule("export const getActiveSkills = () => [];") };
  // Actual corpus/tool behavior is covered by the installed-host suites.
  if (name === "@firstpick/pi-utils") return { shortCircuit: true, url: dataModule(`
    export const createLocalWikiEngine = () => ({ available: async () => false });
    export const runCommand = () => { throw new Error("Unexpected setup call"); };
    export const pathExists = runCommand, jsonToolResult = runCommand;
  `) };
  return next(name, context);
} });
const { default: extension } = await import("../omp.ts");

for (const mode of ["print", "json", "tui", "rpc"]) test(`${mode} exposes missing-corpus setup guidance on its native channel`, async () => {
  let hook;
  extension({ on: (_name, handler) => { hook = handler; }, registerTool() {}, registerCommand() {} });
  const hasUI = mode === "tui" || mode === "rpc";
  const widgets = [];
  let aborts = 0, stderr = "";
  const write = process.stderr.write;
  process.stderr.write = (chunk) => { stderr += chunk; return true; };
  try {
    await hook({ prompt: "How do I update a NixOS flake input?", systemPrompt: ["BASE"] }, {
      mode, hasUI, abort: () => { aborts++; }, ui: { notify() {}, setWidget: (...args) => widgets.push(args) },
    });
  } finally {
    process.stderr.write = write;
  }
  assert.equal(aborts, 1);
  if (hasUI) {
    assert.equal(stderr, "");
    assert.match(widgets.at(-1)[1].join("\n"), /\/nixoswiki-local-setup/);
  } else {
    assert.match(stderr, /\/nixoswiki-local-setup/);
  }
});
