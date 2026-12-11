import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

// Exercise the real adapter and core. Replace only the native rendering leaf;
// actual native input/rendering is checked separately in host-runtime.py.
const panelModule = "data:text/javascript," + encodeURIComponent(`
  export function createOutputPanel(ui, done, input) {
    const node = { done, input, output: [], controls: [] };
    return { node, update(output, controls) { node.output = output; node.controls = controls; } };
  }`);
const hook = registerHooks({ resolve(specifier, context, next) {
  return specifier === "./omp-ui.ts" ? { url: panelModule, shortCircuit: true } : next(specifier, context);
} });
const { default: releaseAur } = await import("../omp.ts");
hook.deregister();
async function waitFor(check) {
  const deadline = Date.now() + 6000;
  while (!check()) {
    assert.ok(Date.now() < deadline, "Private native output deadline");
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
for (const scenario of ["saved log", "stale close"]) test(`native output retains ownership after ${scenario}`, async () => {
  const root = mkdtempSync(join(tmpdir(), "release-aur-output-"));
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  mkdirSync(join(root, "alpha"));writeFileSync(join(root, "alpha/PKGBUILD"), "pkgname=alpha\n");
  const script = join(root, "aur-release-workflow.sh");
  writeFileSync(script, "printf 'AUR release summary:\\nalpha: PASS fixture\\n'\n");
  const commands = new Map(), events = new Map(), views = [], notices = [];
  releaseAur({ on: (name, handler) => events.set(name, handler),
    registerCommand: (name, command) => commands.set(name, command),
    sendUserMessage() { throw Error("Unexpected model request"); } });
  const ctx = { cwd: root, hasUI: true, setTimeout, ui: {
    theme: { fg: (_color, text) => text }, setWidget() {}, setStatus() {}, setWorkingMessage() {},
    notify: text => notices.push(text), select: async (_title, options) => options[0],
    custom: (factory, { signal }) => new Promise((resolve, reject) => {
      const view = { closed: false };
      const done = () => { view.closed = true; resolve(); };
      signal.addEventListener("abort", () => { view.closed = true; reject(signal.reason); }, { once: true });
      view.node = factory({ requestRender() {} }, {}, {}, done);views.push(view);
    }),
  } };
  const command = args => commands.get("release-aur").handler(args, ctx);
  try {
    if (scenario === "saved log") {
      await command("plan alpha --no-agent-review");
      await waitFor(() => notices.some(text => text.includes("plan completed")));
    }
    const ready = join(root, "ready");
    writeFileSync(script, `trap '' INT TERM\nprintf ready > '${ready}'\nwhile true; do sleep 1; done\n`);
    await command("plan alpha --no-agent-review");await waitFor(() => existsSync(ready));
    const oldRunning = views.at(-1);oldRunning.node.done();
    if (scenario === "saved log") {
      const count = views.length;await command("logs");await waitFor(() => views.length > count);
      views.at(-1).node.input("\x1b");
    }
    const count = views.length;await command("toggle");await waitFor(() => views.length > count);
    const current = views.at(-1);
    assert.ok(!current.closed);
    oldRunning.node.done();
    assert.ok(!current.closed, "closing an earlier mount cannot close the reopened running view");
    await command("logs close");await new Promise(resolve => setTimeout(resolve, 30));
    assert.ok(!current.closed, "unsubscribing an older saved log cannot close running output");
    await command("abort");await waitFor(() => notices.some(text => text.includes("release-aur aborted")));
  } finally {
    await events.get("session_shutdown")();
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = prevUserProfile;
    rmSync(root, { recursive: true, force: true });
  }
});
