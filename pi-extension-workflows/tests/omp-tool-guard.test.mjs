import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { checkOmpToolCall } from "../src/omp-tool-guard.ts";
import workflowGuard from "../src/subprocess-policy-guard.ts";

const root = await mkdtemp(path.join(os.tmpdir(), "omp-tool-guard-"));
const outside = await mkdtemp(path.join(os.tmpdir(), "omp-tool-guard-outside-"));
await mkdir(path.join(root, "src"));
await writeFile(path.join(root, "src", "a.ts"), "export {};\n");
await writeFile(path.join(root, "src", "my file.ts"), "export {};\n");
await writeFile(path.join(outside, "secret.txt"), "secret\n");
await symlink(outside, path.join(root, "link"));

async function verdict(tool, input, guardRoot = root) {
  return await checkOmpToolCall(tool, input, guardRoot ?? undefined);
}

async function denied(tool, input, pattern, guardRoot = root) {
  const result = await verdict(tool, input, guardRoot);
  assert.equal(result?.block, true, `${tool} ${JSON.stringify(input)} must be denied`);
  if (pattern) assert.match(result.reason, pattern, `${tool} ${JSON.stringify(input)} reason`);
}

async function allowed(tool, input, guardRoot = root) {
  const result = await verdict(tool, input, guardRoot);
  assert.equal(result, undefined, `${tool} ${JSON.stringify(input)} must be allowed, got ${result?.reason}`);
}

try {
  // The shared guard checks one literal path per field. OMP splits lists and rewrites prefixes, so these
  // reach outside the root under OMP although the shared guard admits them. The OMP guard must refuse.
  process.env.PI_WORKFLOW_AGENT_POLICY = JSON.stringify({
    root,
    permissions: { write: true, shell: false, network: false },
    allowedTools: ["read", "grep", "glob", "write", "edit"],
    shellAllowlist: [],
    networkAllowlist: [],
  });
  const handlers = [];
  workflowGuard({ on: (event, handler) => { if (event === "tool_call") handlers.push(handler); } });
  for (const input of [{ path: `src/a.ts;${outside}/secret.txt` }, { path: `src/a.ts,${outside}` }, { path: "@~/.ssh/id_ed25519" }]) {
    assert.equal(await handlers[0]({ toolName: "read", input }), undefined, `shared guard baseline admits ${input.path}`);
  }
  assert.equal(await handlers[0]({ toolName: "glob", input: { pattern: `${outside}/*` } }), undefined, "shared guard baseline does not check glob patterns");

  // Lists, prefixes, selectors, separators and links that leave the root.
  for (const value of [
    `${outside}/secret.txt`,
    `src/a.ts;${outside}/secret.txt`,
    `src/a.ts,${outside}/secret.txt`,
    `src/a.ts ${outside}/secret.txt`,
    `"${outside}/secret.txt"`,
    "~/.ssh/id_ed25519",
    "~other/.ssh",
    `@${outside}/secret.txt`,
    "@~/.ssh/id_ed25519",
    `:${outside}/secret.txt`,
    ":../secret.txt",
    "../secret.txt:1-5",
    "..:1-2",
    "..\\..\\etc\\passwd",
    "link/secret.txt",
    "link",
  ]) await denied("read", { path: value }, /outside isolated root/);

  // URL, internal URL, opaque URI and drive targets are not local paths under Pi.
  for (const value of [
    "https://example.com/a",
    "http://127.0.0.1:1/x",
    "local://notes.md",
    "skill://x/SKILL.md",
    `${root}/local://x`,
    "src/a.ts;https://example.com",
    "www.example.com",
    "urn:example:doc",
    "C:/Windows",
    "file://host/share/x",
  ]) await denied("read", { path: value }, /denied an? (URL|URI|drive path|invalid file URL)/);
  await denied("read", { path: `file://${outside}/secret.txt` }, /outside isolated root/);
  await denied("grep", { pattern: "x", path: `src;${outside}` }, /outside isolated root/);
  await denied("grep", { pattern: "x", path: "src;../.." }, /outside isolated root/);
  await denied("grep", { pattern: "x", path: "local://" }, /URL/);
  // Missing www. search roots would be fetched by OMP, while existing local paths take precedence.
  for (const value of ["www.example.test", "src;www.example.test", "src,www.example.test/x"]) {
    const input = { pattern: "SECRET", path: value };
    assert.equal(await handlers[0]({ toolName: "grep", input }), undefined, "shared guard alone does not recognize fuzzy URLs");
    await denied("grep", input, /URL/);
  }
  await mkdir(path.join(root, "www.local"));
  await writeFile(path.join(root, "www.local", "notes.txt"), "LOCAL\n");
  await allowed("grep", { pattern: "LOCAL", path: "www.local" });
  await allowed("grep", { pattern: "LOCAL", path: "src;www.local" });
  for (const value of ["www.local;src", "www.local,src", "www.local src", "www.local;missing-dir"]) {
    await allowed("grep", { pattern: "LOCAL", path: value });
  }
  // A literal full path wins over delimiter recovery, including when it appears in a selected list.
  for (const name of ["www.literal;part", "www.literal,name", "www.literal name"]) {
    await writeFile(path.join(root, name), "LOCAL\n");
    await allowed("grep", { pattern: "LOCAL", path: name });
  }
  for (const value of ["www.local;", "www.local,", "src;www.literal name", '"www.literal;part"', "www.literal name"]) {
    await allowed("grep", { pattern: "LOCAL", path: value });
  }
  await denied("grep", { pattern: "LOCAL", path: "www.local;www.absent.test" }, /URL/);
  await symlink(outside, path.join(root, "www.outside"));
  await denied("grep", { pattern: "SECRET", path: "www.outside" }, /outside isolated root/);
  await mkdir(path.join(root, "www.dangling"));
  await writeFile(path.join(root, "part"), "LOCAL\n");
  await symlink(path.join(root, "absent-target"), path.join(root, "www.dangling;part"));
  await denied("grep", { pattern: "LOCAL", path: "www.dangling;part" }, /URL/);
  await allowed("grep", { pattern: "LOCAL", path: "www.*" });
  await denied("grep", { pattern: "x", path: "www.absent.test" }, /URL/, null);
  await denied("write", { path: "proc://1/kill", content: "" }, /URL/);
  await denied("write", { path: "../escape.txt", content: "x" }, /outside isolated root/);
  await denied("edit", { path: "../escape.txt", old_string: "a", new_string: "b" }, /outside isolated root/);

  // glob patterns resolve under the search path unless absolute; parent references after a glob segment are refused.
  await denied("glob", { pattern: `${outside}/*` }, /outside isolated root/);
  await denied("glob", { pattern: "../*" }, /outside isolated root/);
  await denied("glob", { pattern: "src/*;../../*" }, /outside isolated root|parent reference/);
  await denied("glob", { path: "src", pattern: "../../*" }, /outside isolated root/);
  await denied("glob", { pattern: "src/*/../../.." }, /parent reference/);
  await denied("glob", { pattern: `{src,${outside}}/*` }, /outside isolated root/);
  await denied("glob", { path: outside, pattern: "*" }, /outside isolated root/);

  // OMP-only shell and edit shapes.
  await denied("bash", { command: "ls", cwd: outside }, /outside isolated root/);
  await denied("bash", { command: "ls", cwd: "~" }, /outside isolated root/);
  await denied("bash", { command: "sleep 1", async: true }, /background or service/);
  await denied("bash", { command: "server", name: "svc" }, /background or service/);
  await denied("bash", { command: "server", ready: { port: 1 } }, /background or service/);
  await denied("edit", { input: "*** Begin Patch" }, /replace-style/);
  await denied("edit", { path: "src/a.ts", edits: [{ rename: "../x" }] }, /replace-style/);

  // A replace edit of a missing file is refused even when a same-named file exists deeper in the root, which
  // OMP's native edit would otherwise change instead. Containment alone admits it (nearest existing ancestor).
  await mkdir(path.join(root, "nested"));
  await writeFile(path.join(root, "nested", "input.txt"), "BEFORE\n");
  await denied("edit", { path: "input.txt", old_string: "BEFORE", new_string: "AFTER" }, /edit of a missing file/);
  await denied("edit", { path: path.join(root, "input.txt"), old_string: "BEFORE", new_string: "AFTER" }, /edit of a missing file/);
  await denied("edit", { path: "nested/missing.txt", old_string: "a", new_string: "b" }, /edit of a missing file/);
  await denied("edit", { path: "src", old_string: "a", new_string: "b" }, /not a regular file/);
  await denied("edit", { path: "input.txt", old_string: "BEFORE", new_string: "AFTER" }, /edit of a missing file/, null);
  await allowed("edit", { path: "nested/input.txt", old_string: "BEFORE", new_string: "AFTER" });
  await writeFile(path.join(root, "@notes.txt"), "ORIGINAL\n");
  const literalAt = { path: "@notes.txt", old_string: "ORIGINAL", new_string: "CHANGED" };
  assert.equal(await handlers[0]({ toolName: "edit", input: literalAt }), undefined);
  await allowed("edit", literalAt);
  await denied("edit", { ...literalAt, path: "notes.txt" }, /edit of a missing file/);
  await denied("edit", { ...literalAt, path: `@${outside}/secret.txt` }, /outside isolated root/);
  await allowed("write", { path: "input.txt", content: "created" });

  // Host-aligned target classes (OMP 19.2.1 extractUriScheme and expandTilde).
  await denied("read", { path: "foo:img" }, /URI/);
  await denied("read", { path: "custom:item" }, /URI/);
  await denied("read", { path: "C:\\Windows" }, /drive path/);
  await allowed("read", { path: "notes.v2:x" });
  await allowed("read", { path: "README:raw:1-20" });
  await allowed("read", { path: "a:12" });

  // Ordinary in-root use keeps working, including OMP selectors, lists, missing paths and the root alias.
  for (const value of [
    "src/a.ts",
    path.join(root, "src", "a.ts"),
    "src/a.ts:1-20",
    "src/a.ts:raw",
    "src/a.ts:-30",
    "src/my file.ts",
    "src/a.ts;src/my file.ts",
    "src/missing.ts",
    "src",
    "/",
    ".",
    "@my-file.txt",
    `file://${path.join(root, "src", "a.ts")}`,
  ]) await allowed("read", { path: value });
  await allowed("grep", { pattern: "x" });
  await allowed("grep", { pattern: "/etc/passwd|../..", path: "src" });
  await allowed("grep", { pattern: "x", path: "src;missing-dir" });
  await allowed("grep", { pattern: "x", path: "src, src/a.ts" });
  await allowed("glob", { pattern: "**/*.ts" });
  await allowed("glob", { pattern: "src/**/*.{ts,js}" });
  await allowed("glob", { path: "src", pattern: "../*" });
  await allowed("glob", { pattern: "*.md;src/*.ts" });
  await allowed("write", { path: "src/new.ts", content: "x" });
  await allowed("edit", { path: "src/a.ts", old_string: "a", new_string: "b" });
  await allowed("edit", { path: "src/a.ts", old_string: "a", new_string: "b", replace_all: true });
  await allowed("bash", { command: "ls" });
  await allowed("bash", { command: "ls", cwd: "src" });
  await allowed("bash", { command: "ls", async: false, pty: false });

  // Without a workflow policy the Pi path runs unguarded; only the OMP-only refusals remain.
  await allowed("read", { path: `${outside}/secret.txt` }, null);
  await denied("read", { path: "https://example.com" }, /URL/, null);
  await denied("bash", { command: "x", async: true }, /background/, null);
} finally {
  delete process.env.PI_WORKFLOW_AGENT_POLICY;
  await rm(root, { recursive: true, force: true });
  await rm(outside, { recursive: true, force: true });
}

console.log("omp tool guard tests passed");
