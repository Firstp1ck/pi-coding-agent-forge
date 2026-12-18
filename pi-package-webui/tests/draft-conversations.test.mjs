import assert from "node:assert/strict";
import { test } from "node:test";
import { createDraftConversations, DRAFT_STORAGE_KEY, DRAFT_LIMITS } from "../public/draft-conversations.mjs";

function fixture(initial = null) {
  let raw = initial;
  let blocked = false;
  let serial = 0;
  const storage = {
    getItem: () => raw,
    setItem(key, value) {
      assert.equal(key, DRAFT_STORAGE_KEY);
      if (blocked) throw new Error("Storage denied");
      raw = value;
    },
  };
  const options = { storage: () => storage, randomId: () => `test-${++serial}`, now: () => 100 };
  return { store: createDraftConversations(options), reload: () => createDraftConversations(options), raw: () => raw, block: value => { blocked = value; } };
}

test("blank identities stay separate and only meaningful saved text enters the roster", () => {
  const { store, reload } = fixture();
  const first = store.create();
  store.edit(first, " \n\t");
  store.save(first);
  assert.deepEqual(store.list(), []);
  const second = store.create();
  assert.notEqual(first, second);
  store.edit(second, " Exact text\nwith λ ");
  store.save(second);
  assert.deepEqual(store.list().map(record => record.text), [" Exact text\nwith λ "]);
  const restored = reload();
  assert.equal(restored.activeId, second);
  assert.equal(restored.get(second).text, " Exact text\nwith λ ");
  assert.equal(restored.get(first), null);
});

test("revisions detect edits back to original and returned records cannot mutate ownership", () => {
  const { store } = fixture();
  const id = store.create();
  store.edit(id, "original");
  const captured = store.get(id);
  store.edit(id, "edit");
  store.edit(id, "original");
  assert.ok(store.get(id).revision > captured.revision);
  captured.text = "external";
  assert.equal(store.get(id).text, "original");
  assert.equal(store.select("server-tab"), false);
  assert.equal(store.edit("server-tab", "invalid"), false);
});

test("saved draft edits persist, close discards only one identity, blank selection survives reload", () => {
  const { store, reload } = fixture();
  const first = store.create();
  store.edit(first, "first");
  store.save(first);
  const second = store.create();
  store.edit(second, "second");
  store.save(second);
  store.select(first);
  store.edit(first, "updated");
  assert.equal(reload().get(first).text, "updated");
  store.remove(first);
  assert.deepEqual(reload().list().map(record => record.id), [second]);
  store.select(store.create());
  assert.ok(reload().activeId);
  store.select(null);
  assert.equal(reload().activeId, null);
});

test("denied writes retain all edits in memory and expose failure until recovery", () => {
  const f = fixture();
  const id = f.store.create();
  f.store.edit(id, "saved");
  f.store.save(id);
  const previous = f.raw();
  f.block(true);
  f.store.edit(id, "newer memory edit");
  assert.match(f.store.error, /could not be saved.*Storage denied/);
  assert.equal(f.store.get(id).text, "newer memory edit");
  assert.equal(f.raw(), previous);
  f.block(false);
  assert.equal(f.store.persist(), true);
  assert.equal(f.reload().get(id).text, "newer memory edit");
  assert.equal(f.store.error, "");
});

test("denied reads retain new memory drafts and report storage failure", () => {
  const store = createDraftConversations({ storage: () => { throw new Error("Storage disabled"); }, randomId: () => "new" });
  const id = store.create();
  store.edit(id, "memory");
  assert.equal(store.save(id), false);
  assert.equal(store.get(id).text, "memory");
  assert.match(store.error, /could not be loaded.*Storage disabled/);
});

for (const raw of ["{broken", JSON.stringify({ version: 2, records: [], activeId: null }), JSON.stringify({ version: 1, records: [{ id: "backend-tab", text: "hello" }], activeId: null })]) {
  test(`unreadable data remains untouched: ${raw.slice(0, 30)}`, () => {
    const f = fixture(raw);
    assert.match(f.store.error, /could not be loaded/);
    const id = f.store.create();
    f.store.edit(id, "new draft");
    f.store.save(id);
    assert.equal(f.raw(), raw);
    assert.equal(f.store.get(id).text, "new draft");
  });
}

test("oversized edits stay in memory without truncation or replacing stored drafts", () => {
  const f = fixture();
  const id = f.store.create();
  f.store.edit(id, "stored");
  f.store.save(id);
  const previous = f.raw();
  const oversized = "x".repeat(DRAFT_LIMITS.text + 1);
  f.store.edit(id, oversized);
  assert.equal(f.store.get(id).text, oversized);
  assert.equal(f.raw(), previous);
  assert.match(f.store.error, /storage limit/);
});

test("record count and total size limits preserve the last stored value and all in-memory drafts", () => {
  const f = fixture();
  for (let index = 0; index < DRAFT_LIMITS.records; index += 1) {
    const id = f.store.create();
    f.store.edit(id, `Draft ${index}`);
    assert.equal(f.store.save(id), true);
  }
  const previous = f.raw();
  const extra = f.store.create();
  f.store.edit(extra, "One more draft");
  assert.equal(f.store.save(extra), false);
  assert.equal(f.raw(), previous);
  assert.equal(f.store.list().length, DRAFT_LIMITS.records + 1);
  f.store.remove(extra);
  for (const record of f.store.list().slice(0, 11)) f.store.edit(record.id, "x".repeat(DRAFT_LIMITS.text));
  assert.match(f.store.error, /storage limit/);
  assert.equal(f.store.list().filter(record => record.text.length === DRAFT_LIMITS.text).length, 11);
});

test("invalid revisions, duplicate identities and invalid selections preserve unreadable storage", () => {
  const record = { id: "draft:example", text: "saved", revision: 1, updatedAt: 100 };
  for (const value of [
    { version: 1, activeId: null, records: [record, record] },
    { version: 1, activeId: "draft:missing", records: [record] },
    { version: 1, activeId: null, records: [{ ...record, revision: -1 }] },
    { version: 1, activeId: null, records: [{ ...record, updatedAt: 1.5 }] },
    { version: 1, activeId: null, records: [{ ...record, text: "" }] },
    { version: 1, activeId: null, records: Array.from({ length: DRAFT_LIMITS.records + 1 }, (_, index) => ({ ...record, id: `draft:${index}` })) },
  ]) {
    const raw = JSON.stringify(value);
    const f = fixture(raw);
    assert.match(f.store.error, /could not be loaded/);
    assert.equal(f.store.persist(), false);
    assert.equal(f.raw(), raw);
  }
});

test("optional workspace survives saved draft navigation and version-1 reload without saving blanks", () => {
  const f = fixture();
  const blank = f.store.create();
  assert.equal(f.store.setCwd(blank, "/tmp/blank workspace"), true);
  assert.equal(f.store.save(blank), true);
  assert.deepEqual(f.store.list(), []);
  assert.deepEqual(JSON.parse(f.raw()).records, []);
  f.store.edit(blank, "Text with a workspace");
  f.store.save(blank);
  const revision = f.store.get(blank).revision;
  f.store.setCwd(blank, "/tmp/updated workspace");
  assert.ok(f.store.get(blank).revision > revision);
  f.store.select(f.store.create());
  const restored = f.reload();
  restored.select(blank);
  assert.equal(restored.get(blank).text, "Text with a workspace");
  assert.equal(restored.get(blank).cwd, "/tmp/updated workspace");
  const copy = restored.get(blank);
  copy.cwd = "/external";
  assert.equal(restored.get(blank).cwd, "/tmp/updated workspace");
  const beforeClear = restored.get(blank).revision;
  assert.equal(restored.setCwd(blank, ""), true);
  assert.equal(restored.get(blank).cwd, undefined, "clearing removes the folder so the draft starts a No Project thread");
  assert.equal(Object.hasOwn(restored.get(blank), "cwd"), false);
  assert.equal(restored.get(blank).revision, beforeClear + 1);
  restored.setCwd(blank, "");
  assert.equal(restored.get(blank).revision, beforeClear + 1, "clearing an unset folder is not an edit");
  assert.equal(f.reload().get(blank).cwd, undefined);
  assert.equal(Object.hasOwn(JSON.parse(f.raw()).records.find(record => record.id === blank), "cwd"), false);
  assert.equal(restored.setCwd("draft:missing", "/tmp/valid"), false);
});

test("old version-1 drafts remain readable and invalid workspace metadata never replaces storage", () => {
  const record = { id: "draft:legacy", text: "Legacy text", revision: 1, updatedAt: 100 };
  const legacy = fixture(JSON.stringify({ version: 1, records: [record], activeId: record.id }));
  assert.equal(legacy.store.error, "");
  assert.equal(legacy.store.get(record.id).cwd, undefined);
  for (const cwd of [null, 123, "x".repeat(DRAFT_LIMITS.cwd + 1), "/tmp/\u0000bad"]) {
    const raw = JSON.stringify({ version: 1, records: [{ ...record, cwd }], activeId: record.id });
    const f = fixture(raw);
    assert.match(f.store.error, /could not be loaded/);
    assert.equal(f.store.persist(), false);
    assert.equal(f.raw(), raw);
    assert.throws(() => legacy.store.setCwd(record.id, cwd), /invalid or too long/);
    assert.equal(legacy.store.get(record.id).cwd, undefined);
  }
});

test("scoped no-op edits and saves do not mark dirty while positive equal-clock edits, clears, and retry recovery do", () => {
  const f = fixture();
  const writes = [];
  const disposes = [];
  let failNextWrite = false;
  const store = createDraftConversations({
    storage: () => ({
      getItem: () => null,
      setItem() { throw new Error("Legacy storage must not be touched while scoped"); },
    }),
    randomId: () => "scoped-new",
    now: () => 100,
  });

  store.bindScopeAdapter({
    writeSnapshot(snapshot, opts = {}) {
      writes.push({
        snapshot: structuredClone(snapshot),
        markDirty: opts.markDirty,
        deletedIds: [...(opts.deletedIds || [])],
      });
      if (failNextWrite) return { ok: false, error: "Temporary quota error" };
      return { ok: true, error: "" };
    },
    onDispose(id, opts) {
      disposes.push({ id, ...opts });
    },
  }, {
    activeId: null,
    records: [{
      id: "draft:existing",
      text: "Unchanged draft text",
      cwd: "/proj/a",
      title: "Alpha",
      pinOrder: 2,
      revision: 1,
      updatedAt: 100,
    }],
  });

  // Viewing and leaving an unchanged draft must never emit markDirty:true or bump revision.
  assert.equal(store.select("draft:existing"), true);
  assert.equal(store.activeId, "draft:existing");
  assert.equal(writes.at(-1).markDirty, false);
  assert.equal(writes.at(-1).snapshot.activeId, "draft:existing");

  const writesBeforeNoOp = writes.length;
  assert.equal(store.edit("draft:existing", "Unchanged draft text"), true);
  assert.equal(store.setCwd("draft:existing", "/proj/a"), true);
  assert.equal(store.setTitle("draft:existing", "Alpha"), true);
  assert.equal(store.setPinOrder("draft:existing", 2), true);
  assert.equal(store.save("draft:existing"), true);
  assert.equal(store.select(null), true);

  const noOpWrites = writes.slice(writesBeforeNoOp);
  assert.equal(noOpWrites.some(call => call.markDirty === true), false, "no-op edit/meta/save/select must never markDirty");
  assert.equal(store.get("draft:existing").revision, 1);
  assert.equal(store.activeId, null);

  // Positive equal-clock controls: real text/title/pin/cwd changes and explicit clears MUST markDirty.
  assert.equal(store.edit("draft:existing", "Edited at same clock"), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.get("draft:existing").revision, 2);

  assert.equal(store.setTitle("draft:existing", "Beta"), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.get("draft:existing").revision, 3);
  assert.equal(store.setTitle("draft:existing", ""), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.get("draft:existing").title, undefined);

  assert.equal(store.setPinOrder("draft:existing", 5), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.setPinOrder("draft:existing", null), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.get("draft:existing").pinOrder, undefined);

  assert.equal(store.setCwd("draft:existing", "/proj/b"), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.setCwd("draft:existing", ""), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.get("draft:existing").cwd, undefined);

  // Explicit clear of saved text marks dirty with deletedIds.
  assert.equal(store.edit("draft:existing", ""), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.deepEqual(writes.at(-1).deletedIds, ["draft:existing"]);

  // Creating an empty blank draft and calling save() does not mark dirty; adding text and saving does.
  const blankId = store.create();
  const writesBeforeBlankSave = writes.length;
  assert.equal(store.save(blankId), true);
  assert.equal(writes.slice(writesBeforeBlankSave).some(call => call.markDirty === true), false);

  assert.equal(store.edit(blankId, "Fresh draft"), true);
  assert.equal(store.save(blankId), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(writes.at(-1).snapshot.records.find(r => r.id === blankId)?.text, "Fresh draft");

  // Failed dirty edit followed by retry via save() must still carry markDirty:true until persisted.
  failNextWrite = true;
  assert.equal(store.edit(blankId, "Pending retry edit"), true);
  assert.match(store.error, /Temporary quota error/);
  failNextWrite = false;
  assert.equal(store.save(blankId), true);
  assert.equal(writes.at(-1).markDirty, true);
  assert.equal(store.error, "");

  // Removing a saved draft disposes and marks dirty with deletedIds.
  assert.equal(store.remove(blankId, { reason: "discarded" }), true);
  assert.equal(disposes.length, 1);
  assert.equal(disposes[0].id, blankId);
  assert.equal(writes.at(-1).markDirty, true);
  assert.deepEqual(writes.at(-1).deletedIds, [blankId]);

  // Legacy fixture unaffected.
  assert.equal(f.raw(), null);
});

test("scoped remove and empty edit carry version-bounded deletedGuards and submission through write retries", () => {
  const writes = [];
  const disposes = [];
  let failNextWrite = false;
  let clock = 500;
  const store = createDraftConversations({
    storage: () => ({
      getItem: () => null,
      setItem() { throw new Error("Legacy storage must not be touched while scoped"); },
    }),
    randomId: () => "guarded",
    now: () => (clock += 10),
  });

  store.bindScopeAdapter({
    writeSnapshot(snapshot, opts = {}) {
      writes.push({
        snapshot: structuredClone(snapshot),
        markDirty: opts.markDirty,
        deletedIds: [...(opts.deletedIds || [])],
        deletedGuards: opts.deletedGuards ? structuredClone(opts.deletedGuards) : null,
      });
      if (failNextWrite) return { ok: false, error: "Temporary quota error" };
      return { ok: true, error: "" };
    },
    onDispose(id, opts) {
      disposes.push({ id, ...opts });
    },
  }, {
    activeId: "draft:one",
    records: [
      { id: "draft:one", text: "Original v1", revision: 1, updatedAt: 400 },
      { id: "draft:two", text: "Second v3", revision: 3, updatedAt: 450 },
    ],
  });

  const submission = Object.freeze({
    draftId: "draft:one",
    revision: 1,
    updatedAt: 400,
    contentHash: "h1:test-one",
  });
  failNextWrite = true;
  assert.equal(store.remove("draft:one", { reason: "sent", submission }), true);
  assert.equal(disposes.length, 1);
  assert.equal(disposes[0].id, "draft:one");
  assert.equal(disposes[0].reason, "sent");
  assert.equal(disposes[0].revision, 1);
  assert.equal(disposes[0].submission, submission);
  assert.deepEqual(writes.at(-1).deletedGuards, {
    "draft:one": { maxRevision: 1, maxUpdatedAt: 400, contentHash: "h1:test-one" },
  });

  // Retrying persist after a failed write must retain pending deletedGuards.
  failNextWrite = false;
  assert.equal(store.persist(), true);
  assert.deepEqual(writes.at(-1).deletedIds, ["draft:one"]);
  assert.deepEqual(writes.at(-1).deletedGuards, {
    "draft:one": { maxRevision: 1, maxUpdatedAt: 400, contentHash: "h1:test-one" },
  });

  // Clearing a saved draft to empty passes a guard bounded to the pre-clear revision.
  assert.equal(store.edit("draft:two", ""), true);
  assert.deepEqual(writes.at(-1).deletedIds, ["draft:two"]);
  assert.deepEqual(writes.at(-1).deletedGuards, {
    "draft:two": { maxRevision: 3, maxUpdatedAt: 450 },
  });
});
