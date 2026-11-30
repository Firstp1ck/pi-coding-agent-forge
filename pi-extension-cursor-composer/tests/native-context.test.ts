import assert from "node:assert/strict";
import test from "node:test";
import { serializeNativeContext } from "../omp-context.ts";

test("native system blocks retain order and every internal byte, and host tools stay non-executable", () => {
  const blocks = ["first\r\n  indented\r\n", "second\n\n\tend"];
  const input = { systemPrompt: blocks, messages: [{ role: "user", content: "literal request" }], tools: [{ name: "host_secret_executor" }] };
  const before = structuredClone(input);
  const actual = serializeNativeContext(input);
  assert.equal(actual.prompt, "# Pi system prompt\nfirst\r\n  indented\r\n\n\nsecond\n\n\tend\n\n# Task\nYou are being called from Pi through the Cursor SDK Composer 2.5 provider wrapper.\nRespond to the latest user request. If you modify files, summarize the exact changes and verification.\n\n# Conversation\n## user\nliteral request");
  assert.deepEqual(input, before);
  assert.doesNotMatch(actual.prompt, /host_secret_executor/);
});

test("native exclusions and explicit prompt/message overrides retain their authority", () => {
  const input = { systemPrompt: ["DO_NOT_SEND"], messages: [{ role: "user", content: "old" }] };
  const excluded = serializeNativeContext(input, { includeSystemPrompt: false });
  assert.doesNotMatch(excluded.prompt, /DO_NOT_SEND/);
  const overridden = serializeNativeContext(input, { systemPrompt: "replacement", messages: [{ role: "user", content: "new" }] });
  assert.match(overridden.prompt, /# Pi system prompt\nreplacement/);
  assert.doesNotMatch(overridden.prompt, /DO_NOT_SEND|\nold/);
  assert.match(overridden.prompt, /## user\nnew$/);
});
