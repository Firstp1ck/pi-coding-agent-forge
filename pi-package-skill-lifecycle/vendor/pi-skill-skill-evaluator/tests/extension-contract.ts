import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import evaluator from "../extensions/skill-evaluator.ts";

const tools = new Map<string, any>();
const calls: { command: string; args: string[] }[] = [];
const api = {
	registerTool(tool: any) { tools.set(tool.name, tool); },
	exec(command: string, args: string[], options: any) {
		calls.push({ command, args });
		return new Promise((resolve, reject) => {
			const child = spawn(command, args, { cwd: options.cwd, signal: options.signal });
			let stdout = "", stderr = "";
			const timeout = setTimeout(() => child.kill(), options.timeout);
			child.stdout.on("data", data => stdout += data);
			child.stderr.on("data", data => stderr += data);
			child.on("error", error => { clearTimeout(timeout); reject(error); });
			child.on("close", code => { clearTimeout(timeout); resolve({ code, stdout, stderr, killed: child.killed }); });
		});
	},
};
evaluator(api as any);
const [cwd, agentDir] = process.argv.slice(2);
assert.ok(cwd && agentDir);
const result = await tools.get("skill_eval_all").execute("fixture", {
	agentDir, noSettings: true, skipTests: true, format: "json",
}, undefined, undefined, { cwd });
assert.equal(result.details.exitCode, 0);
const report = JSON.parse(result.details.stdout);
assert.equal(report.scope.cwd, cwd);
assert.deepEqual(report.skills.map((s: any) => s.name), ["project-only"]);
assert.ok(calls.some(call => call.args.includes("--skip-tests")));
assert.ok(!result.content[0].text.includes("exited with code"));
console.log("Caller project discovery and actual subprocess exit code verified");
