import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "bang-test-"));
process.env.HOME = scratch;
process.env.XDG_DATA_HOME = path.join(scratch, "data");
process.env.PI_CODING_AGENT_DIR = path.join(scratch, "agent");
process.env.PI_BANG_AUTOCOMPLETE_RUNTIME_STORE_PATH = path.join(scratch, "runtime.json");
process.env.PI_BANG_AUTOCOMPLETE_INCLUDE_HISTORY = "0";
const { default: register } = await import("../index.ts");
const { adaptOmpProvider } = await import("../omp.ts");
let checks = 0;
function fixture(adapt) {
  const handlers = new Map();
  const commands = new Map();
  const notices = [];
  const delegated = [];
  const base = {
    getSuggestions: async (...args) => { delegated.push(args); return { prefix: "normal", items: [{ value: "native" }] }; },
    getForceFileSuggestions: async (...args) => { delegated.push(args); return { prefix: "file", items: [{ value: "fixture.txt" }] }; },
    applyCompletion: (lines, line, col, item, prefix) => ({ lines: lines.map((text, i) => i === line ? text.slice(0, col - prefix.length) + item.value + text.slice(col) : text), cursorLine: line, cursorCol: col - prefix.length + item.value.length }),
    shouldTriggerFileCompletion: () => false,
    getInlineHint() { assert.equal(this, base); return "native hint"; },
    trySyncSlashCompletion: () => null,
    trySyncModelMentionCompletion: () => ({ kind: "unhandled" }),
    trySyncInlineReplace: () => null,
  };
  let provider;
  const ctx = { ui: { addAutocompleteProvider: f => { provider = f(base); }, notify: message => notices.push(message) } };
  register({ on: (name, fn) => handlers.set(name, fn), events: { on() {} }, registerCommand: (name, command) => commands.set(name, command) }, adapt);
  handlers.get("session_start")({}, ctx);
  const suggest = async text => provider.getSuggestions([text], 0, text.length);
  return { get provider() { return provider; }, suggest, handlers, commands, ctx, notices, delegated };
}
for (const adapt of [undefined, adaptOmpProvider]) {
  const f = fixture(adapt);
  for (const marker of ["!", "!!"]) {
    const result = await f.suggest(marker + "gi");
    assert.equal(result.prefix, marker + "gi");
    assert.ok(result.items.some(item => item.value === marker + "git"));
    checks++;
  }
  f.handlers.get("user_bash")({ command: "bang-fixture --marker alpha" });
  for (const marker of ["!", "!!"]) {
    assert.equal((await f.suggest(marker + "bang-f")).items[0].value, marker + "bang-fixture --marker alpha");
    assert.ok((await f.suggest(marker + "bang-fixture --m")).items.some(item => item.value === "--marker"));
    assert.ok((await f.suggest(marker + "bang-fixture --marker a")).items.some(item => item.value === marker + "bang-fixture --marker alpha"));
    checks += 3;
  }
  await f.suggest("ordinary prompt");
  assert.equal(f.delegated.at(-1)[0][0], "ordinary prompt");
  await f.commands.get("bang-status").handler("", f.ctx);
  assert.match(f.notices.at(-1), /history disabled/);
  if (adapt) {
    const signal = new AbortController().signal;
    const onPartial = () => {};
    await f.provider.getSuggestions(["@fixture"], 0, 8, signal, onPartial);
    assert.equal(f.delegated.at(-1)[3], signal);
    assert.equal(f.delegated.at(-1)[4], onPartial);
    const forced = await f.provider.getForceFileSuggestions(["!!gi"], 0, 4, signal);
    assert.ok(forced.items.some(item => item.value === "!!git"));
    assert.equal((await f.provider.getForceFileSuggestions(["./fix"], 0, 5, signal)).items[0].value, "fixture.txt");
    assert.equal(f.provider.getInlineHint([], 0, 0), "native hint");
    await f.provider.getSuggestions(["!missing-fixture file"], 0, 21, signal, onPartial);
    assert.equal(f.delegated.at(-1)[3], signal);
    assert.equal(f.delegated.at(-1)[4], onPartial);
    checks += 7;
    const aborted = AbortSignal.abort();
    const delegatedBeforeAbort = f.delegated.length;
    assert.equal(await f.provider.getSuggestions(["!gi"], 0, 3, aborted), null);
    assert.equal(await f.provider.getForceFileSuggestions(["!!gi"], 0, 4, aborted), null);
    assert.equal(f.delegated.length, delegatedBeforeAbort);
    checks += 3;
  }
}
const punctuation = fixture(adaptOmpProvider);
punctuation.handlers.get("user_bash")({ command: "bang-fixture --marker alpha!" });
assert.ok((await punctuation.suggest("!bang-fixture --marker alpha!")).items.some(item => item.value === "!bang-fixture --marker alpha!"));
checks++;
fs.writeFileSync(path.join(scratch, ".bash_history"), "bash-history-fixture --bash\n");
fs.writeFileSync(path.join(scratch, ".zsh_history"), ": 1234567890:0;zsh-history-fixture --zsh\n");
fs.mkdirSync(path.join(process.env.XDG_DATA_HOME, "fish"), { recursive: true });
fs.writeFileSync(path.join(process.env.XDG_DATA_HOME, "fish/fish_history"), "- cmd: fish-history-fixture --fish\n  when: 1234567890\n");
for (const enabled of ["0", "1"]) {
  process.env.PI_BANG_AUTOCOMPLETE_INCLUDE_HISTORY = enabled;
  const f = fixture(adaptOmpProvider);
  for (const shell of ["bash", "zsh", "fish"]) {
    const result = await f.suggest("!" + shell + "-history-fixture");
    assert.equal(result.items.some(item => item.value === "!" + shell + "-history-fixture"), enabled === "1");
    checks++;
  }
  fs.appendFileSync(path.join(scratch, ".bash_history"), "refresh-history-fixture\n");
  await f.commands.get("bang-refresh").handler("", f.ctx);
  assert.equal((await f.suggest("!refresh-history-fixture")).items.some(item => item.value === "!refresh-history-fixture"), enabled === "1");
  checks++;
}
const child = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `
import assert from 'node:assert/strict';
import register from ${JSON.stringify(new URL("../index.ts", import.meta.url).href)};
let provider; let start;
register({on:(name,fn)=>{if(name==='session_start')start=fn},events:{on(){}},registerCommand(){}});
start({}, {ui:{addAutocompleteProvider:f=>provider=f({getSuggestions:async()=>null,applyCompletion(){}})}});
const result=await provider.getSuggestions(['!bang-f'],0,7);
assert.equal(result.items[0].value,'!bang-fixture --marker alpha');
const flags=await provider.getSuggestions(['!bang-fixture --m'],0,17);
assert.equal(flags.items[0].value,'--marker');
`], { env: process.env, encoding: "utf8", timeout: 20000 });
assert.equal(child.status, 0, child.stderr);
console.log(`PASS: ${checks + 2} completion, delegation, history, refresh and fresh-process persistence assertions`);
