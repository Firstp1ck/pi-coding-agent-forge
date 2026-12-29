// Adapted from Pi Roam 1.10.0 docs/recipes/rc-approvals/test/e2e.test.ts.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm, readFile, writeFile, mkdir, copyFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	RequestInbox,
	type SessionId,
	type JsonObject,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { GuardKind } from "../src/contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let temp: string;
let judge: string;
let t: TestServer;
let folder: FolderPath;
let owner: PagePerson;
let home: WorkspaceId;

beforeEach(async () => {
	temp = await mkdtemp(join(tmpdir(), "guard-e2e-"));
	folder = ids.folder(join(temp,"work"));
	judge = join(temp, "judge");
	const plugin = join(temp,"plugin");
	for (const dir of [folder,judge,plugin]) await mkdir(dir);
	await cp(join(ROOT, "src"), join(plugin, "src"), { recursive: true });
	for (const f of ["plugin.json", "README.md"]) {
		await copyFile(join(ROOT, f), join(plugin, f));
	}
	// Relocate the config root and shorten the test deadline. Never use the owner's CLI, sign-in or real reviewer in this test.
	const reviewer = join(plugin, "src", "reviewer.ts");
	const source = await readFile(reviewer, "utf8");
	const isolated = source.replace('join(homedir(), ".config/pi/benchmark-judge")', JSON.stringify(judge)).replace("timeout = 45000", "timeout = 900");
	assert.notEqual(source,isolated);
	await writeFile(reviewer, isolated);
	await writeFile(join(judge,"mock-pi"), `#!/usr/bin/node
const fs = require("node:fs");
const call = JSON.parse(fs.readFileSync(0,"utf8"));
fs.appendFileSync("reviews",call.tool+"\\n");
const cmd = call.arguments.command || "";
if (cmd.includes("crash")) process.exit(1);
const model = cmd.includes("mismatch") ? "different" : "judge";
const text = cmd.includes("invalid") ? "maybe" : cmd.includes("refused") ? "DENY" : "ALLOW";
if (cmd.includes("timeout")) setTimeout(()=>{}, 5000);
console.log(JSON.stringify({type:"message_end", message:{role:"assistant",provider:"fake",model,stopReason:"stop",content:[{type:"text",text}]}}));
`,{mode:0o700});
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Home", input: { folder }, by },
			ctx,
		);
		// Apply only to sessions under this project.
		await makeThing(
			things,
			GuardKind,
			{ workspace, name: "Benchmark Guard", input: {}, by },
			ctx,
		);

		return workspace;
	});
});

afterEach(async () => {
	await t?.close(context);
	await rm(temp, { recursive: true, force: true });
});

it("executes an approved command without a human request", async () => {
	const view = await send(await sessionCalling("touch approved.txt"));
	assert.ok(existsSync(join(folder,"approved.txt")),lastToolResult(view));
	assert.equal(await inboxCount(),0);
	assert.equal(await readFile(join(judge,"reviews"),"utf8"), "bash\n");
});

it("refuses a denied command without a human request", async () => {
	const view = await send(await sessionCalling("touch refused.txt"));
	assert.equal(existsSync(join(folder,"refused.txt")),false);
	assert.match(lastToolResult(view), /reviewer denied/);
	assert.equal(await inboxCount(),0);
});

for (const scenario of ["invalid", "crash", "mismatch", "timeout"]) {
	it(`blocks a reviewer ${scenario} without asking a person`, async () => {
		const view = await send(await sessionCalling(`touch ${scenario}.txt`));
		assert.equal(existsSync(join(folder, `${scenario}.txt`)), false);
		assert.match(lastToolResult(view), /Reviewer unavailable/);
		assert.equal(await inboxCount(), 0);
	});
}

it("does not dispatch when the profile is for a different session", async () => {
	const session = await sessionCalling("touch refused.txt");
	await configure("another-session");
	const view = await send(session);
	assert.match(lastToolResult(view), /Reviewer unavailable/);
	assert.equal(existsSync(join(folder,"refused.txt")),false);
	assert.equal(existsSync(join(judge,"reviews")),false);
});

it("refuses to let the model judge itself", async () => {
	const session = await sessionCalling("touch self.txt");
	await configure(session,"faux-1");
	const view = await send(session);
	assert.match(lastToolResult(view), /different reviewer/);
	assert.equal(existsSync(join(folder,"self.txt")),false);
	assert.equal(existsSync(join(judge,"reviews")),false);
});

it("allows an ordinary local file write", async () => {
	const session = await runTool("write", { path: "demo.js", content: "// test" });
	const view = await send(session);
	assert.ok(existsSync(join(folder, "demo.js")), lastToolResult(view));
});

it("blocks an absolute file path before writing", async () => {
	const path = join(folder, "not-written.js");
	const view = await send(await runTool("write", { path, content: "test" }));
	assert.match(lastToolResult(view), /Benchmark Guard/);
	assert.equal(existsSync(path), false);
});

it("checks file tools nested inside Code Mode", async () => {
	const path = join(folder, "nested.txt");
	const code = `return await tools.write(${JSON.stringify({ path, content: "test" })})`;
	const view = await send(await runTool("codemode", { code }));
	assert.match(lastToolResult(view), /Benchmark Guard/);
	assert.equal(existsSync(path), false);
});

it("reviews nested Bash separately even when the outer script is approved", async () => {
	const code = 'return await tools.bash({ command: "touch refused.txt" })';
	const view = await send(await runTool("codemode", { code }));
	assert.match(lastToolResult(view), /reviewer denied/);
	assert.equal(existsSync(join(folder,"refused.txt")),false);
	assert.equal(await readFile(join(judge,"reviews"),"utf8"), "codemode\nbash\n");
});

it("allows a native widget through Code Mode", async () => {
	const code = 'const {widget} = await tools.pi__html_widgets__widget__make({name:"Mini", html:"<!doctype html><button>Play</button>"}); await tools.pi__things__workspace__open({thing:widget}); return "widget-opened";';
	const view = await send(await runTool("codemode", { code }));
	assert.match(lastToolResult(view), /widget-opened/);
});

it("does not affect a sibling without a guard", async () => {
	const other = await asServer(async ctx => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		return (await makeWorkspace(things, Project, {workspace: await things.pi({}, ctx), name: "Other", input: {folder}, by},ctx)).workspace;
	});
	const view = await send(await runTool("bash", {command: "touch ordinary.txt"}, other));
	assert.ok(existsSync(join(folder,"ordinary.txt")), lastToolResult(view));
	assert.equal(existsSync(join(judge,"reviews")),false);
	assert.equal(await inboxCount(),0);
});

/** A session in Home whose model calls bash with `command`, then answers "Done.". */
async function sessionCalling(command: string): Promise<SessionId> {
	return runTool("bash", {command});
}

async function runTool(tool: string, args: JsonObject, workspace = home): Promise<SessionId> {
	const provider = await testModelProvider(
		t,
		{ workspace, by: owner, script: [callAnswer(tool, args), "Done."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace, name: "Errands", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
	await configure(session);
	return session;
}

async function configure(session:string, model="judge") {
	await writeFile(join(judge,"reviewer.json"),JSON.stringify({session,pi:join(judge,"mock-pi"),provider:"fake",model,goal:"Run fixtures"}));
}

/** Sends the owner's input to `session` and waits for the agent's answer; the conversation's window then. */
async function send(session: SessionId): Promise<ConversationView> {
	await as(owner, async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")!.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return answerIn(session);
}

/** Waits for the agent's answer in `session`'s main conversation; the conversation's window then. */
function answerIn(session: SessionId): Promise<ConversationView> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return (await until(read.view, (view) => answered(view as ConversationView | null), within("the answer", ctx)))!;
	}) as Promise<ConversationView>;
}

/** `session`'s main conversation, as the caller of `ctx` holds it. */
async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}

/** How many requests the owner may answer now. */
function inboxCount() {
	return as(owner, async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
}

/** Whether a conversation's window holds the agent's final answer. */
function answered(view: ConversationView | null): boolean {
	return view?.entries.some((entry) => entry.kind === "pi.assistant" && textOf(entry) === "Done.") ?? false;
}

/** The text of the window's last tool result. */
function lastToolResult(view: ConversationView): string {
	const results = view.entries.filter((entry) => entry.kind === "pi.tool-result");
	const message = (results.at(-1) as EntryRecord | undefined)?.model?.[0];
	if (message?.role !== "toolResult") return "";
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

/** An answer's text: its message's text parts, joined. */
function textOf(entry: EntryRecord): string | undefined {
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	return message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
}

function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}
