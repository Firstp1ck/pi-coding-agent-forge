import assert from "node:assert/strict";
import { test } from "node:test";
import { formatCitations, parseCitations } from "../public/assistant-citations.mjs";

const quote = { text: "line one\n\nline two", comment: "", message: 3, start: 7, end: 23 };

test("multiple independent excerpts and comments round trip with surrounding draft text", () => {
  const second = { ...quote, comment: "Explain </assistant_citations> & <script>." };
  const parts = ["Compare ", quote, " with ", second, " now."];
  const prompt = formatCitations(parts);
  assert.ok(prompt.startsWith("Compare [assistant-quote-1] with [assistant-quote-2] now."));
  assert.equal(prompt.match(/<\/assistant_citations>/g).length, 1);
  assert.deepEqual(parseCitations(prompt), parts);
  assert.deepEqual(parseCitations(formatCitations(["", second, ""])), ["", second, ""]);
  assert.equal(formatCitations(["just ", "text"]), "just text");
});

test("malformed, partial and oversized citations stay visible as ordinary text", () => {
  const valid = formatCitations([quote]);
  for (const prompt of [
    "[assistant-quote-1]",
    valid.slice(0, -1),
    valid.replace("[assistant-quote-1]", "[assistant-quote-2]"),
    valid.replace('"message":3', '"message":-1'),
    valid.replace('"start":7', '"start":99'),
    valid.replace('"comment":""', '"comment":null'),
    formatCitations([{ ...quote, text: "a".repeat(8001) }]),
    formatCitations([{ ...quote, comment: "a".repeat(8001) }]),
  ]) assert.equal(parseCitations(prompt), null);
});
