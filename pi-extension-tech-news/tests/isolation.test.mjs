import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("news tests preserve caller agent settings and news directories", () => {
  const caller = mkdtempSync(join(tmpdir(), "news-caller-"));
  try {
    const agent = join(caller, "agent"), home = join(caller, "home");
    mkdirSync(agent); mkdirSync(home);
    const envFile = join(agent, ".env"), sentinel = 'UNRELATED_SETTING="preserve these bytes"\n';
    writeFileSync(envFile, sentinel);
    const env = { ...process.env, HOME: home, PI_CODING_AGENT_DIR: agent };
    // This is a separate test process, not another child in the parent's IPC test runner.
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, ["--experimental-strip-types", "--test", "--test-reporter=tap",
      "--test-name-pattern=^public surface and exact", fileURLToPath(new URL("./news.test.mjs", import.meta.url))], {
      env, encoding: "utf8", timeout: 15000,
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /# pass 1\b/);
    assert.equal(readFileSync(envFile, "utf8"), sentinel);
    assert.equal(existsSync(join(home, ".pi", "NEWS")), false);
  } finally { rmSync(caller, { recursive: true, force: true }); }
});
