import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OoxmlSafeEngine } from "../src/backends/ooxml-safe.ts";
import { sha256File } from "../src/core/hash.ts";
import { workbookFixtureBytes, writeWorkbookFixture } from "./fixture-builder.mjs";

for (const scenario of ["source", "destination", "cancellation"]) {
  test(`refuses ${scenario} changes after staging without publishing`, async (t) => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "workbook-drift-"));
    t.after(() => fs.rm(cwd, { recursive: true, force: true }));
    const source = await writeWorkbookFixture(path.join(cwd, "source.xlsx"));
    const output = path.join(cwd, "output.xlsx");
    const newerBytes = Buffer.from(workbookFixtureBytes({ theme: true }));
    if (scenario === "destination") await fs.writeFile(output, workbookFixtureBytes());
    const expectedSha256 = await sha256File(source);
    const controller = new AbortController();
    const copy = fs.copyFile;
    t.after(() => { fs.copyFile = copy; });
    fs.copyFile = async (...args) => {
      await copy(...args);
      if (args[0] !== source || !String(args[1]).includes("pi-workbook-transaction-")) return;
      if (scenario === "cancellation") controller.abort();
      else await fs.writeFile(scenario === "source" ? source : output, newerBytes);
    };
    await assert.rejects(new OoxmlSafeEngine(cwd).edit({
      path: source, outputPath: output, dryRun: false, overwrite: scenario === "destination",
      expectedSha256, operations: [{ type: "setValue", sheet: "Sheet1", range: "B1", value: 99 }],
    }, controller.signal), (error) => error.code === (scenario === "cancellation" ? "ABORTED" : "CONFLICT"));
    if (scenario === "destination") assert.deepEqual(await fs.readFile(output), newerBytes);
    else await assert.rejects(fs.stat(output), { code: "ENOENT" });
    assert.equal((await fs.readdir(cwd)).some((name) => name.endsWith(".candidate")), false);
  });
}

test("an overwrite refuses destination drift while waiting in the queue", async (t) => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "workbook-queued-drift-"));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const source = await writeWorkbookFixture(path.join(cwd, "source.xlsx"));
  const output = await writeWorkbookFixture(path.join(cwd, "output.xlsx"));
  const newerBytes = Buffer.from(workbookFixtureBytes({ theme: true }));
  const engine = new OoxmlSafeEngine(cwd, async (_key, work) => {
    await fs.writeFile(output, newerBytes);
    return work();
  });
  await assert.rejects(engine.edit({ path: source, outputPath: output, dryRun: false, overwrite: true,
    expectedSha256: await sha256File(source), operations: [{ type: "setValue", sheet: "Sheet1", range: "B1", value: 99 }],
  }), (error) => error.code === "CONFLICT");
  assert.deepEqual(await fs.readFile(output), newerBytes);
});

test("exclusive publication preserves a destination created after the final hash check", async (t) => {
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "workbook-exclusive-publish-"));
  t.after(() => fs.rm(cwd, { recursive: true, force: true }));
  const source = await writeWorkbookFixture(path.join(cwd, "source.xlsx"));
  const output = path.join(cwd, "output.xlsx");
  const newerBytes = Buffer.from(workbookFixtureBytes({ theme: true }));
  const link = fs.link;
  t.after(() => { fs.link = link; });
  fs.link = async (candidate, destination) => {
    if (destination === output) await fs.writeFile(output, newerBytes, { flag: "wx" });
    return link(candidate, destination);
  };
  await assert.rejects(new OoxmlSafeEngine(cwd).edit({ path: source, outputPath: output, dryRun: false,
    expectedSha256: await sha256File(source), operations: [{ type: "setValue", sheet: "Sheet1", range: "B1", value: 99 }],
  }), (error) => error.code === "CONFLICT");
  assert.deepEqual(await fs.readFile(output), newerBytes);
  assert.equal((await fs.readdir(cwd)).some((name) => name.endsWith(".candidate")), false);
});
