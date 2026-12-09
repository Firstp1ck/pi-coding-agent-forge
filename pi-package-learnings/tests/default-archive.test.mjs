import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// Unconfigured hosts must fall back to a home-relative archive. HOME is replaced before the
// package loads so no test can reach the real archive, environment file or link.
const home = mkdtempSync(path.join(os.tmpdir(), "learnings-default-home-"));
process.env.HOME = home;
delete process.env.LEARNINGS_DIR;
delete process.env.LEARNINGS_ENV;
const subject = pathToFileURL((process.env.LEARNINGS_PACKAGE || path.resolve(import.meta.dirname, "..")) + path.sep);
const { registerLearnings } = await import(new URL("core.ts", subject));
const agentDir = path.join(home, ".pi", "agent");
const stable = path.join(agentDir, "LEARNINGS");

function fixture(configure) {
  const tools = new Map(), commands = new Map(), notices = [];
  const api = { on: () => undefined, registerTool: (t) => tools.set(t.name, t), registerCommand: (n, c) => commands.set(n, c) };
  registerLearnings(api, configure);
  return { tools, commands, notices, ctx: { hasUI: true, ui: { notify: (...n) => notices.push(n) } } };
}

function resetHome() {
  rmSync(path.join(home, ".pi"), { recursive: true, force: true });
}

test("check on an unconfigured host reports the home-relative default without creating it", async () => {
  resetHome();
  const f = fixture(async () => undefined);
  await f.commands.get("learnings-setup").handler("--check", f.ctx);
  const report = f.notices.at(-1)[0];
  assert.match(report, new RegExp(`^Archive: ${stable}$`, "m"));
  assert.match(report, /^MISSING INDEX\.md$/m);
  assert.equal(report.includes("/mnt/SSD_NVME/LEARNINGS"), false);
  assert.equal(existsSync(path.join(home, ".pi")), false);
});

test("setup offers the default and creates nothing when cancelled", async () => {
  resetHome();
  let offered;
  const f = fixture(async (_ctx, initial) => { offered = initial; return undefined; });
  await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
  assert.equal(offered.targetDir, stable);
  assert.equal(offered.stableSymlink, stable);
  assert.match(f.notices.at(-1)[0], /cancelled/);
  assert.equal(existsSync(path.join(home, ".pi")), false);
});

test("applying the default creates a real archive at the link path instead of a self-link", async () => {
  resetHome();
  const f = fixture(async (_ctx, initial) => ({ ...initial, useTimer: false, generateSummary: false }));
  await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
  const stat = lstatSync(stable);
  assert.equal(stat.isDirectory() && !stat.isSymbolicLink(), true);
  for (const entry of ["archive", "logs", "README.md", "sync-learnings.py"]) assert.equal(existsSync(path.join(stable, entry)), true, entry);
  assert.equal(readFileSync(path.join(agentDir, "learnings.env"), "utf8"), `LEARNINGS_DIR=${stable}\n`);
  assert.deepEqual(readdirSync(agentDir).filter((name) => name.includes(".bak")), []);
  assert.match(f.notices.at(-1)[0], /no link needed/);
});

test("an existing link without an env file is what check and setup use", async () => {
  resetHome();
  const target = path.join(home, "elsewhere", "LEARNINGS");
  mkdirSync(target, { recursive: true });
  mkdirSync(agentDir, { recursive: true });
  symlinkSync(target, stable);
  let offered;
  const f = fixture(async (_ctx, initial) => { offered = initial; return undefined; });
  await f.commands.get("learnings-setup").handler("--check", f.ctx);
  assert.match(f.notices.at(-1)[0], new RegExp(`^Archive: ${target}$`, "m"));
  await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
  assert.equal(offered.targetDir, target);
});
