import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
const { commandJson, latestVersion, registryPlugins, runCommand, upgradeResult } =
  await import(process.env.UPGRADE_TEST_MODULE ?? "../omp-update.mjs");

const scratch = await mkdtemp(join(tmpdir(), "upgrade-unit-"));
const metadata = join(scratch, "package.json");
const warnings = [];
const notify = (message) => warnings.push(message);
const installed = join(scratch, "installed");
await mkdir(installed);
const row = (name, version = "1.0.0") => ({ name, version, path: installed });

test("host list shape, installed bytes, registry ranges and named exclusions", async () => {
  const bytes = JSON.stringify({ dependencies: {
    "@fixture/scoped": "^1.0.0", versioned: "2.0.0", tagged: "next", local: "file:../local",
    git: "github:fixture/plugin", tarball: "https://example.invalid/a.tgz", alias: "npm:other@1.0.0",
  } });
  await writeFile(metadata, bytes);
  const plugins = await registryPlugins({ npm: [row("@fixture/scoped"), row("versioned", "2.0.0"), row("tagged"),
    row("local"), row("linked"), row("git"), row("tarball"), row("alias")], marketplace: [] }, metadata, notify);
  assert.deepEqual(plugins, [{ name: "@fixture/scoped", installed: "1.0.0" }, { name: "versioned", installed: "2.0.0" },
    { name: "tagged", installed: "1.0.0" }]);
  assert.equal(await readFile(metadata, "utf8"), bytes);
  for (const name of ["local", "linked", "git", "tarball", "alias"]) assert(warnings.some((text) => text.startsWith(`Skip ${name}:`)));
  await assert.rejects(registryPlugins([], metadata, notify), /npm and marketplace arrays/);
  await assert.rejects(registryPlugins({ npm: [row("--help")], marketplace: [] }, metadata, notify), /invalid npm package identity/);
  await assert.rejects(registryPlugins({ npm: [row("versioned"), row("versioned")], marketplace: [] }, metadata, notify), /duplicate versioned/);
  assert.deepEqual(await registryPlugins({ npm: [], marketplace: [] }, "/missing", notify), []);
});

test("malformed metadata stops enumeration while an absent manifest has no registry dependencies", async () => {
  await writeFile(metadata, '{"dependencies":[]}');
  await assert.rejects(registryPlugins({ npm: [row("a")], marketplace: [] }, metadata, notify), /invalid dependencies map/);
  assert.deepEqual(await registryPlugins({ npm: [row("a")], marketplace: [] }, join(scratch, "missing"), notify), []);
});

test("latest and upgrade responses require named versions and package identity", () => {
  assert.equal(latestVersion("2.0.0-beta.1+build", "a"), "2.0.0-beta.1+build");
  for (const value of [null, {}, ["2.0.0"], "next", "2.0.0\n"]) assert.throws(() => latestVersion(value, "a"), /Look up a/);
  assert.equal(upgradeResult({ upgraded: "a", to: "2.0.0", changed: true }, "a").to, "2.0.0");
  assert.throws(() => upgradeResult({ upgraded: "b", to: "2.0.0", changed: true }, "a"), /Upgrade a/);
});

test("argument arrays preserve bytes, cwd and stdout separate from stderr", async () => {
  const argv = ["space value", "@scope/plugin@^2.0.0", "$(touch SHOULD_NOT_EXIST); echo x"];
  const result = await commandJson(scratch, process.execPath, ["-e", 'console.error("warning");console.log(JSON.stringify({args:process.argv.slice(1),cwd:process.cwd()}))', ...argv], "Fixture");
  assert.deepEqual(result, { args: argv, cwd: scratch });
});

test("missing, malformed and failed subprocess diagnostics name operation and package", async () => {
  await assert.rejects(commandJson(scratch, join(scratch, "missing"), [], "Upgrade @fixture/a"), /Upgrade @fixture\/a:.*ENOENT/);
  await assert.rejects(commandJson(scratch, process.execPath, ["-e", 'console.log("oops")'], "List OMP plugins"), /List OMP plugins: malformed JSON/);
  await assert.rejects(commandJson(scratch, process.execPath, ["-e", 'console.error("fixture refusal");process.exit(7)'], "Upgrade a"), /Upgrade a: exit 7: fixture refusal/);
});

test("timeout and cancellation bound lifetime and kill descendant process groups", async () => {
  const pidFile = join(scratch, "child.pid");
  const script = 'const {spawn}=require("node:child_process");const fs=require("node:fs"); const child=spawn(process.execPath,["-e","setInterval(()=>{},1000)"]); fs.writeFileSync(process.argv[1],String(child.pid));setInterval(()=>{},1000);';
  await assert.rejects(runCommand(scratch, process.execPath, ["-e", script, pidFile], { timeout: 300 }), /Timed out/);
  const pid = Number(await readFile(pidFile, "utf8"));
  try {
    const status = await readFile(`/proc/${pid}/stat`, "utf8");
    assert.equal(status.split(" ")[2], "Z", "descendant must be dead, possibly awaiting reaping");
  } catch (error) { if (error.code !== "ENOENT") throw error; }
  const controller = new AbortController();
  const result = runCommand(scratch, process.execPath, ["-e", "setInterval(()=>{},1000)"], { signal: controller.signal });
  controller.abort();
  await assert.rejects(result, /Cancelled/);
  await assert.rejects(runCommand(scratch, "/missing", [], { signal: controller.signal }), /Cancelled before starting/);
});


test("excessive output is refused before the deadline", async () => {
  await assert.rejects(runCommand(scratch, process.execPath, ["-e", 'process.stdout.write("x".repeat(1_048_577));setInterval(()=>{},1000)'], { timeout: 2_000 }), /exceeded 1 MiB/);
});


test("a linked-only host with no dependency metadata yields named skips", async () => {
  const notices = [];
  assert.deepEqual(await registryPlugins({ npm: [row("linked-only")], marketplace: [] },
    join(scratch, "never-created.json"), (text) => notices.push(text)), []);
  assert(notices.some((text) => text.includes("linked-only") && text.includes("local link")));
});

test("a local link replacing a recorded registry dependency stays excluded", async () => {
  const link = join(scratch, "relinked");
  await symlink(installed, link);
  const file = join(scratch, "relinked.json");
  await writeFile(file, JSON.stringify({ dependencies: { relinked: "^1.0.0" } }));
  const notices = [];
  assert.deepEqual(await registryPlugins({ npm: [{ ...row("relinked"), path: link }], marketplace: [] },
    file, (text) => notices.push(text)), []);
  assert(notices.some((text) => text.includes("relinked") && text.includes("local link")));
});

test("ambiguous marketplace names cannot target the marketplace updater", async () => {
  const file = join(scratch, "marketplace.json");
  await writeFile(file, JSON.stringify({ dependencies: { shared: "^1.0.0", plain: "next" } }));
  const notices = [];
  assert.deepEqual(await registryPlugins({ npm: [row("shared"), row("plain")],
    marketplace: [{ id: "shared@fixture-market" }] }, file, (text) => notices.push(text)),
    [{ name: "plain", installed: "1.0.0" }]);
  assert(notices.some((text) => text.includes("shared") && text.includes("marketplace")));
});

test("bare local tarballs are not npm distribution tags", async () => {
  const file = join(scratch, "tarball.json");
  await writeFile(file, JSON.stringify({ dependencies: { tgz: "plugin.tgz", targz: "plugin-1.0.0.tar.gz", tag: "next" } }));
  assert.deepEqual(await registryPlugins({ npm: [row("tgz"), row("targz"), row("tag")], marketplace: [] },
    file, () => {}), [{ name: "tag", installed: "1.0.0" }]);
});

test("UTF-8 split across stdout and stderr chunks preserves exact text", async () => {
  const program = 'const b=Buffer.from("hello 🚀 world");process.stdout.write(b.subarray(0,8));process.stderr.write(b.subarray(0,8));setTimeout(()=>{process.stdout.write(b.subarray(8));process.stderr.write(b.subarray(8))},70);';
  const result = await runCommand(scratch, process.execPath, ["-e", program]);
  assert.equal(result.code, 0);
  assert.equal(result.stdout, "hello 🚀 world");
  assert.equal(result.stderr, "hello 🚀 world");
});
