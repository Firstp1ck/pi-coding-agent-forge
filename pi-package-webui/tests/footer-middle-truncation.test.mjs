import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createGitFooterController,
  setMiddleTruncatedText,
  splitMiddleTruncationText,
} from "../public/git-footer-controller.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const css = await readFile(join(root, "public", "styles.css"), "utf8");

assert.deepEqual(
  { ...splitMiddleTruncationText("/tmp/project") },
  { start: "/tmp/project", end: "" },
  "short paths should remain a single uninterrupted value",
);

const boundary = "x".repeat(22);
assert.deepEqual(
  { ...splitMiddleTruncationText(boundary) },
  { start: boundary, end: "" },
  "the split threshold should leave enough room for the visible prefix",
);

const longPath = "/srv/examples/workspaces/synthetic-project-tests";
const split = { ...splitMiddleTruncationText(longPath) };
assert.equal(split.start + split.end, longPath, "split spans should preserve the complete path text and accessible name");
assert.equal(split.end, "/synthetic-project-tests", "the suffix should preserve the complete final POSIX path component");
assert.ok(split.start.startsWith("/srv/"), "the flexible prefix should contain the path beginning");

const windowsPath = String.raw`C:\Users\Dev\Repos\project-tail-component`;
const windowsSplit = { ...splitMiddleTruncationText(windowsPath) };
assert.equal(windowsSplit.end, String.raw`\project-tail-component`, "the suffix should preserve the complete final Windows path component");
assert.equal(windowsSplit.start + windowsSplit.end, windowsPath, "Windows split spans should preserve the complete path");

const trailingSeparatorsPath = "/mnt/data/project-tail-component///";
const trailingSeparatorsSplit = { ...splitMiddleTruncationText(trailingSeparatorsPath) };
assert.equal(trailingSeparatorsSplit.end, "/project-tail-component///", "trailing separators should remain attached to the final component");
assert.equal(trailingSeparatorsSplit.start + trailingSeparatorsSplit.end, trailingSeparatorsPath, "trailing-separator paths should reconstruct exactly");
assert.deepEqual(
  { ...splitMiddleTruncationText(longPath, 0) },
  { start: longPath, end: "" },
  "a disabled suffix should fall back to the untouched value",
);

const unicodeBoundaryPath = `/long/prefix/${"x".repeat(20)}😀${"y".repeat(15)}`;
const unicodeSplit = { ...splitMiddleTruncationText(unicodeBoundaryPath) };
assert.equal(unicodeSplit.start + unicodeSplit.end, unicodeBoundaryPath, "Unicode paths should reconstruct exactly");
assert.ok(unicodeSplit.end.includes("😀"), "the suffix split should preserve an astral character at the boundary");
assert.doesNotMatch(unicodeSplit.start, /[\uD800-\uDBFF]$/, "the prefix should not end with an unpaired high surrogate");
assert.doesNotMatch(unicodeSplit.end, /^[\uDC00-\uDFFF]/, "the suffix should not begin with an unpaired low surrogate");

// Behavioral DOM checks with minimal stub (plus negative controls).
function makeNode(tag, className = "", text) {
  const classes = new Set(String(className || "").split(/\s+/).filter(Boolean));
  const attrs = new Map();
  const node = {
    tagName: tag.toUpperCase(),
    children: [],
    _text: text !== undefined ? String(text) : "",
    classList: {
      add: (...c) => c.forEach((x) => x && classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      contains: (c) => classes.has(c),
      toggle: (c, f) => (f ? classes.add(c) : classes.delete(c)),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    addEventListener() {},
    append(...items) { this.children.push(...items.filter(Boolean)); },
    replaceChildren(...items) { this.children = items.filter(Boolean); this._text = ""; },
    get textContent() { return this.children.length ? this.children.map((c) => c.textContent).join("") : this._text; },
    set textContent(v) { this.children = []; this._text = String(v ?? ""); },
    querySelector(sel) {
      const cls = sel.replace(/^\./, "");
      for (const child of this.children) {
        if (child.classList.contains(cls)) return child;
        const nested = child.querySelector?.(sel);
        if (nested) return nested;
      }
      return null;
    },
  };
  return node;
}

// 1. setMiddleTruncatedText: short unsplit vs long split.
const valueNode = makeNode("span", "footer-meta-value");
setMiddleTruncatedText(valueNode, longPath, undefined, makeNode);
assert.equal(valueNode.classList.contains("middle-truncate-value"), true);
assert.equal(valueNode.children.length, 2);
assert.equal(valueNode.children[0].classList.contains("middle-truncate-start"), true);
assert.equal(valueNode.children[1].classList.contains("middle-truncate-end"), true);
assert.equal(valueNode.textContent, longPath);

setMiddleTruncatedText(valueNode, "/tmp/short", undefined, makeNode);
assert.equal(valueNode.classList.contains("middle-truncate-value"), false, "short unsplit CWD values should retain end-ellipsis fallback");
assert.equal(valueNode.textContent, "/tmp/short");

// 2. Fallback TUI footer middle-truncates its CWD.
const controller = createGitFooterController({
  make: makeNode,
  getActiveTab: () => ({ id: "t1", title: "T1", cwd: longPath }),
});
const tuiLine = controller.renderTuiLine({ cwd: longPath, message: "ready" });
const tuiCwd = tuiLine.querySelector(".footer-tui-cwd");
assert.ok(tuiCwd);
assert.equal(tuiCwd.classList.contains("middle-truncate-value"), true, "fallback TUI footer should middle-truncate its CWD");

// 3. Enhanced git footer middle-truncates ONLY its CWD chip (negative control: git chip does not).
const cwdMeta = controller.renderPayloadMeta(
  { key: "cwd", label: "cwd", value: longPath },
  { id: "t1", title: "T1" },
  { main: [], meta: [] },
);
assert.equal(cwdMeta.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), true, "enhanced git footer should middle-truncate CWD");

const gitMeta = controller.renderPayloadMeta(
  { key: "git", label: "git", value: longPath },
  { id: "t1", title: "T1" },
  { main: [], meta: [] },
);
assert.equal(gitMeta.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), false, "negative control: enhanced git footer must NOT middle-truncate non-CWD chips");

// 4. Dynamic in-place CWD updates retain structured middle truncation.
controller.updateChipNodeValue(cwdMeta, { key: "cwd", label: "cwd", value: "/tmp/short" }, ".footer-meta-value");
assert.equal(cwdMeta.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), false);
controller.updateChipNodeValue(cwdMeta, { key: "cwd", label: "cwd", value: longPath }, ".footer-meta-value");
assert.equal(cwdMeta.querySelector(".footer-meta-value").classList.contains("middle-truncate-value"), true, "dynamic CWD updates should retain structured middle truncation");

assert.match(
  css,
  /\.middle-truncate-start \{[\s\S]*?flex:\s*0 1 auto;[\s\S]*?min-width:\s*6ch;[\s\S]*?text-overflow:\s*ellipsis[\s\S]*?\.middle-truncate-end \{[\s\S]*?flex:\s*0 0 auto/,
  "responsive styling should keep split path parts contiguous until the prefix must shrink, then preserve the suffix",
);

console.log("footer-middle-truncation.test.mjs passed");
