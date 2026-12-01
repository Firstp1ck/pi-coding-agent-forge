import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeTerminalKey } from "../src/terminal-keys.ts";

test("legacy Alt chords retain the modifier instead of confirming plain bindings", () => {
  assert.equal(decodeTerminalKey("\x1bj"), "alt+j");
  assert.equal(decodeTerminalKey("\x1bk"), "alt+k");
  assert.equal(decodeTerminalKey("\x1b\r"), "alt+enter");
  assert.equal(decodeTerminalKey("\x1b[106;3u"), "alt+j");
  assert.equal(decodeTerminalKey("j"), "j");
  assert.equal(decodeTerminalKey("\r"), "enter");
});

test("modified keys use omp's ctrl-alt-shift-super key ID order", () => {
  for (const [data, expected] of [
    ["\x1b[1;6B", "ctrl+shift+down"],
    ["\x1b[1;8A", "ctrl+alt+shift+up"],
    ["\x1b[106;16u", "ctrl+alt+shift+super+j"],
    ["\x1b[6;8~", "ctrl+alt+shift+pageDown"],
    ["\x1b[27;8;106~", "ctrl+alt+shift+j"],
    ["\x1b[115;197u", "ctrl+s"],
  ]) {
    assert.equal(decodeTerminalKey(data), expected, JSON.stringify(data));
  }
});

test("CSI-u and modifyOtherKeys retain punctuation in Ctrl shortcuts", () => {
  for (const key of "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~") {
    const code = key.codePointAt(0);
    assert.equal(decodeTerminalKey(`\x1b[${code};5u`), `ctrl+${key}`);
    assert.equal(decodeTerminalKey(`\x1b[27;5;${code}~`), `ctrl+${key}`);
  }
  assert.equal(decodeTerminalKey("\x1b[128640;5u"), undefined);
});
