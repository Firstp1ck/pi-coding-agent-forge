import { realpathSync } from "node:fs";
import path from "node:path";

export function loadedOmpSkills(skills, commands) {
  const loaded = new Map(skills.map((skill) => [skill.name, skill]));
  for (const command of commands) {
    if (command.source !== "skill" || !command.name.startsWith("skill:") || !command.path) continue;
    const name = command.name.slice(6);
    if (!loaded.has(name)) loaded.set(name, { name, description: command.description || "", filePath: command.path, baseDir: path.dirname(command.path) });
  }
  return [...loaded.values()];
}

const xml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export function filterOmpSkillPrompt(prompt, skills) {
  const visible = skills.filter((skill) => !skill.hide && !skill.disableModelInvocation);
  const section = visible.length ? `<skills>\n${visible.map((skill) => `<skill name="${xml(skill.name)}">\n${xml(skill.description)}\n</skill>`).join("\n")}\n</skills>` : "";
  return prompt.replace(/<skills>[\s\S]*?<\/skills>/g, section);
}

function canonical(value, cwd) {
  const resolved = path.resolve(cwd, value);
  try { return realpathSync(resolved); } catch { return resolved; }
}

export function deniedSkillRead(input, cwd, catalog, enabled) {
  if (/^skill:\/\//i.test(input)) {
    const name = decodeURIComponent(input.slice(8).split(/[?#]/, 1)[0]);
    const skill = [...catalog].sort((a, b) => b.name.length - a.name.length).find((skill) => name === skill.name || name.startsWith(`${skill.name}/`));
    return !skill || !enabled(skill.name) ? skill?.name || name : undefined;
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) return undefined;
  const target = canonical(input, cwd);
  const skill = catalog.find((skill) => {
    const base = canonical(skill.baseDir || path.dirname(skill.filePath), cwd);
    return target === canonical(skill.filePath, cwd) || target === base || target.startsWith(base + path.sep);
  });
  return skill && !enabled(skill.name) ? skill.name : undefined;
}

const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export function filterOmpToolPayload(payload, allowed) {
  if (!record(payload)) return payload;
  let result = payload;
  if (Array.isArray(payload.tools)) {
    const tools = payload.tools.flatMap((tool) => {
      if (!record(tool)) return [tool];
      if (Array.isArray(tool.functionDeclarations)) {
        const declarations = tool.functionDeclarations.filter((entry) => !record(entry) || typeof entry.name !== "string" || allowed(entry.name));
        return declarations.length ? [{ ...tool, functionDeclarations: declarations }] : [];
      }
      const name = record(tool.function) ? tool.function.name : tool.name;
      return typeof name === "string" && !allowed(name) ? [] : [tool];
    });
    result = { ...result, tools };
  }
  if (record(payload.request)) result = { ...result, request: filterOmpToolPayload(payload.request, allowed) };
  if (record(payload.config)) result = { ...result, config: filterOmpToolPayload(payload.config, allowed) };
  return result;
}
