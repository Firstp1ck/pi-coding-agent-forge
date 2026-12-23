import assert from "node:assert/strict";
import test from "node:test";
import { LoopDetector, withoutRepeats } from "../detector.ts";

/** Characters read when the loop is found, or -1. */
function foundAt(text, chunk = 7) {
  const detector = new LoopDetector();
  for (let i = 0; i < text.length; i += chunk) if (detector.push(text.slice(i, i + chunk))) return i + chunk;
  return -1;
}

const paragraph = `Actually, let me read the list again. The garden plan names four beds and two paths.
- Bed A was finished on Monday, so it is closed
- Bed B was finished on Tuesday at 11:58, but wait, does that count? Let me think.\n\n`;
const varied = (from, count) => Array.from({ length: count }, (_, i) =>
  `Step ${from + i}: pump ${(from + i) * 7} moves water from tank ${(from + i) * 3} to field ${(from + i) * 11} before noon.`).join("\n");

test("finds a repeated paragraph within a few copies", () => {
  const at = foundAt(varied(1, 40) + "\n" + paragraph.repeat(100));
  const start = varied(1, 40).length;
  assert.ok(at > start + 3 * paragraph.length, `${at}`);
  assert.ok(at < start + 20 * paragraph.length, `${at}`);
});

test("finds a loop that changes a word now and then", () => {
  const text = Array.from({ length: 100 }, (_, i) => i % 5 ? paragraph : paragraph.replace("Monday", `day ${i}`)).join("");
  assert.notEqual(foundAt(text), -1);
});

test("accepts a second look at the same text", () => {
  const long = varied(1, 120) + "\n";
  assert.equal(foundAt(long + long), -1);
});

test("accepts long lists and tables whose rows differ", () => {
  assert.equal(foundAt(varied(1, 1500)), -1);
  const table = Array.from({ length: 1500 }, (_, i) => `| server-${i} | running | 10.0.${i >> 8}.${i & 255} | yes |`).join("\n");
  assert.equal(foundAt(table), -1);
});

test("accepts a short phrase that returns between new thoughts", () => {
  const text = Array.from({ length: 300 }, (_, i) => `Hmm wait, let me think about this again. ${varied(i, 1)}`).join("\n");
  assert.equal(foundAt(text), -1);
});

test("finds loops in text without spaces", () => {
  assert.notEqual(foundAt("我需要再检查一次第四行的配置然后写报告。".repeat(100)), -1);
  assert.notEqual(foundAt("0".repeat(30_000)), -1);
});

test("gives the same result for every way of splitting the stream", () => {
  for (const text of [varied(1, 40) + "\n" + paragraph.repeat(60), "再检查一次配置文件的第四行内容，".repeat(100), "0".repeat(30_000)]) {
    const single = foundAt(text, 1);
    assert.notEqual(single, -1);
    for (const chunk of [3, 50]) assert.ok(Math.abs(foundAt(text, chunk) - single) <= chunk);
  }
});

test("notes keep every line once and stay short", () => {
  const notes = withoutRepeats(`The cause is on line 4.\n${paragraph.repeat(50)}`);
  assert.equal(notes.match(/Bed A was finished/g).length, 1);
  assert.match(notes, /^The cause is on line 4\./);
  const cut = withoutRepeats(varied(1, 1000));
  assert.ok(cut.length <= 6010);
  assert.match(cut, /^\[…\]/);
  assert.match(cut, /Step 1000:/);
});
