import assert from "node:assert/strict";
import test from "node:test";
import extension, { archWikiRouting } from "../index.ts";

function register() {
  const handlers = new Map();
  const tools = [];
  const commands = [];
  extension({
    on(name, handler) { handlers.set(name, handler); },
    registerTool(tool) { tools.push(tool); },
    registerCommand(name) { commands.push(name); },
  });
  return { beforeStart: handlers.get("before_agent_start"), tools, commands };
}

const noEffects = {
  ui: { notify() { assert.fail("An unrelated prompt must not notify"); } },
  abort() { assert.fail("An unrelated prompt must not abort"); },
};

test("Pi custom continuations skip loaded-skill routing before reading the prompt", async () => {
  const { beforeStart } = register();
  const event = {
    messageType: "custom", systemPrompt: "BASE",
    systemPromptOptions: { skills: [{ name: "arch-linux-local" }] },
    get prompt() { assert.fail("A custom continuation has no user prompt"); },
  };
  assert.equal(await beforeStart(event, noEffects), undefined);
});

test("Pi unrelated user and legacy starts keep their original prompt", async () => {
  const { beforeStart } = register();
  for (const messageType of [undefined, "user"]) {
    const event = { messageType, prompt: "Explain JSON serialization", systemPrompt: "BASE\n\n", systemPromptOptions: { skills: [] } };
    assert.equal(await beforeStart(event, noEffects), undefined);
    assert.equal(event.systemPrompt, "BASE\n\n");
  }
});

test("shared routing ignores unrelated topics without consulting the corpus", async () => {
  assert.equal(await archWikiRouting("Explain JSON serialization", false, noEffects), undefined);
});

test("both hosts share the six public tool names and three user commands", () => {
  const { tools, commands } = register();
  assert.deepEqual(tools.map((tool) => tool.name), ["archwiki_search", "archwiki_read", "archwiki_sections", "archwiki_extract", "archwiki_related", "archwiki_smoke_test"]);
  assert.deepEqual(commands, ["archwiki-status", "archwiki-local-setup", "archwiki-smoke-test"]);
  assert.equal(tools.find((tool) => tool.name === "archwiki_read").parameters.properties.maxChars.minimum, 1000);
});
