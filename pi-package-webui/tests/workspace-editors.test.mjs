import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { workspaceEditors, openWorkspaceEditor } from "../lib/server/workspace-editors.mjs";

const httpError = (status, message) => Object.assign(new Error(message), { status });

test("workspace launches use a fixed executable and exactly one workspace argument", { skip: process.platform === "win32" }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), "webui-editors-"));
  const originalPath = process.env.PATH;
  t.after(async () => {
    process.env.PATH = originalPath;
    await rm(root, { recursive: true, force: true });
  });
  const cwd = path.join(root, "project with spaces & punctuation");
  await mkdir(cwd);
  const log = path.join(root, "zeditor.dir");
  const fake = "#!/bin/sh\nprintf '%s\\n%s\\n' \"$#\" \"$1\" > \"$0.dir\"\n";
  for (const file of ["zeditor", "code", "cursor", process.platform === "darwin" ? "open" : "xdg-open"]) {
    await writeFile(path.join(root, file), fake, { mode: file === "cursor" ? 0o600 : 0o700 });
  }
  process.env.PATH = [".", "relative", root].join(path.delimiter);
  const apps = await workspaceEditors();
  assert.deepEqual(apps.map(app => app.id), ["zed", "code", "files"]);
  const request = { expectedCwd: cwd, editor: "zed" };
  await assert.rejects(openWorkspaceEditor({ cwd }, { ...request, editor: "/bin/sh" }, httpError), { status: 400 });
  await assert.rejects(openWorkspaceEditor({ cwd }, { ...request, expectedCwd: root }, httpError), { status: 409 });
  await assert.rejects(openWorkspaceEditor({ cwd, tab: { cwd: root } }, request, httpError), { status: 409 });
  const missing = path.join(root, "missing");
  await assert.rejects(openWorkspaceEditor({ cwd: missing }, { ...request, expectedCwd: missing }, httpError), { status: 409 });
  await openWorkspaceEditor({ cwd }, request, httpError);
  let args = "";
  for (let n = 0; n < 60 && !args; n++) {
    args = await readFile(log, "utf8").catch(() => "");
    if (!args) await delay(25);
  }
  assert.equal(args, "1\n" + cwd + "\n");
});
