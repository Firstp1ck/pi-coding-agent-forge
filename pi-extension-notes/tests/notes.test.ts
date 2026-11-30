import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import omp from "../omp.ts";
import piEntry from "../index.ts";

// Host callbacks are captured here to control dialog cancellation. Real-host checks
// separately establish native discovery, scheduling, terminal handoff and wire requests.
function fixture(host = omp) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "notes-test-"));
	process.env.PI_NOTES_DIR = path.join(root, "notes");
	process.env.PI_CODING_AGENT_DIR = path.join(root, "agent");
	process.env.PI_NOTES_INCLUDE_RULES_IN_PROMPT = "off";
	const commands = new Map<string, any>(), tools = new Map<string, any>(), events = new Map<string, any>();
	const notices: string[] = [];
	const ctx: any = { cwd: root, hasUI: false, ui: { notify: (text: string) => notices.push(text) } };
	host({ registerCommand: (name: string, command: unknown) => commands.set(name, command),
		registerTool: (tool: any) => tools.set(tool.name, tool), on: (name: string, callback: unknown) => events.set(name, callback) } as any);
	return { root, ctx, tools, events, notices,
		command: (name: string, args = "") => commands.get(name).handler(args, ctx),
		tool: (name: string, args: unknown, signal?: AbortSignal) => tools.get(name).execute("fixture", args, signal, undefined, ctx),
		index: () => JSON.parse(fs.readFileSync(path.join(root, "notes/index.json"), "utf8")),
		bytes: (name: string) => fs.readFileSync(path.join(root, "notes", name), "utf8"),
		cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

for (const [name, entry] of [["OMP", omp], ["Pi", piEntry]] as const) {
	test(`${name} preserves note/index bytes across create, duplicate save, content update, rename and delete`, async () => {
		const f = fixture(entry);
		try {
			await f.command("note", "Backup plan :: Compare local drives");
			assert.equal(f.bytes("backup-plan.md"), "Compare local drives");
			const before = f.index().notes["backup-plan"];
			assert.deepEqual({ slug: before.slug, title: before.title, file: before.file, isRule: before.isRule, preview: before.preview },
				{ slug: "backup-plan", title: "Backup plan", file: "backup-plan.md", isRule: false, preview: "Compare local drives" });
			await f.command("note", "Backup plan :: Choose two drives");
			assert.equal(f.index().notes["backup-plan"].createdAt, before.createdAt);
			assert.equal(Object.keys(f.index().notes).length, 1);
			assert.equal(f.bytes("backup-plan.md"), "Choose two drives");
			assert.equal((await f.tool("note_read", { query: "ACKUP" })).details.note.content, "Choose two drives");
			await f.tool("note_update", { query: "backup", content: "  Keep an offsite copy  " });
			assert.equal(f.bytes("backup-plan.md"), "Keep an offsite copy");
			await f.command("note-title-update", "backup :: Offsite plan");
			assert.equal(f.bytes("offsite-plan.md"), "Keep an offsite copy");
			assert.equal(fs.existsSync(path.join(f.root, "notes/backup-plan.md")), false);
			assert.deepEqual(Object.keys(f.index().notes), ["offsite-plan"]);
			const snapshot = f.bytes("index.json");
			await assert.rejects(f.tool("note_delete", { query: "offsite", confirm: false }), /Deletion blocked/);
			assert.equal(f.bytes("index.json"), snapshot);
			await f.tool("note_delete", { query: "offsite", confirm: true });
			assert.deepEqual(f.index(), { version: 1, notes: {} });
			assert.equal(fs.existsSync(path.join(f.root, "notes/offsite-plan.md")), false);
		} finally { f.cleanup(); }
	});
}

test("OMP refuses deletion after a native dialog settles with an aborted signal", async () => {
	const f = fixture();
	try {
		await f.command("note", "Keep me :: Exact protected bytes");
		const before = f.bytes("index.json"), controller = new AbortController();
		f.ctx.hasUI = true;
		f.ctx.ui.confirm = async (_title: string, _message: string, options: { signal: AbortSignal }) => {
			assert.equal(options.signal, controller.signal);
			controller.abort(new Error("fixture deadline"));
			return true;
		};
		await assert.rejects(f.tool("note_delete", { query: "keep", confirm: true }, controller.signal), /fixture deadline/);
		assert.equal(f.bytes("index.json"), before);
		assert.equal(f.bytes("keep-me.md"), "Exact protected bytes");
		assert.equal(f.tools.get("note_delete").concurrency, "exclusive");
		assert.equal(f.tools.get("note_update").concurrency, "exclusive");
	} finally { f.cleanup(); }
});

test("OMP appends opt-in rules without changing original system blocks; no rules and ordinary notes add nothing", async () => {
	const f = fixture();
	try {
		const blocks = ["  native one\n", "native two\u0000end"];
		const event = { systemPrompt: blocks };
		await f.command("note", "Trip :: Pack a blue notebook");
		assert.equal(await f.events.get("before_agent_start")(event), undefined);
		process.env.PI_NOTES_INCLUDE_RULES_IN_PROMPT = "on";
		assert.equal(await f.events.get("before_agent_start")(event), undefined);
		await f.command("note", "rule-local :: Rule synthetic guidance only");
		const result = await f.events.get("before_agent_start")(event);
		assert.deepEqual(result.systemPrompt.slice(0, 2), blocks);
		assert.deepEqual(blocks, ["  native one\n", "native two\u0000end"]);
		assert.match(result.systemPrompt[2], /### rule-local\nRule synthetic guidance only/);
		assert.doesNotMatch(result.systemPrompt[2], /blue notebook/);
	} finally { f.cleanup(); }
});

test("empty and missing queries refuse changes, and duplicate rename preserves both notes", async () => {
	const f = fixture();
	try {
		await f.command("note", "One :: First bytes");
		await f.command("note", "Two :: Second bytes");
		const before = f.bytes("index.json");
		await f.command("note-title-update", "one :: Two");
		await assert.rejects(f.tool("note_read", { query: " " }), /non-empty/);
		await assert.rejects(f.tool("note_update", { query: "missing", content: "X" }), /not found/);
		await assert.rejects(f.tool("note_delete", { query: "", confirm: true }), /non-empty/);
		assert.equal(f.bytes("index.json"), before);
		assert.equal(f.bytes("one.md"), "First bytes");
		assert.equal(f.bytes("two.md"), "Second bytes");
		await f.command("note");
		assert.match(f.notices.at(-1)!, /without an interactive UI/);
	} finally { f.cleanup(); }
});
