import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";

// Use the frozen component generator as a baseline; do not duplicate its proposal rules.
const [entry, cwd, paramsFile, outputFile] = process.argv.slice(2);
const { default: register } = await import(pathToFileURL(entry).href);
const registered: any[] = [];
register({ registerTool: (tool: any) => registered.push(tool) });
if (registered.length !== 1 || registered[0].name !== "skill_refinement_plan") {
  throw new Error("Unexpected canonical refinement registration");
}
const params = JSON.parse(await fs.readFile(paramsFile, "utf8"));
const result = await registered[0].execute("oracle", params, undefined, undefined, { cwd });
await fs.writeFile(outputFile, JSON.stringify(result, null, 2) + "\n");
