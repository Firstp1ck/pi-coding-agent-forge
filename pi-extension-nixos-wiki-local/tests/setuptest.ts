import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mock } from "bun:test";

const docs = await fs.mkdtemp(path.join(os.tmpdir(), "nixos-setup-"));
process.env.NIXOSWIKI_DOCS_PATH = docs;
const actual = await import("@firstpick/pi-utils");
const calls: Array<{ command: string; args: string[]; options: { cwd: string; timeoutMs: number } }> = [];
mock.module("@firstpick/pi-utils", () => ({
  ...actual,
  runCommand: async (command: string, args: string[], options: { cwd: string; timeoutMs: number }) => {
    calls.push({ command, args, options });
    return { ok: false, stdout: "", stderr: "", error: "Command timed out", timedOut: true };
  },
}));
const { default: extension } = await import("../index.ts");
const commands = new Map<string, any>();
extension({ on() {}, registerTool() {}, registerCommand(name: string, command: unknown) { commands.set(name, command); } } as any);
const notifications: string[] = [];
const widgets: Array<string[] | undefined> = [];
const ctx = { ui: { notify(message: string) { notifications.push(message); }, setWidget(_key: string, lines: string[] | undefined) { widgets.push(lines); } } };
const setup = commands.get("nixoswiki-local-setup");
await setup.handler("", ctx);
assert.equal(calls.length, 3);
for (const [index, repo] of ["nixpkgs", "nix.dev", "nix"].entries()) {
  assert.deepEqual(calls[index], {
    command: "git",
    args: ["clone", "--filter=blob:none", "--depth=1", "--sparse", "--no-checkout", `https://github.com/NixOS/${repo}.git`, path.join(docs, repo)],
    options: { cwd: docs, timeoutMs: 300000 },
  });
}
assert(notifications.some((line) => line.includes("nixpkgs: clone failed: Command timed out")));
assert.equal(widgets.at(-1), undefined);

calls.length = 0;
for (const repo of ["nixpkgs", "nix.dev", "nix"]) await fs.mkdir(path.join(docs, repo));
const sentinel = path.join(docs, "nixpkgs", "private-sentinel");
await fs.writeFile(sentinel, "preserve existing non-Git files");
await setup.handler("", ctx);
assert.equal(calls.length, 0);
assert.equal(await fs.readFile(sentinel, "utf8"), "preserve existing non-Git files");
assert(notifications.some((line) => line.includes("path exists but is not a Git checkout")));

for (const repo of ["nixpkgs", "nix.dev", "nix"]) await fs.mkdir(path.join(docs, repo, ".git"));
await setup.handler("", ctx);
assert.equal(calls.length, 3);
for (const call of calls) {
  assert.deepEqual(call.args, ["pull", "--ff-only"]);
  assert.equal(call.options.timeoutMs, 300000);
}
assert(notifications.some((line) => line.includes("update failed: Command timed out")));
assert.equal(widgets.at(-1), undefined);
await fs.rm(docs, { recursive: true });
console.log("setup argument, timeout-result and non-Git safety tests passed; subprocess boundary injected");
