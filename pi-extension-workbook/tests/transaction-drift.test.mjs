import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import streams from "node:fs";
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

for (const externalEdit of [false, true]) {
  test(`directory-sync failure after publication ${externalEdit ? "preserves newer external bytes" : "restores the inspected source"}`, async (t) => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "workbook-sync-failure-"));
    t.after(() => fs.rm(cwd, { recursive: true, force: true }));
    const source = await writeWorkbookFixture(path.join(cwd, "source.xlsx"));
    const original = await fs.readFile(source);
    const newerBytes = Buffer.from(workbookFixtureBytes({ theme: true }));
    const open = fs.open;
    let reachedDirectorySync = false;
    t.after(() => { fs.open = open; });
    fs.open = async (file, ...args) => {
      if (file === cwd && args[0] === "r") {
        reachedDirectorySync = true;
        if (externalEdit) await fs.writeFile(source, newerBytes);
        throw Object.assign(new Error("Injected directory sync failure after publication"), { code: "EIO" });
      }
      return open(file, ...args);
    };
    await assert.rejects(new OoxmlSafeEngine(cwd).edit({ path: source, outputPath: source,
      dryRun: false, overwrite: true, expectedSha256: await sha256File(source),
      operations: [{ type: "setValue", sheet: "Sheet1", range: "B1", value: 99 }],
    }), { code: "EIO" });
    assert.equal(reachedDirectorySync, true);
    assert.deepEqual(await fs.readFile(source), externalEdit ? newerBytes : original);
    const copies = (await fs.readdir(cwd)).filter((name) => name.includes(".pi-recovery-"));
    assert.equal(copies.length, 1);
    assert.deepEqual(await fs.readFile(path.join(cwd, copies[0])), original);
    assert.equal((await fs.readdir(cwd)).some((name) => name.endsWith(".candidate")), false);
  });
}

for (const failure of ["copy", "hash"]) {
  test(`preserves post-commit validation error when recovery ${failure} fails`, async (t) => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "workbook-recovery-failure-"));
    t.after(() => fs.rm(cwd, { recursive: true, force: true }));
    const source = await writeWorkbookFixture(path.join(cwd, "source.xlsx"));
    const original = await fs.readFile(source);
    const expectedSha256 = await sha256File(source);
    const { rename, readFile, copyFile } = fs;
    const createReadStream = streams.createReadStream;
    t.after(() => { Object.assign(fs, { rename, readFile, copyFile }); streams.createReadStream = createReadStream; });
    let published = false;
    let validationFailed = false;
    let recoveryFailed = false;
    fs.rename = async (...args) => {
      await rename(...args);
      if (args[1] === source) published = true;
    };
    fs.readFile = async (...args) => {
      const bytes = await readFile(...args);
      if (published && !validationFailed && args[0] === source) {
        validationFailed = true;
        return Buffer.concat([bytes, Buffer.from("injected corrupt read")]);
      }
      return bytes;
    };
    const denied = () => {
      recoveryFailed = true;
      throw Object.assign(new Error(`Injected recovery ${failure} failure`), { code: "EACCES" });
    };
    fs.copyFile = async (...args) => {
      if (failure === "copy" && validationFailed && String(args[0]).includes(".pi-recovery-")) denied();
      return copyFile(...args);
    };
    streams.createReadStream = (...args) => {
      if (failure === "hash" && validationFailed && args[0] === source) denied();
      return createReadStream(...args);
    };
    await assert.rejects(new OoxmlSafeEngine(cwd).edit({ path: source, outputPath: source,
      dryRun: false, overwrite: true, expectedSha256,
      operations: [{ type: "setValue", sheet: "Sheet1", range: "B1", value: 99 }],
    }), (error) => {
      assert.equal(error.code, "VALIDATION_FAILED");
      assert.match(error.message, /Committed workbook hash differs/);
      assert.match(error.message, /Recovery failed/);
      assert.equal(error.details.outputPath, source);
      assert.equal(error.details.recoveryError, `Injected recovery ${failure} failure`);
      assert.ok(error.details.recoveryPath.startsWith(path.join(cwd, "source.pi-recovery-")));
      assert.ok(error.message.includes(error.details.recoveryPath));
      return true;
    });
    assert.equal(published && validationFailed && recoveryFailed, true);
    const copies = (await fs.readdir(cwd)).filter((name) => name.includes(".pi-recovery-"));
    assert.equal(copies.length, 1);
    assert.deepEqual(await readFile(path.join(cwd, copies[0])), original);
    assert.notDeepEqual(await readFile(source), original);
  });
}
