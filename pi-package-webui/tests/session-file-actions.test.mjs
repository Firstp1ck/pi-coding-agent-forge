import assert from "node:assert/strict";
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { deleteSessionFile, removeSessionFile, sessionPathKey } from "../lib/session-actions.mjs";
import {
  createActionTokens,
  createSessionPathReservations,
  inspectSessionFile,
  sessionFileMatchesRevisionSync,
  sessionFileRevision,
} from "../lib/server/session-file-actions.mjs";

const node = process.execPath;

async function sessionRoot(t) {
  const root = await mkdtemp(path.join(tmpdir(), "webui-session-actions-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = path.join(root, "saved.jsonl");
  const header = { type: "session", version: 3, id: "saved-id", timestamp: "2026-02-01T12:00:00Z", cwd: root };
  await writeFile(file, `${JSON.stringify(header)}\n${JSON.stringify({ type: "message", message: { role: "user", content: "hello" } })}\n`);
  const revision = sessionFileRevision(await stat(file, { bigint: true }));
  return { root, file, header, revision };
}

/** Writes a disposable trash helper script that behaves as `mode` says. */
async function trashHelper(dir, mode) {
  const script = path.join(dir, `trash-${mode}.mjs`);
  const bodies = {
    ok: "import { rm } from 'node:fs/promises'; await rm(process.argv.at(-1));",
    keep: "process.exit(0);",
    fail: "process.stderr.write('permission denied\\n'); process.exit(3);",
    hang: "setInterval(() => {}, 1000);",
    vanish: "import { rm } from 'node:fs/promises'; await rm(process.argv.at(-1)); process.exit(2);",
  };
  await writeFile(script, bodies[mode]);
  return { command: node, args: [script] };
}

test("revision changes on append and inspection validates header, root and revision", async (t) => {
  const { root, file, header, revision } = await sessionRoot(t);
  const inspected = await inspectSessionFile(file, { roots: [root], sessionId: header.id, cwd: header.cwd, revision });
  assert.equal(inspected.revision, revision);

  await assert.rejects(inspectSessionFile(file, { roots: [root], sessionId: "other", revision }), { statusCode: 409 });
  await assert.rejects(inspectSessionFile(file, { roots: [root], sessionId: header.id, cwd: "/elsewhere", revision }), { statusCode: 409 });
  await assert.rejects(inspectSessionFile(file, { roots: [path.join(root, "nested")], sessionId: header.id, revision }), { statusCode: 403 });
  await assert.rejects(inspectSessionFile(path.join(root, "missing.jsonl"), { roots: [root], sessionId: header.id }), { statusCode: 404 });
  await assert.rejects(inspectSessionFile(path.join(root, "saved.txt"), { roots: [root] }), { statusCode: 400 });

  // An append without a changed activity time still changes size, so the confirmed revision is stale.
  await appendFile(file, `${JSON.stringify({ type: "session_info", name: "Later" })}\n`);
  const appended = sessionFileRevision(await stat(file, { bigint: true }));
  assert.notEqual(appended, revision);
  await assert.rejects(inspectSessionFile(file, { roots: [root], sessionId: header.id, revision }), { statusCode: 409, code: "changed" });
});

test("the synchronous revision check agrees with inspection and fails closed", async (t) => {
  const { root, file, header, revision } = await sessionRoot(t);
  const inspected = await inspectSessionFile(file, { roots: [root], sessionId: header.id, revision });
  assert.equal(sessionFileMatchesRevisionSync(file, inspected.revision), true);
  assert.equal(sessionFileMatchesRevisionSync(file, ""), false);
  assert.equal(sessionFileMatchesRevisionSync(path.join(root, "missing.jsonl"), revision), false);
  assert.equal(sessionFileMatchesRevisionSync(root, revision), false, "a directory is never a saved file");
  await appendFile(file, `${JSON.stringify({ type: "custom", id: "late" })}\n`);
  assert.equal(sessionFileMatchesRevisionSync(file, revision), false, "an append makes the confirmed revision stale");
});

test("inspection accepts a linked profile root but rejects symlinked session files", async (t) => {
  const { root, file, header, revision } = await sessionRoot(t);
  const linkParent = await mkdtemp(path.join(tmpdir(), "webui-session-link-"));
  t.after(() => rm(linkParent, { recursive: true, force: true }));
  const linkedRoot = path.join(linkParent, "profile");
  // Junctions need no privilege on Windows; elsewhere this is a directory symlink.
  await symlink(root, linkedRoot, process.platform === "win32" ? "junction" : "dir");
  const viaLink = path.join(linkedRoot, "saved.jsonl");
  const inspected = await inspectSessionFile(viaLink, { roots: [linkedRoot], sessionId: header.id, revision });
  assert.equal(inspected.revision, revision);
  assert.equal(sessionPathKey(viaLink), sessionPathKey(file), "a linked root path is an alias of the same conversation");

  const fileLink = path.join(root, "alias.jsonl");
  try {
    await symlink(file, fileLink, "file");
  } catch (error) {
    if (error.code === "EPERM") return t.diagnostic("file symlinks need privileges on this Windows host; skipped");
    throw error;
  }
  await assert.rejects(inspectSessionFile(fileLink, { roots: [root], sessionId: header.id, revision }), { statusCode: 403 });
});

test("path keys collapse case aliases on Windows", { skip: process.platform !== "win32" }, async (t) => {
  const { file } = await sessionRoot(t);
  assert.equal(sessionPathKey(file.toUpperCase()), sessionPathKey(file));
});

test("reservations serialize opens and mutations of one canonical path", async () => {
  const reservations = createSessionPathReservations();
  const key = "k";
  let finishOpen;
  const pending = reservations.trackOpen(key, new Promise((resolve) => { finishOpen = resolve; }));
  assert.equal(reservations.pendingOpen(key), pending, "concurrent opens share one launch");
  assert.throws(() => reservations.reserveMutation([key]), { statusCode: 409 });
  finishOpen("tab");
  await pending;
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(reservations.hasMutations(), false, "an open alone does not block a workspace replacement");
  const release = reservations.reserveMutation([key, key]);
  assert.equal(reservations.isMutating(key), true);
  assert.equal(reservations.hasMutations(), true);
  assert.throws(() => reservations.reserveMutation([key]), { statusCode: 409 });
  assert.throws(() => reservations.trackOpen(key, Promise.resolve()), { statusCode: 409 });
  release();
  release();
  assert.equal(reservations.isBusy(key), false);
  assert.equal(reservations.hasMutations(), false);
  reservations.reserveMutation([key])();

  reservations.markDeleted(key);
  assert.equal(reservations.wasDeleted(key), true);
  reservations.clearDeleted(key);
  assert.equal(reservations.wasDeleted(key), false);
  const bounded = createSessionPathReservations({ tombstoneLimit: 2 });
  for (const item of ["a", "b", "c"]) bounded.markDeleted(item);
  assert.deepEqual(["a", "b", "c"].map((item) => bounded.wasDeleted(item)), [false, true, true]);
});

test("action tokens bind identity separately from activity", () => {
  const tokens = createActionTokens({ bootIdentity: "boot-1" });
  const base = { tabId: "t1", sessionId: "s1", sessionKey: "/p/s1.jsonl", activity: "idle" };
  const token = tokens.issue(base);
  assert.equal(tokens.verify(token, base), true);
  assert.equal(tokens.verify(token, { ...base, activity: "working" }), false, "new work makes a close or delete confirmation stale");
  assert.equal(tokens.verify(token, { ...base, activity: "working" }, { activity: false }), true, "rename only needs the same conversation");
  assert.equal(tokens.verify(token, { ...base, sessionId: "s2" }, { activity: false }), false);
  assert.equal(tokens.verify(token, { ...base, tabId: "t2" }, { activity: false }), false);
  assert.equal(tokens.verify(token, { ...base, sessionKey: "/p/other.jsonl" }, { activity: false }), false);
  assert.equal(tokens.verify("garbage", base), false);
  const otherBoot = createActionTokens({ bootIdentity: "boot-2" });
  assert.equal(otherBoot.verify(token, base), false, "tokens from another boot are rejected");
});

test("removal reports trash outcomes and never makes a second destructive attempt", async (t) => {
  const { root, file } = await sessionRoot(t);
  const original = await readFile(file);
  const reset = () => writeFile(file, original);
  let verified = 0;
  const verify = async () => { verified += 1; };

  assert.deepEqual(await removeSessionFile(file, { trash: await trashHelper(root, "ok"), verify }), { sessionPath: file, method: "trash" });
  await reset();

  for (const [mode, code] of [["fail", "trash_failed"], ["keep", "trash_ambiguous"]]) {
    await assert.rejects(removeSessionFile(file, { trash: await trashHelper(root, mode), verify }), { code });
    assert.deepEqual(await readFile(file), original, `${mode}: the file must be kept`);
  }
  await assert.rejects(removeSessionFile(file, { trash: await trashHelper(root, "vanish"), verify }), { code: "trash_ambiguous" });
  await reset();

  const started = Date.now();
  await assert.rejects(removeSessionFile(file, { trash: await trashHelper(root, "hang"), timeoutMs: 300, verify }), { code: "trash_timeout" });
  assert.ok(Date.now() - started < 5_000, "a hung helper is bounded by the timeout");
  assert.deepEqual(await readFile(file), original, "a timed-out trash must not fall back to permanent removal");
  assert.equal(verified, 0, "no failure path reached the permanent-removal validation");

  const missing = { command: path.join(root, "no-such-trash-helper") };
  await assert.rejects(removeSessionFile(file, { trash: missing, verify: async () => { throw Object.assign(new Error("changed"), { code: "changed" }); } }), { code: "changed" });
  assert.deepEqual(await readFile(file), original, "fresh validation can still refuse permanent removal");
  assert.deepEqual(await removeSessionFile(file, { trash: missing, verify }), { sessionPath: file, method: "unlink" });
  assert.equal(verified, 1);
  await assert.rejects(stat(file), { code: "ENOENT" });
});

test("the legacy delete helper keeps a file when the trash helper fails", async (t) => {
  const { root, file } = await sessionRoot(t);
  await mkdir(path.join(root, "bin"));
  await assert.rejects(deleteSessionFile(file, { allowedDirs: [root], trash: await trashHelper(root, "fail") }), { code: "trash_failed" });
  assert.ok((await stat(file)).isFile());
  const result = await deleteSessionFile(file, { allowedDirs: [root], trash: { command: path.join(root, "bin", "absent") } });
  assert.equal(result.method, "unlink");
});

test("the legacy delete helper permits a linked root but refuses file symlinks and a late refusal", async (t) => {
  const { root, file } = await sessionRoot(t);
  const absent = { command: path.join(root, "no-such-trash-helper") };
  const original = await readFile(file);

  // A refusal right before removal keeps the file and never runs the trash helper.
  let confirmed = 0;
  await assert.rejects(deleteSessionFile(file, {
    allowedDirs: [root],
    trash: await trashHelper(root, "ok"),
    confirm: () => { confirmed += 1; throw Object.assign(new Error("stale"), { statusCode: 409 }); },
  }), { statusCode: 409 });
  assert.equal(confirmed, 1);
  assert.deepEqual(await readFile(file), original);

  // A file symlink is refused before canonicalization, even when it points inside the root.
  const fileLink = path.join(root, "alias.jsonl");
  let linked = true;
  try {
    await symlink(file, fileLink, "file");
  } catch (error) {
    if (error.code !== "EPERM") throw error;
    linked = false;
    t.diagnostic("file symlinks need privileges on this Windows host; the file-link case was skipped");
  }
  if (linked) {
    await assert.rejects(deleteSessionFile(fileLink, { allowedDirs: [root], trash: absent }), { code: "symlink", statusCode: 403 });
    assert.deepEqual(await readFile(file), original, "the link target is kept");
    await rm(fileLink);
  }

  // A linked profile root is allowed; the removal goes through the link.
  const linkParent = await mkdtemp(path.join(tmpdir(), "webui-session-link-"));
  t.after(() => rm(linkParent, { recursive: true, force: true }));
  const linkedRoot = path.join(linkParent, "profile");
  await symlink(root, linkedRoot, process.platform === "win32" ? "junction" : "dir");
  let rechecked = 0;
  const result = await deleteSessionFile(path.join(linkedRoot, "saved.jsonl"), {
    allowedDirs: [linkedRoot],
    trash: absent,
    confirm: () => { rechecked += 1; },
  });
  assert.equal(result.method, "unlink");
  assert.equal(rechecked, 2, "checked before the trash attempt and again before the permanent removal");
  await assert.rejects(stat(file), { code: "ENOENT" });
});
