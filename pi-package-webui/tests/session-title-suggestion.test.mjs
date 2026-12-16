import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  SessionTitleSuggestionError,
  TITLE_SUGGESTION_DRAFT_MAX_CHARS,
  TITLE_SUGGESTION_EXCERPT_MAX_CHARS,
  TITLE_SUGGESTION_MAX_MESSAGES,
  TITLE_SUGGESTION_MESSAGE_MAX_CHARS,
  buildTitleExcerpt,
  createSessionTitleSuggester,
  normalizeSuggestedTitle,
  suggestSessionTitle,
  visibleUserText,
} from "../lib/server/session-title-suggestion.mjs";
import { formatCitations } from "../public/assistant-citations.mjs";

const CONFIGURED = {
  configured: true,
  enabled: false,
  model: { provider: "stub", modelId: "stub-model", thinkingLevel: "low" },
};

const user = (content) => ({ role: "user", content, timestamp: 1 });

function stubRuntime(reply = { stopReason: "stop", content: [{ type: "text", text: "Fix login redirect" }] }) {
  const calls = [];
  const model = { provider: "stub", id: "stub-model", reasoning: false };
  return {
    calls,
    runtime: {
      getModel(provider, modelId) {
        calls.push({ getModel: [provider, modelId] });
        return provider === "stub" && modelId === "stub-model" ? model : undefined;
      },
      async completeSimple(selected, context, options) {
        calls.push({ model: selected, context, options });
        return typeof reply === "function" ? reply(context, options) : reply;
      },
    },
  };
}

function suggester({ preferences = CONFIGURED, runtime, timeoutMs } = {}) {
  return createSessionTitleSuggester({
    readPreferences: async () => preferences,
    getModelRuntime: async () => runtime,
    ...(timeoutMs ? { timeoutMs } : {}),
  });
}

async function rejectsWith(promise, code) {
  await assert.rejects(promise, (error) => {
    assert.ok(error instanceof SessionTitleSuggestionError, `expected SessionTitleSuggestionError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

test("sends only bounded user text from a conversation", async () => {
  const { runtime, calls } = stubRuntime();
  const secret = "sk-test-assistant-secret";
  const typed = "Please fix the login redirect";
  const withAttachments = `${typed}\n\nAttached files:\n- 1. shot.png (image/png, 2 KB): sent inline and saved at C:/Users/someone/private/shot.png\n- 2. log.txt (text/plain, 1 KB): saved at /home/someone/private/log.txt`;
  const withCitation = formatCitations(["Compare ", { text: "assistant quoted words", comment: "my note", message: 1, start: 0, end: 5 }, " with the spec"]);
  const messages = [
    { role: "custom", customType: "firstpick:session-summary-context", content: "hidden summary context", display: false },
    user([{ type: "text", text: withAttachments }, { type: "image", data: "aGVsbG8=", mimeType: "image/png" }]),
    { role: "assistant", content: [{ type: "text", text: `Answer with ${secret}` }, { type: "toolCall", name: "bash", arguments: { command: "cat .env" } }] },
    { role: "toolResult", toolName: "bash", content: [{ type: "text", text: "TOKEN=abc" }] },
    { type: "message", message: user(withCitation) },
    user(`<skill name="review" location="/skills/review/SKILL.md">\nSkill body that must stay local\n</skill>\n\nreview the parser`),
    { role: "compactionSummary", summary: "compacted history" },
    user("Please inspect the attached file(s).\n\nAttached files:\n- 1. a.txt (text/plain, 1 B): saved at /tmp/a.txt"),
  ];
  const title = await suggester({ runtime })({ messages });
  assert.equal(title, "Fix login redirect");
  const call = calls.find((entry) => entry.context);
  assert.equal(call.context.messages.length, 1);
  assert.equal(call.context.messages[0].role, "user");
  assert.deepEqual(call.context.messages[0].content.map((part) => part.type), ["text"]);
  const sent = call.context.messages[0].content[0].text;
  assert.equal(sent, [
    "Message 1:\nPlease fix the login redirect",
    "Message 2:\nCompare with the spec",
    "Message 3:\nreview the parser",
  ].join("\n\n"));
  for (const excluded of [secret, "TOKEN=abc", "cat .env", "private", "shot.png", "assistant quoted words", "my note", "Skill body", "hidden summary", "compacted", "inspect the attached"]) {
    assert.ok(!sent.includes(excluded), `payload must exclude ${excluded}`);
    assert.ok(!call.context.systemPrompt.includes(excluded));
  }
  assert.equal(call.options.maxRetries, 0);
  assert.equal(call.options.cacheRetention, "none");
  assert.equal(call.options.reasoning, undefined, "non-reasoning models get no reasoning level");
  assert.ok(call.options.signal instanceof AbortSignal);
});

test("enforces exact content limits", () => {
  const long = "a".repeat(TITLE_SUGGESTION_MESSAGE_MAX_CHARS + 50);
  const one = buildTitleExcerpt({ messages: [user(long)] });
  const body = one.text.slice("Message 1:\n".length);
  assert.equal(body.length, TITLE_SUGGESTION_MESSAGE_MAX_CHARS);
  assert.ok(body.endsWith("…"));

  const exact = "b".repeat(TITLE_SUGGESTION_MESSAGE_MAX_CHARS);
  assert.equal(buildTitleExcerpt({ messages: [user(exact)] }).text, `Message 1:\n${exact}`);

  const many = Array.from({ length: 20 }, (_, index) => user(`${index}:${"c".repeat(300)}`));
  const bounded = buildTitleExcerpt({ messages: many });
  assert.ok(bounded.text.length <= TITLE_SUGGESTION_EXCERPT_MAX_CHARS, `excerpt ${bounded.text.length} exceeds cap`);
  assert.ok(bounded.messageCount <= TITLE_SUGGESTION_MAX_MESSAGES);
  assert.ok(bounded.text.startsWith("Message 1:\n0:"), "earliest messages come first");
  assert.ok(!bounded.text.includes("19:"));

  const draft = buildTitleExcerpt({ draftText: "d".repeat(TITLE_SUGGESTION_DRAFT_MAX_CHARS * 3) });
  assert.equal(draft.text.length, "Draft:\n".length + TITLE_SUGGESTION_DRAFT_MAX_CHARS);
});

test("sends an explicit draft excerpt without messages", async () => {
  const { runtime, calls } = stubRuntime();
  const draft = formatCitations(["Plan the release notes ", { text: "quoted answer", comment: "", message: 0, start: 0, end: 3 }]);
  assert.equal(await suggester({ runtime })({ draftText: `${draft}\n\nAttached files:\n- 1. n.md (text/markdown, 1 KB): saved at /x/n.md` }), "Fix login redirect");
  const sent = calls.find((entry) => entry.context).context.messages[0].content[0].text;
  assert.equal(sent, "Draft:\nPlan the release notes");
});

test("rejects ambiguous, missing and empty sources before any model access", async () => {
  const { runtime, calls } = stubRuntime();
  const suggest = suggester({ runtime });
  await rejectsWith(suggest({ messages: [user("x")], draftText: "y" }), "invalid_request");
  await rejectsWith(suggest({}), "invalid_request");
  await rejectsWith(suggest({ messages: "not an array" }), "invalid_request");
  await rejectsWith(suggest({ draftText: 42 }), "invalid_request");
  await rejectsWith(suggest({ messages: [] }), "no_user_text");
  await rejectsWith(suggest({ messages: [{ role: "assistant", content: "only assistant" }] }), "no_user_text");
  await rejectsWith(suggest({ draftText: "   \n" }), "no_user_text");
  assert.equal(calls.length, 0);
});

test("missing configuration fails without a model request", async () => {
  const { runtime, calls } = stubRuntime();
  await rejectsWith(suggester({ preferences: { configured: false, model: CONFIGURED.model }, runtime })({ messages: [user("hello")] }), "not_configured");
  const unreadable = createSessionTitleSuggester({
    readPreferences: async () => { throw new Error("Cannot read /home/someone/.pi/agent/session-summary.json"); },
    getModelRuntime: async () => runtime,
  });
  await assert.rejects(unreadable({ messages: [user("hello")] }), (error) => {
    assert.equal(error.code, "config_unreadable");
    assert.ok(!error.message.includes("someone"));
    return true;
  });
  assert.equal(calls.length, 0);
});

test("explicit requests work while automatic summaries are disabled", async () => {
  const { runtime } = stubRuntime();
  assert.equal(await suggester({ preferences: { ...CONFIGURED, enabled: false, title: { enabled: false } }, runtime })({ messages: [user("hello")] }), "Fix login redirect");
});

test("an unavailable model or runtime is reported without details", async () => {
  const { runtime, calls } = stubRuntime();
  await rejectsWith(suggester({ preferences: { ...CONFIGURED, model: { provider: "gone", modelId: "x", thinkingLevel: "low" } }, runtime })({ messages: [user("hello")] }), "model_unavailable");
  const failing = createSessionTitleSuggester({ readPreferences: async () => CONFIGURED, getModelRuntime: async () => { throw new Error("auth.json is corrupt"); } });
  await rejectsWith(failing({ messages: [user("hello")] }), "model_unavailable");
  assert.equal(calls.filter((entry) => entry.context).length, 0);
});

test("upstream errors and provider-side aborts never leak prompt or error text", async () => {
  const leaky = "Message 1: confidential plan";
  for (const reply of [
    { stopReason: "error", errorMessage: leaky, content: [] },
    { stopReason: "aborted", content: [] },
    () => { throw new Error(`400 Bad Request: ${leaky}`); },
  ]) {
    const { runtime } = stubRuntime(reply);
    await assert.rejects(suggester({ runtime })({ messages: [user("confidential plan")] }), (error) => {
      assert.equal(error.code, "upstream_failed");
      assert.ok(!error.message.includes("confidential"));
      return true;
    });
  }
  const { runtime } = stubRuntime({ stopReason: "stop", content: [{ type: "text", text: "  \n" }] });
  await rejectsWith(suggester({ runtime })({ messages: [user("hello")] }), "empty_title");
});

test("caller abort stops the request promptly even if the model ignores the signal", async () => {
  const { runtime } = stubRuntime(() => new Promise(() => {}));
  const controller = new AbortController();
  const pending = suggester({ runtime })({ messages: [user("hello")], signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await rejectsWith(pending, "aborted");

  const early = new AbortController();
  early.abort();
  await rejectsWith(suggester({ runtime })({ messages: [user("hello")], signal: early.signal }), "aborted");
});

test("the timeout bounds runtime setup and model calls", async () => {
  const { runtime } = stubRuntime(() => new Promise(() => {}));
  const started = Date.now();
  await rejectsWith(suggester({ runtime, timeoutMs: 40 })({ messages: [user("hello")] }), "timeout");
  const hangingSetup = createSessionTitleSuggester({ readPreferences: async () => CONFIGURED, getModelRuntime: () => new Promise(() => {}), timeoutMs: 40 });
  await rejectsWith(hangingSetup({ messages: [user("hello")] }), "timeout");
  assert.ok(Date.now() - started < 2_000);
});

test("normalizes model replies into a short title", () => {
  assert.equal(normalizeSuggestedTitle("\"Fix login redirect.\"\nBecause ..."), "Fix login redirect");
  assert.equal(normalizeSuggestedTitle("Title: **Parser review**"), "Parser review");
  assert.equal(normalizeSuggestedTitle("x".repeat(80)).length, 44);
  assert.equal(normalizeSuggestedTitle(""), undefined);
  assert.equal(visibleUserText("a\u0000b  \n c"), "a b c");
});

test("works through the installed SDK ModelRuntime with no live tabs", async (t) => {
  assert.equal(typeof ModelRuntime.create, "function");
  for (const method of ["getModel", "completeSimple"]) assert.equal(typeof ModelRuntime.prototype[method], "function");

  const requests = [];
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => {
      requests.push({ url: request.url, auth: request.headers.authorization, body: JSON.parse(body) });
      response.writeHead(200, { "content-type": "text/event-stream" });
      const chunk = (delta, finish = null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "stub-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      response.end(`${chunk({ role: "assistant", content: "Stub endpoint title" })}${chunk({}, "stop")}data: [DONE]\n\n`);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = await mkdtemp(join(tmpdir(), "webui-title-sdk-"));
  t.after(async () => {
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true });
  });
  const modelsPath = join(dir, "models.json");
  await writeFile(modelsPath, JSON.stringify({
    providers: {
      stub: {
        baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
        api: "openai-completions",
        apiKey: "stub-test-key",
        models: [{ id: "stub-model" }],
      },
    },
  }));
  const suggest = createSessionTitleSuggester({
    readPreferences: async () => CONFIGURED,
    getModelRuntime: ({ signal }) => ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath, allowModelNetwork: false, signal }),
    timeoutMs: 10_000,
  });
  const title = await suggest({ messages: [user("Investigate flaky upload test"), { role: "assistant", content: [{ type: "text", text: "assistant-only words" }] }] });
  assert.equal(title, "Stub endpoint title");
  assert.equal(requests.length, 1);
  assert.equal(requests[0].auth, "Bearer stub-test-key");
  const serialized = JSON.stringify(requests[0].body.messages);
  assert.ok(serialized.includes("Investigate flaky upload test"));
  assert.ok(!serialized.includes("assistant-only words"));
  const roles = requests[0].body.messages.map((message) => message.role);
  assert.ok(roles.every((role) => role === "system" || role === "developer" || role === "user"), `unexpected roles ${roles}`);
  assert.equal(requests[0].body.messages.filter((message) => message.role === "user").length, 1);
});

test("the default export validates input before reading user settings", async () => {
  await rejectsWith(suggestSessionTitle({}), "invalid_request");
  await rejectsWith(suggestSessionTitle({ messages: [] }), "no_user_text");
});
