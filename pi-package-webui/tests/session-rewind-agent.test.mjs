// Runs Web UI with a real agent, a scripted loopback model and disposable
// folders. Set PI_WEBUI_REWIND_AGENT=omp to run it against an installed OMP.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { supportsRewindFileMetadata } from "../lib/rewind-file-metadata.mjs";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const agent = process.env.PI_WEBUI_REWIND_AGENT === "omp" ? "omp" : "pi";
const piCli = path.join(packageRoot, "node_modules/@earendil-works/pi-coding-agent/dist/cli.js");
const skip = process.platform === "win32" ? "file checkpoints need POSIX" : agent === "pi" && !existsSync(piCli) ? "Pi is not installed" : false;
const skipFiles = skip || (agent === "omp" ? "OMP has no file checkpoints" : !supportsRewindFileMetadata() && "file checkpoints require Linux and GNU ls");
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const textOf = (content) => typeof content === "string" ? content : (content || []).filter((part) => part.type === "text").map((part) => part.text).join("\n");
// OMP puts its own reminders in front of a prompt in the model request.
const firstLine = (content) => textOf(content).replace(/^\s*<system-reminder>[\s\S]*?<\/system-reminder>\s*/, "").split("\n")[0];

async function listen(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server.address().port;
}

async function startFixture(t) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), "webui-rewind-agent-")));
  const home = path.join(root, "home");
  const agentDir = path.join(home, agent === "omp" ? ".omp/agent" : ".pi/agent");
  const main = path.join(root, "main");
  const tree = path.join(root, "tree");
  const start = path.join(root, "start");
  const bin = path.join(root, "bin");
  for (const folder of [agentDir, main, start, bin]) await mkdir(folder, { recursive: true });

  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  git(main, "init", "-q", "-b", "main");
  await writeFile(path.join(main, "a.txt"), "committed\n");
  git(main, "add", ".");
  git(main, "commit", "-qm", "base");
  git(main, "worktree", "add", "-q", "-b", "work", tree);

  const requests = [];
  const held = [];
  const provider = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { messages } = JSON.parse(raw);
    const prompts = messages.filter((message) => message.role === "user").map((message) => firstLine(message.content));
    requests.push(prompts);
    if (prompts.at(-1)?.startsWith("hold")) await new Promise((resolve) => held.push(resolve));
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "f", object: "chat.completion.chunk", created: 1, model: "fixture", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    send({ role: "assistant", content: `answer to ${prompts.at(-1)}` });
    send({}, "stop");
    res.end("data: [DONE]\n\n");
  });
  const providerPort = await listen(provider);
  const model = { id: "fixture", name: "Fixture", contextWindow: 32768, maxTokens: 1024, reasoning: false, input: ["text", "image"] };
  await writeFile(path.join(agentDir, agent === "omp" ? "models.yml" : "models.json"), JSON.stringify({
    providers: { "rewind-fixture": { baseUrl: `http://127.0.0.1:${providerPort}/v1`, api: "openai-completions", apiKey: "not-a-secret", models: [model] } },
  }));
  await writeFile(path.join(agentDir, agent === "omp" ? "config.yml" : "settings.json"), JSON.stringify(agent === "omp" ? { disabledProviders: ["ollama", "llama.cpp", "lm-studio", "apple"] } : {}));
  const cancelFlag = path.join(root, "cancel-rewind");
  const extension = path.join(root, "cancel.ts");
  await writeFile(extension, `import { existsSync } from "node:fs";\nexport default (pi) => pi.on("session_before_tree", () => existsSync(${JSON.stringify(cancelFlag)}) ? { cancel: true } : undefined);\n`);

  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  let log = "";
  const server = spawn(process.execPath, [
    path.join(packageRoot, "bin/pi-webui.mjs"), "--cwd", start, "--host", "127.0.0.1", "--port", String(port),
    "--agent", agent, "--pi", agent === "omp" ? "omp" : piCli, "--",
    ...(agent === "omp" ? ["--offline", "--no-lsp", "--no-title"] : []),
    "--no-context-files", "--extension", extension, "--model", "rewind-fixture/fixture",
  ], {
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: `${bin}:${process.env.PATH}`, HOME: home, TMPDIR: tmpdir(), LANG: "C.UTF-8", NODE_ENV: "test",
      XDG_CONFIG_HOME: path.join(home, "config"), XDG_DATA_HOME: path.join(home, "data"), XDG_CACHE_HOME: path.join(home, "cache"), XDG_STATE_HOME: path.join(home, "state"),
      GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
      PI_WEBUI_SETTINGS_FILE: path.join(home, "webui.json"), PI_WEBUI_UPDATE_TEST_HOME: path.join(home, "updates"), PI_WEBUI_RPC_SUPERVISOR: "0",
    },
  });
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (chunk) => { log = (log + chunk).slice(-8000); });
  t.after(async () => {
    for (const release of held) release();
    const exited = new Promise((resolve) => server.once("exit", resolve));
    if (server.exitCode === null) {
      server.kill("SIGTERM");
      await Promise.race([exited, delay(3000)]);
    }
    try { process.kill(-server.pid, "SIGKILL"); } catch { /* the whole group already exited */ }
    provider.closeAllConnections();
    provider.close();
    await rm(root, { recursive: true, force: true, maxRetries: 5 });
  });

  async function request(route, body, method = body === undefined ? "GET" : "POST") {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      method, signal: AbortSignal.timeout(30_000),
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() };
  }
  async function api(...args) {
    const { status, body } = await request(...args);
    assert.ok(status < 300, `${args[0]}: ${status} ${JSON.stringify(body)}`);
    return body.data;
  }
  async function until(check, label) {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const value = await Promise.resolve().then(check).catch(() => null);
      if (value) return value;
      await delay(50);
    }
    throw new Error(`${label} timed out\n${log}`);
  }
  await until(async () => (await request("/api/health")).body.ok, "Web UI start");

  const file = (name) => path.join(tree, name);
  return { root, bin, main, tree, git, requests, held, cancelFlag, request, api, until, file, read: (name) => readFile(file(name), "utf8"), write: (name, text) => writeFile(file(name), text) };
}

function threadClient(fixture, id) {
  const { api, request, requests, until } = fixture;
  const state = () => api(`/api/state?tab=${id}`);
  const messages = async () => (await api(`/api/messages?tab=${id}`)).messages;
  const client = {
    id, state,
    prompts: async () => (await messages()).filter((message) => message.role === "user").map((message) => firstLine(message.content)),
    async prompt(message, extra = {}) {
      const before = requests.length;
      await api("/api/prompt", { tab: id, message, ...extra });
      await until(async () => requests.length > before && !(await state()).isStreaming && (await messages()).at(-1)?.role === "assistant", message);
      return requests.at(-1);
    },
    /** What the dialog does: find the message by its transcript timestamp, then load the file preview. */
    async open(prompt) {
      const message = (await messages()).find((item) => item.role === "user" && firstLine(item.content) === prompt);
      const { entryId } = await api(`/api/session-rewind?tab=${id}&timestamp=${message.timestamp}`);
      return api(`/api/session-rewind?tab=${id}&files=1&entryId=${entryId}`);
    },
    rewind: (preview, files, change = {}) => request("/api/session-rewind", {
      tab: id, entryId: preview.entryId, sessionId: preview.sessionId, leafId: preview.leafId, files,
      checkpointId: preview.files.checkpointId, token: preview.files.token, ...change,
    }),
  };
  return client;
}

async function openThread(fixture, cwd) {
  const { tab } = await fixture.api("/api/tabs", { cwd });
  await fixture.until(async () => (await fixture.api(`/api/state?tab=${tab.id}`)).sessionId, "thread start");
  return threadClient(fixture, tab.id);
}

async function reopen(fixture, thread) {
  const { sessionFile, sessionId } = await thread.state();
  await fixture.api("/api/tabs/close", { ids: [thread.id] });
  const { tab } = await fixture.api("/api/switch-session", { sessionPath: sessionFile });
  await fixture.until(async () => (await fixture.api(`/api/state?tab=${tab.id}`)).sessionId === sessionId, "thread resume");
  return threadClient(fixture, tab.id);
}

test(`rewinds the open ${agent} session and keeps files`, { skip, timeout: 110_000 }, async (t) => {
  const fixture = await startFixture(t);
  let thread = await openThread(fixture, fixture.tree);
  await thread.prompt("one");
  await thread.prompt("two");
  await fixture.write("a.txt", "edited later\n");
  await thread.prompt("three");
  const before = await thread.state();
  const preview = await thread.open("two");
  assert.deepEqual(preview.session, { available: true });

  for (const change of [{ sessionId: "another" }, { leafId: preview.entryId }, { entryId: "missing" }]) {
    assert.equal((await thread.rewind(preview, "keep", change)).status, 409, JSON.stringify(change));
  }
  assert.equal((await thread.rewind(preview, "other")).status, 400);
  assert.deepEqual(await thread.prompts(), ["one", "two", "three"], "refused rewinds change nothing");

  const answers = await Promise.all([thread.rewind(preview, "keep"), thread.rewind(preview, "keep")]);
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409], JSON.stringify(answers));
  const done = answers.find((answer) => answer.status === 200).body.data;
  assert.equal(done.durable, true);
  assert.deepEqual(done.files, { reverted: false });
  assert.deepEqual(await thread.prompts(), ["one"]);
  assert.equal(await fixture.read("a.txt"), "edited later\n");
  assert.equal((await thread.rewind(preview, "keep")).status, 409, "an old dialog cannot rewind again");

  thread = await reopen(fixture, thread);
  assert.deepEqual(await thread.prompts(), ["one"], "the rewind survives reopening the thread");
  assert.deepEqual(await thread.prompt("two edited"), ["one", "two edited"], "the model sees only the earlier context");
  const after = await thread.state();
  assert.equal(after.sessionId, before.sessionId);
  assert.equal(after.sessionFile, before.sessionFile);
  assert.match(await readFile(after.sessionFile, "utf8"), /"three"/, "later turns stay in the session file");

  assert.equal((await thread.rewind(await thread.open("one"), "keep")).status, 200);
  assert.deepEqual(await thread.prompts(), []);
  assert.deepEqual(await thread.prompt("one edited"), ["one edited"], "the first message can be replaced");

  const idle = await thread.open("one edited");
  const running = thread.prompt("hold on");
  await fixture.until(() => fixture.held.length, "held model answer");
  assert.equal((await thread.rewind(idle, "keep")).status, 409, "a running prompt blocks the rewind");
  assert.equal((await thread.open("one edited")).session.available, false);
  fixture.held.pop()();
  await running;
  assert.deepEqual(await thread.prompts(), ["one edited", "hold on"]);
});

test("reverts files to the checkpoint saved before the message", { skip: skipFiles, timeout: 110_000 }, async (t) => {
  const fixture = await startFixture(t);
  const thread = await openThread(fixture, fixture.tree);
  await thread.prompt("one");
  const first = await thread.open("one");
  assert.equal(first.files.available, true, `the first prompt has a checkpoint: ${first.files.reason}`);
  await fixture.write("a.txt", "my own edit\n");
  await fixture.write("notes.txt", "untracked before\n");

  const saved = (await fixture.api("/api/attachments", { tab: thread.id, files: [
    { name: "report.txt", mimeType: "text/plain", data: Buffer.from("report").toString("base64") },
    { name: "dot.png", mimeType: "image/png", data: PNG },
  ] })).files;
  const lines = [`- 1. report.txt (text/plain, 6 B): saved at ${saved[0].path}`, `- 2. dot.png (image/png, 70 B): sent inline and saved at ${saved[1].path}`];
  await thread.prompt(`two\n\nAttached files:\n${lines.join("\n")}`, { images: [{ type: "image", mimeType: "image/png", data: PNG }] });
  await fixture.write("a.txt", "agent edit\n");
  await fixture.write("notes.txt", "agent edit\n");
  await fixture.write("new.txt", "agent file\n");
  await thread.prompt("three");

  const preview = await thread.open("two");
  assert.equal(preview.files.available, true, preview.files.reason);
  assert.deepEqual(preview.files.restored.paths.sort(), ["a.txt", "notes.txt"]);
  assert.deepEqual(preview.files.deleted.paths, ["new.txt"]);

  const original = await fixture.api(`/api/session-rewind/attachments?tab=${thread.id}&entryId=${preview.entryId}&sessionId=${preview.sessionId}`);
  assert.deepEqual(original.missing, []);
  assert.deepEqual(original.recoveredLines, lines);
  assert.deepEqual(original.files.map((file) => [file.name, file.data]), [["report.txt", Buffer.from("report").toString("base64")], ["dot.png", PNG]]);

  await fixture.write("late.txt", "after the preview\n");
  const stale = await thread.rewind(preview, "revert");
  assert.equal(stale.status, 409);
  assert.equal(await fixture.read("a.txt"), "agent edit\n");
  assert.deepEqual(await thread.prompts(), ["one", "two", "three"]);

  await writeFile(fixture.cancelFlag, "");
  const cancelled = await thread.rewind(await thread.open("two"), "revert");
  assert.equal(cancelled.status, 409);
  assert.match(JSON.stringify(cancelled.body), /cancelled the rewind.*put back/);
  assert.equal(await fixture.read("a.txt"), "agent edit\n");
  assert.equal(await fixture.read("late.txt"), "after the preview\n");
  assert.deepEqual(await thread.prompts(), ["one", "two", "three"]);
  await rm(fixture.cancelFlag);

  const other = await openThread(fixture, fixture.tree);
  const shared = await thread.open("two");
  assert.equal(shared.session.available, true);
  assert.equal(shared.files.available, false);
  assert.match(shared.files.reason, /same worktree/);
  assert.equal((await thread.rewind({ ...preview, leafId: shared.leafId }, "revert")).status, 409);
  await fixture.api("/api/tabs/close", { ids: [other.id] });
  assert.match((await thread.open("two")).files.reason, /Another session/, "edits of a closed thread are still unknown");

  await thread.prompt("four");
  await fixture.write("a.txt", "after four\n");
  const last = await thread.open("four");
  assert.equal(last.files.available, true, last.files.reason);
  const reverted = await thread.rewind(last, "revert");
  assert.equal(reverted.status, 200, JSON.stringify(reverted.body));
  assert.equal(await fixture.read("a.txt"), "agent edit\n");
  assert.deepEqual(await thread.prompts(), ["one", "two", "three"]);
  assert.equal(fixture.git(fixture.tree, "show", `refs/worktree/pi-webui/rewind-backup/${reverted.body.data.files.backupRef}:worktree/a.txt`), "after four\n");
  assert.deepEqual(await thread.prompt("four edited"), ["one", "two", "three", "four edited"]);
});

test("does not offer file restore for the main checkout", { skip: skipFiles, timeout: 60_000 }, async (t) => {
  const fixture = await startFixture(t);
  const thread = await openThread(fixture, fixture.main);
  await thread.prompt("one");
  const preview = await thread.open("one");
  assert.equal(preview.session.available, true);
  assert.equal(preview.files.available, false);
  assert.equal((await thread.rewind(preview, "revert")).status, 409);
  assert.deepEqual(await thread.prompts(), ["one"]);
  assert.equal(fixture.git(fixture.main, "for-each-ref", "refs/worktree").trim(), "");
});

/** Makes the restore's own Git call wait, so that other requests arrive in the middle of it. */
async function pauseRestore(fixture) {
  const git = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  const paused = path.join(fixture.root, "restore-paused");
  const resume = path.join(fixture.root, "restore-resume");
  await writeFile(path.join(fixture.bin, "git"), `#!/bin/sh\ncase "$*" in *checkout-index*) touch "${paused}"; i=0; while [ ! -e "${resume}" ] && [ $i -lt 400 ]; do sleep 0.05; i=$((i+1)); done;; esac\nexec "${git}" "$@"\n`, { mode: 0o755 });
  return { reached: () => existsSync(paused), resume: () => writeFile(resume, "") };
}

test("keeps other work out of the folder while files are being reverted", { skip: skipFiles, timeout: 110_000 }, async (t) => {
  const fixture = await startFixture(t);
  await fixture.write("package.json", JSON.stringify({ scripts: { start: "node -e \"setInterval(() => {}, 1000)\"" } }));
  const thread = await openThread(fixture, fixture.tree);
  const elsewhere = await openThread(fixture, fixture.main);
  await thread.prompt("one");
  await fixture.write("a.txt", "agent edit\n");
  const preview = await thread.open("one");
  assert.equal(preview.files.available, true, preview.files.reason);
  const { runners } = await fixture.api(`/api/app-runners?tab=${thread.id}`);
  assert.ok(runners.length, "the fixture needs an app runner");

  const pause = await pauseRestore(fixture);
  const reverting = thread.rewind(preview, "revert");
  await fixture.until(pause.reached, "restore start");
  const attempts = {
    runner: ["/api/app-runner", { tab: thread.id, runnerId: runners[0].id }],
    thread: ["/api/tabs", { cwd: fixture.tree }],
    fork: ["/api/fork", { tab: thread.id, entryId: preview.entryId }],
    tree: ["/api/tree-navigate", { tab: thread.id, entryId: preview.entryId }],
    prompt: ["/api/prompt", { tab: thread.id, message: "too early" }],
    shell: ["/api/bash", { tab: thread.id, command: "echo late > late.txt" }],
    file: ["/api/files/content", { tab: thread.id, path: "a.txt", content: "late\n" }],
    folder: ["/api/directories", { tab: elsewhere.id, parent: fixture.tree, name: "late" }],
    move: [`/api/tabs/${elsewhere.id}`, { cwd: fixture.tree }, "PATCH"],
  };
  for (const [name, attempt] of Object.entries(attempts)) {
    const answer = await fixture.request(...attempt);
    assert.equal(answer.status, 409, `${name}: ${JSON.stringify(answer.body)}`);
    assert.match(JSON.stringify(answer.body), /is being rewound/, name);
  }
  await elsewhere.prompt("unrelated work goes on");
  await pause.resume();
  const reverted = await reverting;
  assert.equal(reverted.status, 200, JSON.stringify(reverted.body));
  assert.equal(await fixture.read("a.txt"), "committed\n");
  assert.deepEqual(await thread.prompts(), []);
  await assert.rejects(fixture.read("late.txt"), { code: "ENOENT" });

  await thread.prompt("two");
  const later = await thread.open("two");
  await fixture.api("/api/app-runner", { tab: thread.id, runnerId: runners[0].id });
  const refused = await thread.rewind(later, "revert");
  assert.equal(refused.status, 409);
  assert.match(JSON.stringify(refused.body), /Stop the app runner/);
  await fixture.api("/api/app-runner/stop", { tab: thread.id });
});
