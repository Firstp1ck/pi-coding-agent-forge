import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import { ModelRuntime, SessionManager, SettingsManager, createAgentSession } from "@earendil-works/pi-coding-agent";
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

// Use the browser composer itself, not a copy, so a change to its output shape
// shows up here. public/app.js is a classic script and cannot be imported.
function loadComposer() {
  const source = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  const take = (name) => {
    const match = source.match(new RegExp(`\\nfunction ${name}\\([^)]*\\) \\{\\n[\\s\\S]*?\\n\\}\\n`));
    assert.ok(match, `public/app.js must define ${name}`);
    return match[0];
  };
  return new Function(`${take("formatBytes")}${take("composeMessageWithAttachments")}return composeMessageWithAttachments;`)();
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A blank RGB PNG; large ones make the SDK resize and add a coordinate hint. */
function blankPng(width, height) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = Buffer.alloc((1 + width * 3) * height);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(rows)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Send one prompt through a real SDK AgentSession backed by an in-process faux
 * provider and return the user message the provider received. No credential,
 * network or user profile is touched.
 */
async function capturedSdkUserMessage(t, text, images) {
  const dir = await mkdtemp(join(tmpdir(), "webui-title-capture-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const faux = fauxProvider({ provider: "webui-title-capture", models: [{ id: "capture", input: ["text", "image"] }] });
  let captured;
  faux.setResponses([(context) => {
    captured = context.messages.filter((message) => message.role === "user");
    return fauxAssistantMessage("ok");
  }]);
  const modelRuntime = await ModelRuntime.create({ authPath: join(dir, "auth.json"), modelsPath: null, allowModelNetwork: false });
  modelRuntime.registerNativeProvider(faux.provider);
  const { session } = await createAgentSession({
    cwd: dir,
    agentDir: dir,
    modelRuntime,
    model: faux.getModel(),
    noTools: "all",
    sessionManager: SessionManager.inMemory(dir),
    settingsManager: SettingsManager.inMemory({}),
  });
  t.after(() => session.dispose?.());
  await session.prompt(text, { images });
  assert.equal(captured?.length, 1, "the faux provider saw exactly one user message");
  const stored = session.messages.filter((message) => message.role === "user");
  assert.deepEqual(stored.map((message) => message.content.filter((part) => part.type === "text")), captured.map((message) => message.content.filter((part) => part.type === "text")));
  return captured[0];
}

const PRIVATE_DIR = "C:/Users/someone/AppData/Local/Temp/pi-webui-uploads/0b6f";
const uploaded = (id, name, mimeType, size) => ({ id, name, mimeType, size, path: `${PRIVATE_DIR}/${name}` });

test("strips the composed attachment list and SDK image hints from a real captured prompt", async (t) => {
  const compose = loadComposer();
  const large = blankPng(3000, 2000).toString("base64");
  const small = blankPng(8, 8).toString("base64");
  const typed = formatCitations(["Why does the chart overflow ", { text: "quoted assistant layout", comment: "my private note", message: 2, start: 0, end: 7 }, " on mobile?"]);
  const files = [
    uploaded("a", "screenshot-wide.png", "image/png", 2_400_000),
    uploaded("b", "second.png", "image/png", 2_400_000),
    uploaded("c", "icon-as-png.ico", "image/x-icon", 120),
    uploaded("d", "broken.bmp", "image/bmp", 10),
    uploaded("e", "server.log", "text/plain", 900),
  ];
  const composed = compose(typed, files, new Set(["a", "b", "c", "d"]));
  assert.match(composed, /\n\nAttached files:\n- 1\. screenshot-wide\.png \(image\/png, 2\.29 MB\): sent inline and saved at C:\/Users\/someone\//);
  const message = await capturedSdkUserMessage(t, composed, [
    { type: "image", data: large, mimeType: "image/png" },
    { type: "image", data: large, mimeType: "image/png" },
    { type: "image", data: small, mimeType: "image/x-icon" },
    { type: "image", data: Buffer.from("not an image").toString("base64"), mimeType: "image/bmp" },
  ]);
  const captured = message.content.find((part) => part.type === "text").text;
  // Guard the fixture: the SDK really appended every hint kind after the list.
  assert.match(captured, /\n\n\[Image: original 3000x2000, displayed at \d+x\d+\. Multiply coordinates by [\d.]+ to map to original image\.\]\n\[Image: original 3000x2000/);
  assert.match(captured, /\n\[Image converted from image\/x-icon to image\/png\.\]/);
  assert.match(captured, /\n\[Image omitted: [^\]]+\]$/);

  const { runtime, calls } = stubRuntime();
  assert.equal(await suggester({ runtime })({ messages: [message, user(`${composed}\n\n[Image omitted: could not be resized below the inline image size limit.]`)] }), "Fix login redirect");
  const sent = calls.find((entry) => entry.context).context.messages[0].content[0].text;
  assert.equal(sent, "Message 1:\nWhy does the chart overflow on mobile?\n\nMessage 2:\nWhy does the chart overflow on mobile?");
  for (const excluded of ["someone", "AppData", "pi-webui-uploads", ".png", ".log", "saved at", "Attached", "[Image", "coordinates", "quoted assistant", "private note"]) {
    assert.ok(!sent.includes(excluded), `payload must exclude ${excluded}`);
  }
});

test("attachment-only messages with SDK hints contribute nothing", async (t) => {
  const compose = loadComposer();
  const composed = compose("", [uploaded("a", "photo.png", "image/png", 2_400_000)], new Set(["a"]));
  const message = await capturedSdkUserMessage(t, composed, [{ type: "image", data: blankPng(3000, 2000).toString("base64"), mimeType: "image/png" }]);
  assert.match(message.content[0].text, /^Please inspect the attached file\(s\)\.\n\nAttached files:\n[\s\S]*\n\n\[Image: original/);
  assert.equal(visibleUserText(message.content[0].text), "");
  assert.equal(buildTitleExcerpt({ messages: [message] }).text, "");
  const { runtime, calls } = stubRuntime();
  await rejectsWith(suggester({ runtime })({ messages: [message] }), "no_user_text");
  assert.equal(calls.length, 0);
  assert.equal(buildTitleExcerpt({ messages: [message, user("Rename the export button")] }).text, "Message 1:\nRename the export button");
});

test("keeps later text parts and genuine words while dropping generated tails", () => {
  const compose = loadComposer();
  const composed = compose("Compare these two builds", [uploaded("a", "a.png", "image/png", 10), uploaded("b", "b.png", "image/png", 10)], new Set(["a"]));
  const hints = "[Image converted from image/heic to image/png.]\n[Image: original 4032x3024, displayed at 2000x1500. Multiply coordinates by 2.02 to map to original image.]";
  const message = user([
    { type: "text", text: `${composed}\n\n${hints}` },
    { type: "image", data: "aGVsbG8=", mimeType: "image/png" },
    { type: "text", text: "and list the differences" },
  ]);
  assert.equal(buildTitleExcerpt({ messages: [message] }).text, "Message 1:\nCompare these two builds and list the differences");

  assert.equal(visibleUserText(`\n\n${hints}`), "", "images sent without typed text leave nothing");
  assert.equal(visibleUserText(`Crop the logo\n\n${hints}`), "Crop the logo", "hints without an attachment list are removed");
  assert.equal(visibleUserText("Explain the [Image: original 10x10] note in the docs"), "Explain the [Image: original 10x10] note in the docs");
  assert.equal(visibleUserText("Attached files: the README lists them"), "Attached files: the README lists them");
  assert.equal(visibleUserText("Why is [Image omitted: x] shown?\n\nIt appears in the log"), "Why is [Image omitted: x] shown? It appears in the log");
  // Anything after the list is generated; unknown later lines must not leak either.
  assert.equal(visibleUserText(`Fix it\n\nAttached files:\n- 1. a.txt (text/plain, 1 B): saved at /home/someone/a.txt\n\n[Future hint: /home/someone/secret]`), "Fix it");
});
