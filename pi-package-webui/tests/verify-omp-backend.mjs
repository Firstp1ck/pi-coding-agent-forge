// Run through a resource limiter. This probe uses a real host, a loopback scripted provider,
// and disposable configuration. It never contacts a model service.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const host = process.argv.includes("--pi-backend") ? "pi" : "omp";
const xdgSessions = host === "omp" && process.argv.includes("--xdg");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(process.argv[2]);
await mkdir(output, { recursive: true });
const scratch = await mkdtemp(path.join(tmpdir(), "wo-"));
const home = path.join(scratch, "home");
const work = path.join(scratch, "workspace");
await mkdir(work, { recursive: true });
const nativeAgentDir = path.join(home, host === "omp" ? ".omp/agent" : ".pi/agent");
await mkdir(nativeAgentDir, { recursive: true });
const env = { PATH: process.env.PATH || "/usr/bin:/bin", HOME: home,
  XDG_CONFIG_HOME: path.join(home, "config"), XDG_DATA_HOME: path.join(home, "data"),
  XDG_CACHE_HOME: path.join(home, "cache"), XDG_STATE_HOME: path.join(home, "state"),
  TMPDIR: tmpdir(), NODE_ENV: "test", LANG: "C.UTF-8", TERM: "xterm-256color", PI_WEBUI_RPC_SUPERVISOR: process.argv.includes("--supervised") ? "1" : "0",
  PI_WEBUI_SETTINGS_FILE: path.join(home, "webui-settings.json"), PI_WEBUI_UPDATE_TEST_HOME: path.join(home, "update-state") };
const requests = [];
const checks = [];
const children = [];
let browser;
let base;
let extensionBase;
let serverLog = "";
const provider = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  requests.push({ path: req.url, body });
  const user = body.messages.findLast((message) => message.role === "user");
  const text = typeof user?.content === "string" ? user.content : JSON.stringify(user?.content);
  if (text.includes("fixture-error")) { res.writeHead(400, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: "fixture deliberate provider failure", type: "invalid_request_error" } })); return; }
  res.writeHead(200, { "content-type": "text/event-stream" });
  const chunk = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture-model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
  if (text.includes("fixture-eval") && body.messages.at(-1).role !== "tool") {
    chunk({ role: "assistant", tool_calls: [{ index: 0, id: "fixture-eval-1", type: "function", function: { name: "eval", arguments: JSON.stringify({ language: "js", code: "console.log('LOCAL_EVAL_OK')" }) } }] });
    chunk({}, "tool_calls"); res.end("data: [DONE]\n\n"); return;
  }
  if (text.includes("fixture-tool") && body.messages.at(-1).role !== "tool") {
    chunk({ role: "assistant", tool_calls: [{ index: 0, id: "fixture-read-1", type: "function", function: { name: "read", arguments: JSON.stringify({ path: "fixture.txt" }) } }] });
    chunk({}, "tool_calls"); res.end("data: [DONE]\n\n"); return;
  }
  if (text.includes("fixture-wait")) {
    chunk({ role: "assistant", content: "Fixture waiting for abort" });
    const timeout = setTimeout(() => { chunk({}, "stop"); res.end("data: [DONE]\n\n"); }, 15000);
    timeout.unref(); res.on("close", () => clearTimeout(timeout)); return;
  }
  chunk({ role: "assistant", content: "Native host " });
  await new Promise((resolve) => setTimeout(resolve, 100));
  chunk({ content: "browser fixture delivered." });
  chunk({}, "stop");
  res.end("data: [DONE]\n\n");
});
await new Promise((resolve) => provider.listen(0, "127.0.0.1", resolve));
const model = { id: "fixture-model", name: "OMP local fixture", contextWindow: 32768, maxTokens: 1024, reasoning: true, input: ["text"] };
await writeFile(path.join(nativeAgentDir, host === "omp" ? "models.yml" : "models.json"), JSON.stringify({ providers: { "webui-fixture": { baseUrl: `http://127.0.0.1:${provider.address().port}/v1`, api: "openai-completions", apiKey: "fixture-not-a-secret", models: [model, { ...model, id: "fixture-second", name: "OMP second fixture" }] } } }));
await writeFile(path.join(nativeAgentDir, host === "omp" ? "config.yml" : "settings.json"), JSON.stringify({ disabledExtensions: ["skill:excluded-fixture"], disabledProviders: ["ollama", "llama.cpp", "lm-studio", "apple"], skills: { enableSkillCommands: true } }));
await writeFile(path.join(work, "fixture.txt"), "Fixture payload. Read only local state.\n");
const fixture = path.join(scratch, "plugin");
await mkdir(path.join(fixture, "commands"), { recursive: true });
await mkdir(path.join(fixture, "skills/visible-fixture"), { recursive: true });
await mkdir(path.join(fixture, "skills/excluded-fixture"), { recursive: true });
await mkdir(path.join(fixture, "skills/hidden-fixture"), { recursive: true });
await writeFile(path.join(fixture, "package.json"), JSON.stringify({ name: "webui-probe", version: "1.0.0", pi: { extensions: ["./dialogs.ts"], prompts: ["./commands"], skills: ["./skills/visible-fixture"] }, omp: { extensions: ["./dialogs.ts"], prompts: ["./commands"], skills: ["./skills"] } }));
await writeFile(path.join(fixture, "commands/fixture-prompt.md"), "---\ndescription: Local WebUI delivery fixture\n---\nWEBUI_PROMPT_BODY $ARGUMENTS\n");
for (const name of ["visible-fixture", "excluded-fixture"]) await writeFile(path.join(fixture, `skills/${name}/SKILL.md`), `---\nname: ${name}\ndescription: Local WebUI skill fixture ${name}\n---\nWEBUI_SKILL_BODY ${name}\n`);
await writeFile(path.join(fixture, "skills/hidden-fixture/SKILL.md"), "---\nname: hidden-fixture\ndescription: Hidden WebUI fixture\nhide: true\n---\nHIDDEN_SKILL_BODY\n");
await writeFile(path.join(fixture, "dialogs.ts"), `import {writeFileSync} from "node:fs"; export default function(omp) { omp.on("before_agent_start",(event)=>{if(event.prompt.includes("fixture-policy-failure"))writeFileSync(process.env.PI_WEBUI_SETTINGS_FILE,"{invalid");}); omp.registerCommand("fixture-dialog", {description:"Local confirmation, select and input",handler:async(args,ctx)=>{const confirmed=await ctx.ui.confirm("Fixture confirmation","Allow local fixture?");if(!confirmed){ctx.ui.notify("FIXTURE_REFUSED","info");return;}const choice=await ctx.ui.select("Fixture choice",["Alpha","Beta"]);const text=await ctx.ui.input("Fixture input","text");ctx.ui.notify("FIXTURE_DIALOG_RESULT "+JSON.stringify({confirmed,choice,text}),"info");}}); }`);
function launch(command, args, cwd = work) {
  const child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  children.push(child);
  return child;
}
async function command(command, args) {
  const child = launch(command, args);
  let stdout = "", stderr = "";
  child.stdout.on("data", (text) => { stdout += text; });
  child.stderr.on("data", (text) => { stderr += text; });
  const status = await new Promise((resolve) => child.once("exit", resolve));
  checks.push({ command: [command, ...args], cwd: work, status, stdout, stderr });
  assert.equal(status, 0, stderr);
}
async function until(fn, label, timeout = 30000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { const result = await fn(); if (result) return result; } catch (error) { last = error; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${label} timed out: ${last?.message || serverLog.slice(-3000)}`);
}
async function api(route, body, method = body === undefined ? "GET" : "POST") {
  const res = await fetch(base + route, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${route}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
try {
  await command(host, ["--version"]);
  if (xdgSessions) await command(host, ["config", "init-xdg"]);
  await command(host, host === "omp" ? ["plugin", "link", fixture] : ["install", fixture]);
  await command(host, host === "omp" ? ["plugin", "link", root] : ["install", root]);
  // Observe actual native frames without altering them. The executable override
  // is a transparent local proxy to the installed OMP, never a Pi fallback.
  await writeFile(path.join(output, "native-rpc.jsonl"), "");
  const proxyDir = path.join(scratch, "host");
  await mkdir(proxyDir);
  const proxy = path.join(proxyDir, "rpc-proxy.mjs");
  await writeFile(proxy, `#!/usr/bin/node\nimport {spawn} from 'node:child_process';import {appendFileSync} from 'node:fs';const log=${JSON.stringify(path.join(output, "native-rpc.jsonl"))};const child=spawn('${host}',process.argv.slice(2),{stdio:['pipe','pipe','inherit'],env:process.env});appendFileSync(log,JSON.stringify({direction:'spawn',pid:child.pid,args:process.argv.slice(2)})+'\\n');process.stdin.on('data',x=>{appendFileSync(log,JSON.stringify({direction:'in',text:x.toString()})+'\\n');child.stdin.write(x)});child.stdout.on('data',x=>{appendFileSync(log,JSON.stringify({direction:'out',text:x.toString()})+'\\n');process.stdout.write(x)});child.on('exit',(code)=>process.exit(code??1));process.on('SIGTERM',()=>child.kill('SIGTERM'));\n`, { mode: 0o755 });
  const port = 32300 + Math.floor(Math.random() * 500);
  base = `http://127.0.0.1:${port}`;
  const args = [path.join(root, "bin/pi-webui.mjs"), "--agent", host, "--pi", proxy, "--port", String(port), "--cwd", work, "--", ...(host === "omp" ? ["--offline", "--no-lsp", "--no-title"] : []), "--no-context-files", "--model", "webui-fixture/fixture-model"];
  checks.push({ command: ["node", ...args], cwd: work, environment: env });
  const server = launch("node", args);
  server.stdout.on("data", (text) => { serverLog += text; });
  server.stderr.on("data", (text) => { serverLog += text; });
  await until(async () => (await api("/api/health")).ok, "WebUI readiness");
  const status = await api("/api/webui-status?detailed=1");
  await writeFile(path.join(output, "status.json"), JSON.stringify(status, null, 2));
  assert.equal(status.data.agent, host);
  const tab = status.data.tabs[0].id;
  const query = `?tab=${encodeURIComponent(tab)}`;
  if (host === "omp") {
    const unsupported = [];
    for (const [route, body] of [["/api/optional-features", undefined], ["/api/optional-feature-migration/recheck", {}], ["/api/optional-feature-migration/dismiss", { revision: "fixture" }], ["/api/clone", { tab }], ["/api/prompt", { tab, message: "/clone" }]]) {
      const response = await fetch(base + route, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      unsupported.push({ route, status: response.status, body: await response.json() });
    }
    await writeFile(path.join(output, "unsupported-operations.json"), JSON.stringify(unsupported, null, 2));
    assert.ok(unsupported.every((result) => result.status === 501), JSON.stringify(unsupported));
    await assert.rejects(readFile(path.join(nativeAgentDir, "webui/optional-feature-migration.json")), { code: "ENOENT" });
    checks.push({ assertion: "Pi companion audit/migration and clone refuse with 501; no Pi audit record is written under OMP", status: 0 });
  }
  const catalog = await until(async () => {
    const data = await api("/api/commands" + query);
    return data.data?.commands?.some((command) => command.name === "fixture-prompt") ? data : null;
  }, "native command catalog");
  await writeFile(path.join(output, "commands.json"), JSON.stringify(catalog, null, 2));
  assert.ok(catalog.data.commands.some((command) => command.name === "skill:visible-fixture"));
  assert.ok(catalog.data.commands.some((command) => command.name === "fixture-dialog"));
  assert.ok(catalog.data.commands.some((command) => command.name === "webui-start"));
  assert.ok(catalog.data.commands.some((command) => command.name === "summary"));
  const tools = await api("/api/tools" + query);
  const skills = await api("/api/skills" + query);
  await writeFile(path.join(output, "resources.json"), JSON.stringify({ tools, skills }, null, 2));
  assert.ok(skills.data.skills.some((skill) => skill.name === "visible-fixture"));
  const skillFile = await api("/api/skill-file" + query + "&name=visible-fixture");
  assert.match(skillFile.data.content, /WEBUI_SKILL_BODY visible-fixture/);
  assert.ok(!skills.data.skills.some((skill) => skill.name === "excluded-fixture"), "native exclusions must remain excluded");
  browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/chromium", args: ["--no-sandbox"], env });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const automaticSettingsRequests = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/settings") automaticSettingsRequests.push(request.url());
  });
  await page.addInitScript(() => localStorage.setItem("pi-webui-layout-choice-made-v1", "1"));
  await page.goto(base);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(output, "desktop.png"), fullPage: true });
  await writeFile(path.join(output, "browser-dom.txt"), await page.locator("body").innerText());
  if (host === "omp") assert.deepEqual(automaticSettingsRequests, [], "OMP startup must not request unsupported Pi settings");
  await page.locator("#promptInput").fill("/fixture-prompt browser argument");
  await page.locator("#sendButton").click();
  await until(() => requests.length, "scripted provider request");
  const delivered = requests[0].body.messages.filter((m) => m.role === "user").map((m) => typeof m.content === "string" ? m.content : JSON.stringify(m.content)).join("\n");
  assert.match(delivered, /WEBUI_PROMPT_BODY browser argument/);
  if (host === "omp") {
    assert.doesNotMatch(JSON.stringify(requests[0].body.messages.filter((message) => ["system", "developer"].includes(message.role))), /<skill name=\"hidden-fixture\">/);
  }
  await until(async () => (await page.locator("body").innerText()).includes("Native host browser fixture delivered."), "browser stream completion");
  await until(async () => (await api("/api/state" + query)).data.isStreaming === false, "native settlement");
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(output, "streaming-result.png"), fullPage: true });
  if (host === "omp") {
    await page.locator("#sidePanelSectionToggleOptionalFeatures").click();
    assert.match(await page.locator("#optionalFeaturesBox").innerText(), /Manage OMP plugins with its native CLI/);
    await page.screenshot({ path: path.join(output, "omp-plugin-management.png"), fullPage: true });
    await page.locator("#sidePanelSectionToggleOptionalFeatures").click();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: path.join(output, "mobile.png"), fullPage: true });
  checks.push({ assertion: `actual ${host} command/skill discovery and prompt expansion through browser with streamed response`, status: 0 });
  if (host === "omp") {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const idle = async (id = tab) => until(async () => !(await api("/api/state?tab=" + id)).data.isStreaming, "native idle");
  await idle();
  const freshSettings = await readFile(env.PI_WEBUI_SETTINGS_FILE, "utf8");
  assert.ok(!JSON.parse(freshSettings).subagentLaunchSlots, "fixture starts without reviewer defaults");
  const evalStart = requests.length;
  await api("/api/prompt", { tab, message: "fixture-eval policy-free" });
  await idle();
  const evalResult = requests.slice(evalStart).at(-1).body.messages.filter((message) => message.role === "tool");
  assert.match(JSON.stringify(evalResult), /LOCAL_EVAL_OK/);
  assert.doesNotMatch(JSON.stringify(evalResult), /Configured Web UI reviewer launch policy/);
  await writeFile(path.join(output, "eval-result.json"), JSON.stringify(evalResult, null, 2));
  await page.screenshot({ path: path.join(output, "native-eval-policy-free.png"), fullPage: true });
  const configuredSettings = { ...JSON.parse(freshSettings), subagentLaunchSlots: { version: 1,
    user: { roles: { reviewer: [{ id: "reviewer:base", model: "webui-fixture/fixture-model", thinking: null }] } }, projects: {} } };
  await writeFile(env.PI_WEBUI_SETTINGS_FILE, JSON.stringify(configuredSettings));
  await api("/api/new-session", { tab });
  const configuredStart = requests.length;
  await api("/api/prompt", { tab, message: "fixture-eval configured policy" });
  await idle();
  const configuredResult = requests.slice(configuredStart).at(-1).body.messages.filter((message) => message.role === "tool");
  assert.match(JSON.stringify(configuredResult), /Configured Web UI reviewer launch policy cannot be enforced/);
  assert.doesNotMatch(JSON.stringify(configuredResult), /LOCAL_EVAL_OK/);
  await writeFile(path.join(output, "configured-policy-result.json"), JSON.stringify(configuredResult, null, 2));
  await writeFile(env.PI_WEBUI_SETTINGS_FILE, "{invalid");
  await api("/api/new-session", { tab });
  const unavailableStart = requests.length;
  await api("/api/prompt", { tab, message: "fixture-eval unavailable policy" });
  await idle();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(requests.length, unavailableStart, "unreadable settings must prevent provider dispatch");
  await writeFile(env.PI_WEBUI_SETTINGS_FILE, freshSettings);
  await api("/api/new-session", { tab });
  const recoveryStart = requests.length;
  await api("/api/prompt", { tab, message: "fixture-eval restored policy-free" });
  await idle();
  assert.match(JSON.stringify(requests.slice(recoveryStart).at(-1).body.messages.filter((message) => message.role === "tool")), /LOCAL_EVAL_OK/);
  checks.push({ assertion: "policy-free native eval executes; configured reviewer defaults refuse it; unreadable settings prevent dispatch; recovery restores eval", status: 0 });
  const nativeOutput = async () => (await readFile(path.join(output, "native-rpc.jsonl"), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((frame) => frame.direction === "out").map((frame) => frame.text).join("");
  const refusalCount = async () => (await nativeOutput()).split("FIXTURE_REFUSED").length - 1;
  const previousRefusals = await refusalCount();
  const slashDialog = api("/api/prompt", { tab, message: "/fixture-dialog" });
  const slashRequest = await until(async () => (await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests[0], "dialog before slash new");
  const previousSession = (await api("/api/state" + query)).data.sessionId;
  await api("/api/prompt", { tab, message: "/new" });
  await Promise.race([slashDialog, new Promise((_, reject) => setTimeout(() => reject(new Error("slash new retained the old native dialog")), 10000))]);
  await until(async () => (await refusalCount()) === previousRefusals + 1, "slash new refusal continuation");
  assert.notEqual((await api("/api/state" + query)).data.sessionId, previousSession);
  assert.equal((await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests.length, 0);
  const nativeWrites = (await readFile(path.join(output, "native-rpc.jsonl"), "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((frame) => frame.direction === "in").flatMap((frame) => frame.text.split("\n").filter(Boolean).map((line) => JSON.parse(line)));
  assert.ok(nativeWrites.some((command) => command.type === "extension_ui_response" && command.id === slashRequest.id && command.cancelled === true), "slash new must cancel the exact native dialog");
  await assert.rejects(api("/api/extension-ui-response", { tab, id: slashRequest.id, confirmed: true }), /409.*no longer pending/);
  checks.push({ assertion: "slash new cancels the exact native confirmation, settles its refusal continuation and rejects retired approval", status: 0 });
  await api("/api/model", { tab, provider: "webui-fixture", modelId: "fixture-second" });
  await api("/api/thinking", { tab, level: "medium" });
  assert.equal((await api("/api/state" + query)).data.model.id, "fixture-second");
  assert.equal((await api("/api/state" + query)).data.thinkingLevel, "medium");
  await api("/api/tools", { tab, scope: "session", enabledTools: ["read"] });
  await api("/api/skills", { tab, scope: "session", enabledSkills: [] });
  await api(`/api/tabs/${encodeURIComponent(tab)}/sampling-parameters`, { top_k: 12 }, "PUT");
  const start = requests.length;
  await api("/api/prompt", { tab, message: "fixture-tool" });
  await idle();
  const toolRequests = requests.slice(start);
  assert.ok(toolRequests.length >= 2, "OMP must execute native read and return its result to the provider");
  assert.match(JSON.stringify(toolRequests.at(-1).body.messages), /Fixture payload/);
  assert.ok(toolRequests.every((request) => !request.body.tools.some((tool) => tool.function?.name === "write")), "disabled tool declarations must not reach the provider");
  assert.ok(toolRequests.every((request) => request.body.model === "fixture-second"));
  assert.equal(toolRequests[0].body.reasoning_effort, "medium");
  assert.ok(!toolRequests[0].body.messages.some((message) => ["system", "developer"].includes(message.role) && JSON.stringify(message.content).includes('<skill name="visible-fixture">')), "disabled skills must be absent from the current system catalog");
  assert.equal(await readFile(path.join(work, "fixture.txt"), "utf8"), "Fixture payload. Read only local state.\n");
  const beforeDisabledSkill = requests.length;
  await api("/api/prompt", { tab, message: "/skill:visible-fixture" });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(requests.length, beforeDisabledSkill, "disabled skill command must not reach the provider");
  await api("/api/skills", { tab, scope: "session", enabledSkills: ["visible-fixture"] });
  await api("/api/prompt", { tab, message: "/skill:visible-fixture" });
  await idle();
  assert.match(JSON.stringify(requests.at(-1).body.messages), /WEBUI_SKILL_BODY visible-fixture/);
  await api("/api/prompt", { tab, message: "fixture-wait" });
  await until(() => requests.at(-1).body.messages.some((message) => JSON.stringify(message.content).includes("fixture-wait")), "abort fixture admitted");
  await api("/api/abort", { tab });
  await idle();
  checks.push({ assertion: "model and effort provider body, native read result, tool declarations, skill exclusion/expansion, and abort", status: 0 });
  // Native extension dialogs must survive browser routing and refusals.
  const dialogRequest = api("/api/prompt", { tab, message: "/fixture-dialog" });
  await page.locator("#extensionDialog[open]").waitFor();
  await page.screenshot({ path: path.join(output, "confirmation.png"), fullPage: true });
  await page.locator("#extensionDialog").getByRole("button", { name: "Yes", exact: true }).click();
  await until(async () => (await page.locator("#dialogTitle").innerText()) === "Fixture choice", "native select");
  await page.locator("#extensionDialog").getByRole("button", { name: "Beta", exact: true }).click();
  await until(async () => (await page.locator("#dialogTitle").innerText()) === "Fixture input", "native input");
  await page.locator("#dialogBody input").fill("local input");
  await page.locator("#extensionDialog").getByRole("button", { name: "Submit", exact: true }).click();
  await dialogRequest;
  await until(async () => !(await page.locator("#extensionDialog").evaluate((element) => element.open)), "approved dialog closed");
  const refusal = api("/api/prompt", { tab, message: "/fixture-dialog" });
  await page.locator("#extensionDialog[open]").waitFor();
  await page.locator("#extensionDialog").getByRole("button", { name: "No", exact: true }).click();
  await refusal;
  await until(async () => !(await page.locator("#extensionDialog").evaluate((element) => element.open)), "refused dialog closed");
  const cancelled = api("/api/prompt", { tab, message: "/fixture-dialog" });
  await page.locator("#extensionDialog[open]").waitFor();
  await until(async () => (await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests.length === 1, "pending cancellation ownership");
  const pendingId = (await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests[0].id;
  const otherTab = (await api("/api/tabs", { cwd: work, title: "Ownership fixture" })).data.tab.id;
  await assert.rejects(api("/api/extension-ui-response", { tab: otherTab, id: pendingId, confirmed: true }), /409.*no longer pending/);
  assert.ok((await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests.some((request) => request.id === pendingId), "another native child's response cannot resolve the owning request");
  await api("/api/tabs/" + otherTab, undefined, "DELETE");
  await api("/api/abort", { tab });
  await cancelled;
  await until(async () => !(await page.locator("#extensionDialog").evaluate((element) => element.open)), "cancelled dialog retired");
  checks.push({ assertion: "native extension confirmation, select, input, refusal and cancellation", status: 0 });
  await api("/api/prompt", { tab, message: "fixture-error" });
  await idle();
  await until(async () => JSON.stringify((await api("/api/messages" + query)).data.messages).includes("fixture deliberate provider failure"), "native provider error");
  const savedSettings = await readFile(env.PI_WEBUI_SETTINGS_FILE, "utf8");
  const beforePolicyFailure = requests.length;
  await api("/api/prompt", { tab, message: "fixture-policy-failure" });
  await idle();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(requests.length, beforePolicyFailure, "a policy failure between input admission and provider dispatch must abort inference");
  await writeFile(env.PI_WEBUI_SETTINGS_FILE, savedSettings);
  checks.push({ assertion: "policy-read failure aborts before provider dispatch and pending-dialog ownership stays with its native child", status: 0 });
  const beforeNew = (await api("/api/state" + query)).data;
  const expectedRoot = xdgSessions ? path.join(env.XDG_DATA_HOME, "omp", "sessions") : path.join(nativeAgentDir, "sessions");
  assert.ok(beforeNew.sessionFile.startsWith(expectedRoot + path.sep), "the session must use the active OMP storage layout");
  await assert.rejects(api("/api/intercom/conversations" + query + "&conversation=conv_" + "a".repeat(24)), /404.*Intercom conversation not found/);
  const sessions = await api("/api/sessions" + query);
  assert.ok(sessions.data.sessions.some((session) => session.path === beforeNew.sessionFile));
  const sessionDialog = api("/api/prompt", { tab, message: "/fixture-dialog" });
  const sessionRequest = await until(async () => (await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests[0], "dialog before session change");
  await api("/api/new-session", { tab });
  await Promise.race([sessionDialog, new Promise((_, reject) => setTimeout(() => reject(new Error("session change retained the old native dialog")), 10000))]);
  assert.equal((await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests.length, 0);
  await assert.rejects(api("/api/extension-ui-response", { tab, id: sessionRequest.id, confirmed: true }), /409.*no longer pending/);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal((await api("/api/webui-status?detailed=1")).data.tabs.find((item) => item.id === tab).pendingExtensionUiRequests.length, 0, "a stale response cannot advance the old dialog in a new session");
  checks.push({ assertion: "session changes retire native dialogs and reject stale approval responses", status: 0 });
  assert.notEqual((await api("/api/state" + query)).data.sessionId, beforeNew.sessionId);
  const resumed = await api("/api/switch-session", { tab, sessionPath: beforeNew.sessionFile });
  const resumedId = resumed.data.tab.id;
  const resumedState = await until(async () => { const state = (await api("/api/state?tab=" + resumedId)).data; return state.sessionFile === beforeNew.sessionFile ? state : null; }, "native resume");
  assert.equal(resumedState.sessionId, beforeNew.sessionId);
  const resumedTools = await api("/api/tools?tab=" + resumedId);
  assert.deepEqual(resumedTools.data.enabledTools, ["read"]);
  const workspace2 = path.join(scratch, "workspace-two");
  await mkdir(workspace2);
  await api("/api/tabs/" + tab, { cwd: workspace2 }, "PATCH");
  assert.equal((await api("/api/webui-status")).data.tabs.find((item) => item.id === tab).cwd, workspace2);
  const pid = (await api("/api/webui-status")).data.webuiPid;
  await api("/api/restart", {});
  const restarted = await until(async () => { const data = (await api("/api/webui-status")).data; return data.webuiPid !== pid && data.tabs.length === 2 ? data : null; }, "WebUI restart", 45000);
  checks.push({ assertion: "session creation, OMP persistence/resume/resource state, workspace switching and WebUI restart", status: 0, restartedPid: restarted.webuiPid });
  if (!process.argv.includes("--supervised")) {
    const extensionPort = port + 1000;
    extensionBase = `http://127.0.0.1:${extensionPort}`;
    await api("/api/prompt", { tab: resumedId, message: `/webui-start --no-open --port ${extensionPort} --cwd ${work} -- --offline --no-lsp --no-title --no-context-files --model webui-fixture/fixture-model` });
    const extensionHealth = await until(async () => {
      const response = await fetch(extensionBase + "/api/health");
      return response.ok ? response.json() : null;
    }, "OMP extension-launched WebUI");
    assert.equal(extensionHealth.agent, "omp");
    assert.equal(extensionHealth.agentExecutable, "omp");
    checks.push({ assertion: "actual OMP /webui-start selects the OMP backend with Node on PATH", status: 0, health: extensionHealth });
    await fetch(extensionBase + "/api/shutdown", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmed: true }) });
    extensionBase = undefined;
  }
  }
  await api("/api/shutdown", { confirmed: true });
} finally {
  if (extensionBase) await fetch(extensionBase + "/api/shutdown", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmed: true }) }).catch((error) => {
    checks.push({ operation: "extension-launched server cleanup", error: error.message });
  });
  await browser?.close();
  for (const child of children) if (child.exitCode === null) child.kill("SIGTERM");
  provider.closeAllConnections();
  await new Promise((resolve) => provider.close(resolve));
  await writeFile(path.join(output, "provider-requests.json"), JSON.stringify(requests, null, 2));
  await writeFile(path.join(output, "server.log"), serverLog);
  await writeFile(path.join(output, "verification.json"), JSON.stringify({ scratch, checks }, null, 2));
}
console.log(`Actual ${host} browser checks passed. Evidence: ${output}`);
