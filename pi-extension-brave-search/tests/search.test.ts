import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import braveSearch from "../index.ts";

// All requests cross a real HTTP boundary. Only this fixture redirects the exact
// production Brave route; other destinations are rejected before any network I/O.
test("search and setup retain their Pi contract through the shared implementation", async (t) => {
	const originalCwd = process.cwd();
	const originalEnv = { ...process.env };
	const originalFetch = globalThis.fetch;
	const work = mkdtempSync(path.join(tmpdir(), "brave-test-"));
	const agent = path.join(work, "agent");
	mkdirSync(agent);
	process.chdir(work);
	process.env.PI_CODING_AGENT_DIR = agent;
	delete process.env.BRAVE_SEARCH_API_KEY;
	delete process.env.BRAVE_SEARCH_RESULT_COUNT;
	const requests: Array<{ url: string; key: string; time: number }> = [];
	const fixture = { web: { results: [
		{ title: "Web first", url: "https://www.example.test/topic/?utm_source=fixture#part", description: "Web excerpt", extra_snippets: ["More evidence"], age: "today" },
		{ title: "Duplicate", url: "https://example.test/topic", description: "Discard me" },
	] }, news: { results: [{ title: "News second", url: "https://news.example.test/item", description: "News excerpt" }] },
	videos: { results: [{ title: "Video third", url: "https://video.example.test/watch", description: "Video excerpt" }] } };
	const server = createServer((req, res) => {
		const url = new URL(req.url!, "http://fixture");
		requests.push({ url: url.search, key: String(req.headers["x-subscription-token"]), time: Date.now() });
		if (url.searchParams.get("q") === "active-abort") return;
		if (url.searchParams.get("q") === "http-error") { res.writeHead(429, "Too Many Requests"); res.end("synthetic quota"); return; }
		res.setHeader("Content-Type", "application/json");
		res.end(JSON.stringify(url.searchParams.get("q") === "empty" ? {} : url.searchParams.get("q") === "wide" ?
			{ web: { results: [{ title: "Wide", url: "https://example.test/wide", description: "é".repeat(30_000) }] } } : url.searchParams.get("q") === "large" ?
			{ web: { results: [{ title: "Large", url: "https://example.test/large", description: "row\n".repeat(3000) }] } } : fixture));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const address = server.address() as { port: number };
	globalThis.fetch = (input, init) => {
		const url = new URL(String(input));
		assert.equal(url.origin + url.pathname, "https://api.search.brave.com/res/v1/web/search");
		return originalFetch(`http://127.0.0.1:${address.port}/${url.search}`, init);
	};
	const commands = new Map<string, any>();
	let tool: any;
	braveSearch({ on() {}, registerCommand(name, command) { commands.set(name, command); }, registerTool(value) { tool = value; } } as any);
	const notices: string[] = [];
	const ui = (answers: Array<string | undefined> = [], confirm = true) => ({ ui: {
		confirm: async () => confirm, input: async () => answers.shift(), select: async () => answers.shift(),
		notify: (message: string) => notices.push(message),
	} });
	const execute = (query: string, extra = {}, signal?: AbortSignal) => tool.execute("fixture", { query, ...extra }, signal);
	try {
		await t.test("missing key and cancelled setup never save or search", async () => {
			await assert.rejects(execute("missing"), /not set/);
			await commands.get("brave-search-setup").handler("", ui([], false));
			await commands.get("brave-search-setup").handler("", ui([undefined]));
			await commands.get("brave-search-setup").handler("", ui(["synthetic-cancel", undefined]));
			assert.equal(existsSync(path.join(work, ".env")), false);
			assert.equal(existsSync(path.join(agent, ".env")), false);
			assert.equal(requests.length, 0);
		});
		await t.test("setup saves user and workspace keys; status omits key text", async () => {
			await commands.get("brave-search-setup").handler("", ui(["synthetic-user", "Pi global .env"]));
			assert.match(readFileSync(path.join(agent, ".env"), "utf8"), /BRAVE_SEARCH_API_KEY="synthetic-user"/);
			delete process.env.BRAVE_SEARCH_API_KEY;
			writeFileSync(path.join(agent, ".env"), "");
			await commands.get("brave-search-setup").handler("", ui(["synthetic-workspace", "Current workspace .env"]));
			assert.match(readFileSync(path.join(work, ".env"), "utf8"), /BRAVE_SEARCH_API_KEY="synthetic-workspace"/);
			await commands.get("brave-search-status").handler("", ui());
			assert.ok(notices.every((message) => !message.includes("synthetic-")));
		});
		await t.test("environment, workspace, user key precedence and count defaults", async () => {
			writeFileSync(path.join(agent, ".env"), "BRAVE_SEARCH_API_KEY=synthetic-user\nBRAVE_SEARCH_RESULT_COUNT=7\n");
			process.env.BRAVE_SEARCH_API_KEY = "synthetic-env";
			await execute("environment");
			assert.equal(requests.at(-1)!.key, "synthetic-env");
			delete process.env.BRAVE_SEARCH_API_KEY;
			await execute("workspace");
			assert.equal(requests.at(-1)!.key, "synthetic-workspace");
			writeFileSync(path.join(work, ".env"), "");
			const result = await execute("user");
			assert.equal(requests.at(-1)!.key, "synthetic-user");
			assert.equal(result.details.requestedWebResultCount, 7);
			process.env.BRAVE_SEARCH_RESULT_COUNT = "invalid";
			assert.equal((await execute("fallback")).details.requestedWebResultCount, 5);
			process.env.BRAVE_SEARCH_RESULT_COUNT = "99";
			assert.equal((await execute("clamped")).details.requestedWebResultCount, 20);
			delete process.env.BRAVE_SEARCH_RESULT_COUNT;
		});
		await t.test("result count validates, clamps, persists and cancels", async () => {
			await commands.get("brave-search-results").handler("", ui(["2.5"]));
			assert.match(notices.at(-1)!, /Invalid result count/);
			await commands.get("brave-search-results").handler("", ui(["21"]));
			assert.match(readFileSync(path.join(agent, ".env"), "utf8"), /BRAVE_SEARCH_RESULT_COUNT="20"/);
			await commands.get("brave-search-results").handler("", ui([undefined]));
			assert.match(notices.at(-1)!, /remains 20/);
			writeFileSync(path.join(work, ".env"), "BRAVE_SEARCH_API_KEY=synthetic-workspace\n");
			await commands.get("brave-search-results").handler("", ui(["0"]));
			assert.match(readFileSync(path.join(work, ".env"), "utf8"), /BRAVE_SEARCH_RESULT_COUNT="1"/);
			await commands.get("brave-search-results").handler("", ui(["5"]));
		});
		await t.test("filters, ordering, duplicates and extra snippets match the fixture", async () => {
			const result = await execute("synthetic scoped query", { count: 2, country: "CH", search_lang: "de", freshness: "pw", safesearch: "strict", result_filter: "web,news,videos", extra_snippets: true, spellcheck: false, goggles: ["https://example.test/a", "https://example.test/b"] });
			assert.deepEqual(Object.fromEntries(new URLSearchParams(requests.at(-1)!.url)), { q: "synthetic scoped query", count: "2", text_decorations: "false", country: "CH", search_lang: "de", freshness: "pw", safesearch: "strict", result_filter: "web,news,videos", extra_snippets: "true", spellcheck: "false", goggles: "https://example.test/b" });
			assert.deepEqual(new URLSearchParams(requests.at(-1)!.url).getAll("goggles"), ["https://example.test/a", "https://example.test/b"]);
			assert.deepEqual(result.details.results.map((r: any) => [r.title, r.resultType, r.duplicateCount]), [["Web first", "web", 1], ["News second", "news", 0], ["Video third", "videos", 0]]);
			assert.equal(result.details.results[0].canonicalUrl, "https://example.test/topic");
			assert.equal(result.content[0].text, "1. [web] Web first\nhttps://www.example.test/topic/?utm_source=fixture#part\nWeb excerpt\nExtra: More evidence\nAge: today\nDuplicates removed: 1\n\n2. [news] News second\nhttps://news.example.test/item\nNews excerpt\n\n3. [videos] Video third\nhttps://video.example.test/watch\nVideo excerpt");
		});
		await t.test("empty, HTTP errors and output truncation", async () => {
			assert.equal((await execute("empty")).content[0].text, "No results found.");
			await assert.rejects(execute("http-error"), /429 Too Many Requests - synthetic quota/);
			const large = await execute("large");
			assert.equal(large.details.truncation.outputLines, 2000);
			assert.ok(large.details.truncation.outputBytes <= 50 * 1024);
			assert.match(large.content[0].text, /Output truncated/);
			const wide = await execute("wide");
			assert.equal(wide.details.truncation.truncatedBy, "bytes");
			assert.ok(wide.details.truncation.outputBytes <= 50 * 1024);
			assert.ok(wide.details.truncation.totalBytes > 50 * 1024);
			assert.equal(wide.details.results[0].description.length, 30_000, "structured results remain complete");
		});
		await t.test("overlapping active and queued aborts settle and preserve spacing", async () => {
			const start = requests.length;
			const active = new AbortController();
			const queued = new AbortController();
			const first = execute("active-abort", {}, active.signal);
			const second = execute("queued-abort", {}, queued.signal);
			const settled = Promise.allSettled([first, second]);
			while (requests.length === start) await new Promise((resolve) => setTimeout(resolve, 10));
			queued.abort(); active.abort();
			assert.deepEqual((await settled).map((r) => r.status), ["rejected", "rejected"]);
			await execute("after-abort");
			assert.deepEqual(requests.slice(start).map((r) => new URLSearchParams(r.url).get("q")), ["active-abort", "after-abort"]);
			assert.ok(requests.at(-1)!.time - requests[start].time >= 2100);
		});
	} finally {
		globalThis.fetch = originalFetch;
		process.chdir(originalCwd);
		process.env = originalEnv;
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
		rmSync(work, { recursive: true, force: true });
	}
});
