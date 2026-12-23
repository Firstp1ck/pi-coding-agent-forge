import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import loopGuard, { MAX_CONTINUATIONS, MESSAGE_TYPE } from "../index.ts";
import { isGuarded } from "../scope.ts";

const LOOP = "I should write the report now and save it, wait, let me check line four of the list once more.\n";
const FACT = "The cause is the resolver on line four.\n";

afterEach(() => {
  delete process.env.PI_LOOP_GUARD;
  delete process.env.PI_LOCAL_MODEL_PROVIDERS;
});

function host() {
  const handlers = {};
  const sent = [];
  let aborts = 0;
  let renderer;
  loopGuard({
    on: (name, handler) => { handlers[name] = handler; },
    registerMessageRenderer: (type, render) => { assert.equal(type, MESSAGE_TYPE); renderer = render; },
    sendMessage: (message, options) => sent.push({ message, options }),
  });
  const ctx = { abort: () => { aborts++; }, modelRegistry: { find: () => undefined } };
  /** One reply; returns whether the guard stopped it. */
  const reply = (blocks, provider = "lmstudio") => {
    const before = aborts;
    const partial = { provider, model: "m", content: [] };
    const update = (assistantMessageEvent) => handlers.message_update({ assistantMessageEvent }, ctx);
    blocks.forEach(([type, text], contentIndex) => {
      const block = { type, [type]: "" };
      partial.content.push(block);
      update({ type: `${type}_start`, contentIndex, partial });
      for (let i = 0; i < text.length && aborts === before; i += 9) {
        const delta = text.slice(i, i + 9);
        block[type] += delta;
        update({ type: `${type}_delta`, contentIndex, delta, partial });
      }
    });
    return aborts > before;
  };
  const settle = (aborted) => handlers.agent_settled({ type: "agent_settled", aborted }, ctx);
  return { reply, settle, sent, render: (...args) => renderer(...args) };
}

for (const type of ["thinking", "text"]) {
  test(`stops a loop in ${type} and continues from the notes`, () => {
    const { reply, settle, sent } = host();
    assert.equal(reply([[type, FACT + LOOP.repeat(200)]]), true);
    assert.equal(sent.length, 0, "Pi cannot start a turn before the run has settled");
    settle(true);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].options, { triggerTurn: true });
    assert.equal(sent[0].message.content.split(LOOP.trim()).length, 2);
    assert.ok(sent[0].message.content.includes(FACT.trim()));
  });
}

test("leaves a normal reply and an Escape by the user alone", () => {
  const { reply, settle, sent } = host();
  assert.equal(reply([["thinking", FACT], ["text", "Done."]]), false);
  settle(false);
  assert.equal(reply([["thinking", FACT]]), false);
  settle(true);
  assert.equal(sent.length, 0);
});

test("does not add up repeats from different replies", () => {
  const { reply, settle } = host();
  for (let i = 0; i < 40; i++) {
    assert.equal(reply([["thinking", LOOP.repeat(5)], ["text", LOOP.repeat(5)]]), false);
    settle(false);
  }
});

test("gives up after the limit without starting another turn", () => {
  const { reply, settle, sent } = host();
  for (let i = 0; i <= MAX_CONTINUATIONS; i++) {
    assert.equal(reply([["thinking", LOOP.repeat(200)]]), true);
    settle(true);
  }
  assert.equal(sent.length, MAX_CONTINUATIONS + 1);
  assert.equal(sent.at(-1).options, undefined);
  assert.match(sent.at(-1).message.content, /stopped/);
});

test("a run without a loop restores all attempts", () => {
  const { reply, settle, sent } = host();
  for (let i = 0; i < MAX_CONTINUATIONS * 3; i++) {
    reply([["thinking", LOOP.repeat(200)]]);
    settle(true);
    reply([["text", "Done."]]);
    settle(false);
  }
  assert.ok(sent.every(({ options }) => options?.triggerTurn));
});

test("does not continue a reply that finished before the stop took effect", () => {
  const { reply, settle, sent } = host();
  reply([["text", LOOP.repeat(200)]]);
  settle(false);
  assert.equal(sent.length, 0);
});

test("works on hosts that do not report how a run ended", () => {
  const { reply, settle, sent } = host();
  reply([["text", LOOP.repeat(200)]]);
  settle(undefined);
  assert.equal(sent.length, 1);
});

test("watches local models only, unless told otherwise", () => {
  const { reply } = host();
  const looping = [["thinking", LOOP.repeat(200)]];
  assert.equal(reply(looping, "anthropic"), false);
  process.env.PI_LOOP_GUARD = "all";
  assert.equal(reply(looping, "anthropic"), true);
  process.env.PI_LOOP_GUARD = "off";
  assert.equal(host().reply(looping), false);
});

test("decides which models are local", () => {
  for (const name of ["lmstudio", "ollama", "llama.cpp", "llm-gateway"]) assert.equal(isGuarded(name, undefined, {}), true);
  for (const url of ["http://localhost:8080/v1", "http://127.0.0.1:1234/v1", "http://[::1]:8080"]) assert.equal(isGuarded("mine", url, {}), true);
  for (const url of [undefined, "", "not a url", "https://api.example.com/v1", "https://localhost.example.com", "https://127.0.0.1.example.com"]) assert.equal(isGuarded("mine", url, {}), false);
  const listed = { PI_LOCAL_MODEL_PROVIDERS: "vllm, mine" };
  assert.equal(isGuarded("mine", undefined, listed), true);
  assert.equal(isGuarded("lmstudio", "http://localhost:1234", listed), false);
  assert.equal(isGuarded("lmstudio", "http://localhost:1234", { PI_LOCAL_MODEL_PROVIDERS: "" }), false);
  assert.equal(isGuarded("mine", undefined, { PI_LOOP_GUARD: "OFF", ...listed }), false);
});

test("shows one line and the notes only when expanded", () => {
  const { reply, settle, sent, render } = host();
  reply([["thinking", FACT + LOOP.repeat(200)]]);
  settle(true);
  const theme = { fg: (_color, text) => text };
  const lines = (expanded) => render(sent[0].message, { expanded, outputPad: 1 }, theme).render(120).join("\n");
  assert.match(lines(false), /continued from its notes \(1 of 3\)/);
  assert.ok(!lines(false).includes("resolver"));
  assert.ok(lines(true).includes("resolver"));
});
