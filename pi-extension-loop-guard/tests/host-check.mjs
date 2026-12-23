// Runs the installed Pi headless against a fake local model server that loops on purpose.
// Uses a temporary home, no real model and no network. PI_BIN selects another Pi.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const extension = fileURLToPath(new URL("../index.ts", import.meta.url));
const FACT = "The cause is the resolver on line four.\n";
const LOOP = "I should write the report now and save it, wait, let me check line four of the list once more.\n";
const CHUNKS = 400;

async function runPi({ loops, field = "reasoning_content", mode = "json", env = {} }) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = { body, chunks: 0 };
    requests.push(request);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (delta, finish_reason = null) =>
      res.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    if (requests.length <= loops) {
      send({ role: "assistant", [field]: FACT });
      while (request.chunks < CHUNKS && !res.destroyed) {
        send({ [field]: LOOP });
        request.chunks++;
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
    }
    send({ content: "DONE" });
    send({}, "stop");
    res.end("data: [DONE]\n\n");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const home = mkdtempSync(join(tmpdir(), "loop-guard-"));
  try {
    const agent = join(home, ".pi/agent");
    mkdirSync(agent, { recursive: true });
    writeFileSync(join(agent, "models.json"), JSON.stringify({ providers: { mine: {
      baseUrl: `http://127.0.0.1:${server.address().port}/v1`, api: "openai-completions", apiKey: "x",
      models: [{ id: "fake", reasoning: true, contextWindow: 100000, maxTokens: 32768 }],
    } } }));
    const pi = spawn(process.env.PI_BIN ?? "pi",
      [...(mode === "json" ? ["--mode", "json"] : ["-p"]), "--no-session", "--offline", "--no-extensions", "-e", extension, "--model", "mine/fake", "Find the cause"],
      { cwd: home, stdio: ["ignore", "pipe", "pipe"], timeout: 45_000, env: { PATH: process.env.PATH, HOME: home, ...env } });
    let output = "";
    pi.stdout.on("data", (data) => { output += data; });
    pi.stderr.on("data", (data) => { output += data; });
    const code = await new Promise((resolve) => pi.on("close", resolve));
    return { requests, output, code };
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(home, { recursive: true, force: true });
  }
}

const copies = (text) => text.split(LOOP.trim()).length - 1;

test("against the installed Pi", { concurrency: true }, async (t) => {
  await Promise.all([
    ...["reasoning_content", "content"].map((field) => t.test(`a loop in ${field} is cut short and the task finishes`, async () => {
      const { requests, output, code } = await runPi({ loops: 1, field });
      assert.equal(requests.length, 2, output.slice(-2000));
      assert.ok(requests[0].chunks < CHUNKS / 2, `stopped after ${requests[0].chunks} chunks`);
      assert.ok(requests[1].body.includes(FACT.trim()));
      assert.equal(copies(requests[1].body), 1, "the looping reply itself is not sent again");
      assert.match(output, /DONE/);
      assert.equal(code, 0);
    })),
    t.test("print mode waits for the continued answer", async () => {
      const { requests, output, code } = await runPi({ loops: 1, mode: "print" });
      assert.equal(requests.length, 2, output);
      assert.match(output, /DONE/);
      assert.equal(code, 0);
    }),
    t.test("a model that never stops looping ends after the limit", async () => {
      const { requests, output } = await runPi({ loops: Infinity });
      assert.equal(requests.length, 4, output.slice(-2000));
      assert.match(output, /so the task was stopped/);
    }),
    t.test("a model that is not listed as local is left alone", async () => {
      const { requests, output } = await runPi({ loops: 1, env: { PI_LOCAL_MODEL_PROVIDERS: "other" } });
      assert.equal(requests.length, 1, output.slice(-2000));
      assert.equal(requests[0].chunks, CHUNKS);
    }),
  ]);
});
