import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { registerCd, type CreateTargetSession, type SwitchTargetSession } from "../core.ts";

function fixture(create: CreateTargetSession, result: "ok" | "cancel" | "throw" = "ok", switcher?: SwitchTargetSession) {
  const root = mkdtempSync(join(tmpdir(), "cd-test-"));
  const source = join(root, "source"), target = join(root, "target with spaces");
  mkdirSync(source); mkdirSync(target);
  const sourceFile = join(root, "source.jsonl");
  writeFileSync(sourceFile, "ORIGINAL_TRANSCRIPT");
  process.env.PI_CD_HISTORY_STORE_PATH = join(root, "history.json");
  const events = new Map<string, any>();
  const statuses: string[] = [];
  const commands = new Map<string, any>(), notices: { text: string; type: string }[] = [];
  let selection: number | undefined, switched: string | undefined;
  const ctx = {
    cwd: source, hasUI: true, waitForIdle: async () => {},
    sessionManager: { getSessionFile: () => sourceFile, getLeafId: (): string | null => "selected-live-leaf", buildSessionContext: () => ({ messages: ["ORIGINAL_TRANSCRIPT"] }) },
    ui: { notify: (text: string, type: string) => notices.push({ text, type }), setStatus: (_key: string, text: string) => statuses.push(text),
      confirm: async () => true, select: async (_title: string, items: string[]) => selection === undefined ? undefined : items[selection] },
    switchSession: async (file: string) => {
      if (result === "throw") throw new Error("fixture switch failure");
      if (result === "ok") switched = file;
      return { cancelled: result === "cancel" };
    },
  };
  const api = { on: (name: string, handler: any) => events.set(name, handler), registerCommand: (name: string, command: any) => commands.set(name, command) };
  let syncSession!: ReturnType<typeof registerCd>;
  const load = () => {
    syncSession = registerCd(api as any, create, switcher);
    events.get("session_start")({}, ctx);
  };
  load();
  return { root, source, target, notices, statuses, ctx, load, commands, events, sync: (cwd: string) => syncSession(cwd, ctx.ui), select: (index?: number) => { selection = index; },
    switched: () => switched, invoke: (args: string) => commands.get("cd").handler(args, ctx),
    history: () => JSON.parse(readFileSync(process.env.PI_CD_HISTORY_STORE_PATH!, "utf8")) };
}

test("awaits persisted fork before switching and records only committed visits", async () => {
  let finish!: (file: string) => void;
  const f = fixture(async source => { assert.ok(source); return new Promise(resolve => { finish = resolve; }); });
  const pending = f.invoke(f.target);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.switched(), undefined);
  finish("persisted-target.jsonl");
  await pending;
  assert.equal(f.switched(), "persisted-target.jsonl");
  assert.equal(f.history().history[0].path, f.target);
});

for (const outcome of ["cancel", "throw"] as const) {
  test(`${outcome} preserves transcript and does not record a visit or success`, async () => {
    const f = fixture(async () => "target.jsonl", outcome);
    await f.invoke(`--add project "${f.target}"`);
    const before = f.history();
    await f.invoke("project");
    assert.deepEqual(f.history(), before);
    assert.equal(f.switched(), undefined);
    assert.ok(!f.notices.some(n => n.text.startsWith("cd →")));
    assert.match(f.notices.at(-1)!.text, outcome === "cancel" ? /cancelled/ : /failed to switch/);
    assert.equal(readFileSync(join(f.root, "source.jsonl"), "utf8"), "ORIGINAL_TRANSCRIPT");
  });
}

test("fork failure cannot silently replace the conversation with an empty session", async () => {
  const f = fixture(async () => { throw new Error("fixture fork failure"); });
  await f.invoke(f.target);
  assert.equal(f.switched(), undefined);
  assert.match(f.notices.at(-1)!.text, /failed to create target session.*fixture fork failure/);
});

test("relative aliases, quoted paths, ranking, picker cancellation and reload retain version 1", async () => {
  const f = fixture(async () => "target.jsonl");
  await f.invoke('--add project "../target with spaces"');
  assert.equal(f.history().aliases.project, f.target);
  const items = f.commands.get("cd").getArgumentCompletions("");
  assert.equal(items[0].value, "project");
  const before = f.history();
  await f.invoke("");
  assert.deepEqual(f.history(), before);
  f.select(0); await f.invoke("");
  assert.equal(f.history().history[0].path, f.target);
  f.load();
  assert.equal(f.commands.get("cd").getArgumentCompletions("project")[0].value, "project");
  await f.commands.get("cd-refresh").handler("", f.ctx);
  assert.match(f.notices.at(-1)!.text, /Reloaded/);
  await f.invoke(`"${f.target}"`);
  assert.equal(f.history().version, 1);
  await f.invoke(".");
  assert.match(f.notices.at(-1)!.text, /Already in/);
  f.select(); await f.invoke("no-such-directory-zzzz");
  assert.match(f.notices.at(-1)!.text, /no directory or alias matched/);
});

test("empty sessions use the empty factory, while unpersisted context is refused", async () => {
  let received: string | undefined = "not-called";
  const f = fixture(async source => { received = source; return "empty.jsonl"; });
  f.ctx.sessionManager.getSessionFile = () => undefined as any;
  f.ctx.sessionManager.buildSessionContext = () => ({ messages: [] });
  await f.invoke(f.target);
  assert.equal(received, undefined);
  assert.equal(f.switched(), "empty.jsonl");

  const lost = fixture(async () => { throw new Error("must not be called"); });
  lost.ctx.sessionManager.getSessionFile = () => undefined as any;
  await lost.invoke(lost.target);
  assert.equal(lost.switched(), undefined);
  assert.match(lost.notices.at(-1)!.text, /not persisted; refusing to discard/);
});


test("committed callbacks can use a replacement UI after the old context becomes stale", async () => {
  const f = fixture(async () => "target.jsonl", "ok", async (ctx, _file, committed) => {
    const nextUi = ctx.ui;
    Object.defineProperty(ctx, "ui", { get: () => { throw new Error("stale command context"); } });
    committed(nextUi);
    return { cancelled: false };
  });
  await f.invoke(f.target);
  assert.equal(f.history().history[0].path, f.target);
  assert.ok(f.notices.some(n => n.text.startsWith("cd →")));
});


test("passes the live selected leaf, including null root, across the async factory boundary", async () => {
  const leaves: (string | null)[] = [];
  const f = fixture(async (_source, _cwd, leaf) => { leaves.push(leaf); return "target.jsonl"; });
  await f.invoke(f.target);
  f.ctx.sessionManager.getLeafId = () => null;
  await f.invoke(f.target);
  assert.deepEqual(leaves, ["selected-live-leaf", null]);
});

test("committed completion cwd and external session sync use target children and parent", async () => {
  const f = fixture(async () => "target.jsonl");
  const deep = join(f.target, "deep"); mkdirSync(deep);
  mkdirSync(join(f.source, "only-source")); mkdirSync(join(deep, "only-target"));
  f.events.get("session_start")({}, f.ctx);
  await f.invoke(deep);
  let items = f.commands.get("cd").getArgumentCompletions("");
  assert.ok(items.some((x: any) => x.value === "only-target"));
  assert.ok(!items.some((x: any) => x.value === "only-source"));
  assert.equal(items.find((x: any) => x.value === "..").description, f.target);
  assert.ok(f.commands.get("cd").getArgumentCompletions("--add child ").some((x: any) => x.label === "only-target"));
  f.sync(f.source);
  items = f.commands.get("cd").getArgumentCompletions("");
  assert.ok(items.some((x: any) => x.value === "only-source"));
  assert.ok(!items.some((x: any) => x.value === "only-target"));
  assert.equal(f.statuses.at(-1), `cwd ${f.source}`);
});

for (const name of ["O'Brien", "team's docs", 'literal"quote', "dir\\back"]) {
  test(`literal completion value and quoted fallback preserve ${JSON.stringify(name)}`, async () => {
    const visited: string[] = [];
    const f = fixture(async (_source, cwd) => { visited.push(cwd); return "target.jsonl"; });
    const target = join(f.source, name); mkdirSync(target);
    const completion = f.commands.get("cd").getArgumentCompletions("").find((x: any) => x.value === name);
    assert.ok(completion);
    await f.invoke(completion.value);
    await f.invoke('"' + name.replace(/["\\]/g, char => "\\" + char) + '"');
    assert.deepEqual(visited, [target, target]);
  });
}
