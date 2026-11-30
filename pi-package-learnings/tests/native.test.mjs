import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, symlinkSync, existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
const subject = pathToFileURL((process.env.LEARNINGS_PACKAGE || path.resolve(import.meta.dirname, "..")) + path.sep);
const { registerLearnings } = await import(new URL("core.ts", subject));
const { default: native } = await import(new URL("omp.ts", subject));
const scratch = mkdtempSync(path.join(os.tmpdir(), "learnings-tests-"));
const root = path.join(scratch, "archive");
mkdirSync(root);
process.env.LEARNINGS_DIR = root;
process.env.LEARNINGS_ENV = path.join(scratch, "private.env");
writeFileSync(process.env.LEARNINGS_ENV, `LEARNINGS_DIR=${path.join(scratch, "unselected-archive")}\n`);
function fixture(configure = async () => undefined) {
  const tools = new Map(), commands = new Map(), notices = [], hooks = new Map();
  const api = { on: (n, h) => hooks.set(n, h), registerTool: t => tools.set(t.name, t), registerCommand: (n, c) => commands.set(n, c) };
  registerLearnings(api, configure);
  return { tools, commands, notices, hooks, ctx: { hasUI: true, ui: { notify: (...n) => notices.push(n) } }, api };
}
const note = "# Amber route recovery\n\n- Issue: amber route missing.\n- Tried: checked fixture routes.\n- Solution: restored fixture route.\n- Verification: route visible.\n";
writeFileSync(path.join(root, "amber.md"), note);

test("shared tools preserve names, title lookup, details and independent source note bytes", async () => {
  const f = fixture();
  assert.deepEqual([...f.tools.keys()], ["learnings_search", "learnings_read", "learnings_add", "learnings_sync"]);
  const result = await f.tools.get("learnings_read").execute("r", { reference: "Amber route recovery" });
  assert.equal(result.content[0].text, path.join(root, "amber.md") + "\n\n" + note);
  assert.equal(result.details.source, "env");
  const search = await f.tools.get("learnings_search").execute("s", { query: "amber" });
  assert.equal(search.details.matches[0].title, "Amber route recovery");
  for (const name of ["learnings_search", "learnings_read", "learnings_add"]) {
    await assert.rejects(f.tools.get(name).execute("invalid", name === "learnings_search" ? { query: " " } : name === "learnings_read" ? { reference: " " } : { titleOrSlug: " " }), /non-empty/);
  }
  await assert.rejects(f.tools.get("learnings_read").execute("absent", { reference: "absent" }), /not found/);
});

test("read/search/add refuse traversal and symlink escapes without touching private outside sentinel", async () => {
  const f = fixture();
  const outside = path.join(scratch, "outside.md");
  writeFileSync(outside, "PRIVATE_OUTSIDE_SENTINEL\n");
  symlinkSync(outside, path.join(root, "escape.md"));
  for (const reference of ["../outside.md", outside, "escape.md"]) {
    await assert.rejects(f.tools.get("learnings_read").execute("r", { reference }), /escapes|not found/);
  }
  const search = await f.tools.get("learnings_search").execute("s", { query: "PRIVATE_OUTSIDE_SENTINEL" });
  assert.equal(search.details.count, 0);
  await assert.rejects(f.tools.get("learnings_add").execute("a", { titleOrSlug: "escape", issue: "i", tried: "t", solution: "s", verification: "v" }), /escapes/);
  assert.equal(readFileSync(outside, "utf8"), "PRIVATE_OUTSIDE_SENTINEL\n");
});

test("cancelled shared setup leaves private env and archive unchanged", async () => {
  const f = fixture();
  const before = readFileSync(process.env.LEARNINGS_ENV);
  await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
  assert.deepEqual(readFileSync(process.env.LEARNINGS_ENV), before);
  assert.equal(existsSync(path.join(root, "manifest.json")), false);
  assert.match(f.notices.at(-1)[0], /cancelled/);
});

test("native setup drafts choices then cancels without applying; tools use exclusive scheduling", async () => {
  const f = fixture();
  native(f.api);
  assert.equal(f.tools.get("learnings_add").concurrency, "exclusive");
  const answers = [4, 0, "cancel"];
  f.ctx.ui.select = async (_title, rows) => { const answer = answers.shift(); return answer === "cancel" ? undefined : rows[answer]; };
  f.ctx.ui.input = async () => path.join(scratch, "draft-only");
  await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
  assert.equal(existsSync(path.join(scratch, "draft-only")), false);
  assert.match(f.notices.at(-1)[0], /cancelled/);
});

test("missing bash or python reports the dependency before setup writes", async () => {
  const previous = process.env.PATH;
  const bin = path.join(scratch, "bin"); mkdirSync(bin);
  for (const pythonMissing of [false, true]) {
    if (pythonMissing) symlinkSync("/bin/bash", path.join(bin, "bash"));
    process.env.PATH = bin;
    const f = fixture();
    await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
    assert.match(f.notices.at(-1)[0], pythonMissing ? /requires python3/ : /requires bash/);
  }
  process.env.PATH = previous;
});

for (const event of ["session_switch", "session_branch", "session_tree", "session_clear", "session_shutdown"]) {
test(`native ${event} abort prevents a late Apply result from writing setup`, async () => {
  const f = fixture(); native(f.api);
  f.ctx.ui.select = async (_title, rows, options) => {
    f.hooks.get(event)();
    assert.equal(options.signal.aborted, true);
    return rows[8];
  };
  await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
  assert.match(f.notices.at(-1)[0], /cancelled/);
  assert.equal(existsSync(path.join(root, "manifest.json")), false);
});
}

test("native path edits trim before expanding home for archive, env and symlink rows", async () => {
  for (const row of [0, 1, 2]) {
    for (const input of ["  ~/spaced-learnings  ", "~/spaced-learnings "]) {
      const f = fixture(); native(f.api);
      let edited = false;
      f.ctx.ui.select = async (_title, rows) => {
        if (!edited) { edited = true; return rows[row]; }
        const expected = path.join(os.homedir(), "spaced-learnings");
        assert.equal(rows[row], row === 1 ? `Env file: ${expected}` : row === 0 ? `Archive directory: ${expected}` : `Stable symlink: ${path.join(os.homedir(), ".pi/agent/LEARNINGS")} -> ${expected}`);
        return "Cancel";
      };
      f.ctx.ui.input = async () => input;
      await f.commands.get("learnings-setup").handler("--no-timer", f.ctx);
      assert.match(f.notices.at(-1)[0], /cancelled/);
    }
  }
});

test("explicit bare Markdown escape refuses before a matching legitimate note title", async () => {
  const f = fixture();
  writeFileSync(path.join(root, "safe-title.md"), "# Handling escape.md symlinks safely\n\nLegitimate note.\n");
  await assert.rejects(f.tools.get("learnings_read").execute("r", { reference: "escape.md" }), /escapes/);
  assert.equal(readFileSync(path.join(scratch, "outside.md"), "utf8"), "PRIVATE_OUTSIDE_SENTINEL\n");
  const byTitle = await f.tools.get("learnings_read").execute("r", { reference: "Handling escape" });
  assert.match(byTitle.content[0].text, /Legitimate note/);
});
