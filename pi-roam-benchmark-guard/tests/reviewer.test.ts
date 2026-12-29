import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { parseDecision, review } from "../src/reviewer.ts";

const expected = { provider: "simulation", model: "test-judge" };
const event = (text: string, extra = {}) => JSON.stringify({ type: "message_end", message: {
	...expected, role: "assistant", stopReason: "stop", content: [{ type: "text", text }], ...extra,
} });

it("accepts only a single completed verdict from the expected model", () => {
	assert.equal(parseDecision(event("ALLOW"), expected), "ALLOW");
	assert.equal(parseDecision(event("DENY"), expected), "DENY");
	for (const reply of ["", "ALLOW", event("Allow"), event("ALLOW because"), event("ALLOW", {provider:"different"}),
		event("ALLOW", {model:"different"}), event("ALLOW", {stopReason:"length"}), event("ALLOW", {stopReason:"error"}),
		[event("ALLOW"),event("DENY")].join("\n"), JSON.stringify({type:"tool_execution_start"})+"\n"+event("ALLOW")]) {
		assert.throws(() => parseDecision(reply, expected));
	}
});

it("uses the real Pi CLI against an isolated loopback stub, with no model tools", async () => {
	const pi = execFileSync("which", ["pi"], { encoding: "utf8" }).trim();
	const dir = await mkdtemp(join(tmpdir(), "guard-cli-"));
	const seen: {model:string; tools?: unknown[]; messages: {role:string;content:unknown}[]}[] = [];
	const server = createServer(async (req, res) => {
		let body = "";
		for await (const chunk of req) body += chunk;
		seen.push(JSON.parse(body));
		res.writeHead(200,{"Content-Type":"text/event-stream"});
		const chunk = (delta: object, finish: string | null) => res.write(`data: ${JSON.stringify({
			id:"mock", object:"chat.completion.chunk", created:1, model:expected.model,
			choices:[{index:0,delta,finish_reason:finish}],
		})}\n\n`);
		chunk({role:"assistant", content: seen.length === 1 ? "ALLOW" : "DENY"},null);
		chunk({},"stop");
		res.end("data: [DONE]\n\n");
	});
	try {
		await new Promise<void>((ready,reject) => server.once("error",reject).listen(0,"127.0.0.1",ready));
		const address = server.address();
		assert.ok(address && typeof address !== "string");
		await mkdir(join(dir,"agent"));
		await writeFile(join(dir,"agent/models.json"), JSON.stringify({ providers: { simulation: {
			baseUrl:`http://127.0.0.1:${address.port}/v1`, api:"openai-completions", apiKey:"local",
			models:[{ id:expected.model, name:"Fake judge", contextWindow:32000, maxTokens:128, reasoning:false, input:["text"] }],
		} } }));
		const profile = { pi, ...expected, goal:"Review sample operations", session:"test" };
		const proposal = JSON.stringify({tool:"read",arguments:{path:"reef.js"}});
		for (const answer of ["ALLOW","DENY"]) {
			assert.equal(await review(profile,proposal,undefined,dir,15000),answer);
		}
		assert.equal(seen.length,2);
		for (const request of seen) {
			assert.equal(request.model,expected.model);
			assert.equal(request.tools?.length ?? 0,0);
			assert.equal(request.messages.filter(m=>m.role==="user").length,1);
			assert.match(JSON.stringify(request.messages),/reef\.js/);
		}
	} finally {
		server.close();
		await rm(dir,{recursive:true,force:true});
	}
});
