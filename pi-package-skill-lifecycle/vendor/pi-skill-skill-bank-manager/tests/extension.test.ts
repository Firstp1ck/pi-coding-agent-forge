import { describe, expect, test } from "bun:test";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import register from "../index";
import registerOmp from "../omp";

async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "skillbank-extension-"));
  const agent = path.join(root, "agent");
  await fs.mkdir(agent);
  const packages = [];
  for (const name of ["alpha", "zeta"]) {
    const dir = path.join(root, name);
    await fs.mkdir(path.join(dir, "skills", name), { recursive: true });
    await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ scripts: { test: "echo harmless" }, pi: { skills: ["./skills"] } }));
    await fs.writeFile(path.join(dir, "skills", name, "SKILL.md"), `---\nname: ${name}\ndescription: Use when auditing synthetic package routing and lifecycle metadata.\n---\n`);
    packages.push(dir);
  }
  await fs.writeFile(path.join(agent, "settings.json"), JSON.stringify({ packages }));
  const original = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agent;
  return { root, async close() {
    if (original === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = original;
    await fs.rm(root, { recursive: true, force: true });
  } };
}

function api(exec = async (..._args: any[]) => ({ stdout: "fixture ok", stderr: "", code: 0, killed: false })) {
  const tools = new Map<string, any>();
  return { tools, exec, registerTool: (tool: any) => tools.set(tool.name, tool), registerCommand() {} };
}

describe("test execution host boundary", () => {
  test("OMP serializes test tools and preserves Pi schemas and other registrations", () => {
    const pi = api(), omp = api();
    register(pi as any); registerOmp(omp as any);
    expect([...omp.tools.keys()]).toEqual([...pi.tools.keys()]);
    for (const [name, tool] of pi.tools) expect(omp.tools.get(name).parameters).toEqual(tool.parameters);
    expect(pi.tools.get("skillbank_run_tests").concurrency).toBeUndefined();
    expect(omp.tools.get("skillbank_run_tests").concurrency).toBe("exclusive");
  });

  test("planning executes nothing and exact skill selection runs one package", async () => {
    const f = await fixture(); let calls = 0;
    try {
      const host = api(async (command, args, options) => {
        calls++; expect(command).toBe("npm"); expect(args).toEqual(["test"]);
        expect(options.cwd).toBe(path.join(f.root, "alpha"));
        return { stdout: "fixture ok", stderr: "", code: 0, killed: false };
      });
      registerOmp(host as any);
      const execute = host.tools.get("skillbank_run_tests").execute;
      const ctx = { cwd: f.root };
      const planned = await execute("id", { includeProject: false }, undefined, undefined, ctx);
      expect(planned.details.run).toBe(false); expect(planned.details.plan).toHaveLength(2); expect(calls).toBe(0);
      const ran = await execute("id", { skill: "alpha", run: true, includeProject: false }, undefined, undefined, ctx);
      expect(ran.details.results).toHaveLength(1); expect(calls).toBe(1);
    } finally { await f.close(); }
  });

  test("pre-cancelled execution refuses to launch even the first package", async () => {
    const f = await fixture(); let calls = 0;
    try {
      const host = api(async () => { calls++; return { stdout: "", stderr: "", code: 0, killed: false }; });
      registerOmp(host as any);
      const controller = new AbortController(); controller.abort();
      await expect(host.tools.get("skillbank_run_tests").execute("id", { run: true, includeProject: false }, controller.signal, undefined, { cwd: f.root })).rejects.toThrow("cancelled");
      expect(calls).toBe(0);
    } finally { await f.close(); }
  });

  test("cancelled host result is retained and no subsequent package is launched", async () => {
    const f = await fixture(); const controller = new AbortController(); let calls = 0;
    try {
      const host = api(async () => { calls++; controller.abort(); return { stdout: "started", stderr: "", code: -1, killed: true }; });
      registerOmp(host as any);
      const result = await host.tools.get("skillbank_run_tests").execute("id", { run: true, includeProject: false }, controller.signal, undefined, { cwd: f.root });
      expect(calls).toBe(1); expect(result.details.results).toHaveLength(1);
      expect(result.details.results[0].result).toEqual({ stdout: "started", stderr: "", code: -1, killed: true });
      expect(result.content[0].text).toContain("Exit: -1 (killed)");
    } finally { await f.close(); }
  });

  test("nonzero exit and timeout results remain distinguishable from success", async () => {
    const f = await fixture();
    try {
      for (const result of [{ stdout: "", stderr: "synthetic failure", code: 7, killed: false }, { stdout: "started", stderr: "", code: -1, killed: true }]) {
        const host = api(async () => result); registerOmp(host as any);
        const ran = await host.tools.get("skillbank_run_tests").execute("id", { run: true, skill: "alpha", includeProject: false }, undefined, undefined, { cwd: f.root });
        expect(ran.details.results[0].result).toEqual(result);
        expect(ran.content[0].text).toContain(`Exit: ${result.code}${result.killed ? " (killed)" : ""}`);
      }
    } finally { await f.close(); }
  });
});
