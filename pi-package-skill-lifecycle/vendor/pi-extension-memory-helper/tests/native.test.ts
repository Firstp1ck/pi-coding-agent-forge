import { expect, test } from "bun:test";
import piEntry from "../index";
import ompEntry from "../omp";

function definitions(entry: typeof piEntry) {
  const tools: any[] = [];
  const commands: string[] = [];
  entry({ registerTool: (tool: any) => tools.push(tool), registerCommand: (name: string) => commands.push(name) } as never);
  return { tools, commands };
}

test("OMP marks exactly the two mutation tools exclusive and preserves Pi contracts", () => {
  const pi = definitions(piEntry);
  const omp = definitions(ompEntry as typeof piEntry);
  expect(omp.commands).toEqual(pi.commands);
  expect(omp.tools.map(t => t.name)).toEqual([
    "remember_note", "memory_search", "skill_memory_add", "skill_memory_read", "skill_memory_search", "skill_memory_list",
  ]);
  for (const [i, tool] of omp.tools.entries()) {
    const { execute, concurrency, ...contract } = tool;
    const { execute: _piExecute, ...piContract } = pi.tools[i];
    expect(contract).toEqual(piContract);
    expect(concurrency).toBe(["remember_note", "skill_memory_add"].includes(tool.name) ? "exclusive" : undefined);
    expect(pi.tools[i].concurrency).toBeUndefined();
  }
});
