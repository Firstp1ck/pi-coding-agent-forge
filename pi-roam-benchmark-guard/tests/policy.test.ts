import assert from "node:assert/strict";
import { it } from "node:test";
import { decide } from "../src/policy.ts";

it("requires a decision for each shell command, however simple", () => {
	for (const command of ["pwd", "blender -b -P setup.py", "echo ok\necho done"]) {
		assert.deepEqual(decide("bash", { command }), { kind: "review", proposal: JSON.stringify({tool:"bash",arguments:{command}}) });
	}
});

it("rejects malformed or ambiguous requests rather than approving a fragment", () => {
	for (const command of [null, 1, " ", "a".repeat(20001), "hi\u202e", "hey\r", "echo \u0000"]) {
		assert.equal(decide("bash", { command }).kind, "deny");
	}
	assert.equal(decide("bash", {command:"pwd", cwd:"other"}).kind,"deny");
});

it("restricts file tools to simple relative paths", () => {
	for (const tool of ["read", "edit", "write"]) {
		for (const path of ["a.js", "./src/main.js", "models/Fish 1.glb"]) {
			assert.equal(decide(tool, { path }).kind, "review");
		}
		for (const path of [undefined, "", "~", "../other", "a/../b", "src/.env", ".pi/skills/a", "@/tmp/x", "C:\\test", "//server/a", "a\nb"]) {
			assert.equal(decide(tool, { path }).kind, "deny");
		}
	}
});

it("permits widget creation, not targeted workspaces or unrelated tools", () => {
	const make = "pi__html_widgets__widget__make";
	assert.equal(decide(make, {}).kind, "review");
	assert.equal(decide(make, {workspace:"other"}).kind, "deny");
	for (const name of ["pi__html_widgets__widget__run", "pi__subagents__tools__spawn", "pi__agent_to_agent__messages__send", "unknown"]) {
		assert.equal(decide(name, {}).kind, "deny");
	}
});

it("blocks system operations, obvious credentials and oversized calls before review", () => {
	for (const command of ["sudo true", "systemctl status", "echo Bearer sample-only-1234"]) {
		assert.equal(decide("bash", { command }).kind, "deny");
	}
	assert.equal(decide("write", { path:"file", content:"a".repeat(65536) }).kind, "deny");
});
