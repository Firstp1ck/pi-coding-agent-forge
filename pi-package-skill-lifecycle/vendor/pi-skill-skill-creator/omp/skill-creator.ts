import os from "node:os";
import path from "node:path";
import { getAgentDir, settings, type ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { cfgSkillsCustomDirectories } from "@oh-my-pi/pi-coding-agent/extensibility/settings";
import { getActiveSkills } from "@oh-my-pi/pi-coding-agent/extensibility/skills";
import { registerSkillCreator } from "../extensions/skill-creator";

export default function skillCreatorOmp(api: ExtensionAPI): void {
  registerSkillCreator(api, (cwd) => {
    const roots = [
      path.join(getAgentDir(), "skills"),
      path.join(getAgentDir(), "managed-skills"),
      ...[".codex", ".gemini"].map((config) => path.join(os.homedir(), config, "skills")),
      path.join(process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), ".claude"), "skills"),
      ...cfgSkillsCustomDirectories.get(settings).filter((entry): entry is string => typeof entry === "string" && Boolean(entry.trim())),
    ];
    // OMP also walks project ancestors; guard them even if the root is still empty.
    for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
      for (const config of [".claude", ".codex", ".gemini", ".github", ".opencode"]) roots.push(path.join(dir, config, "skills"));
      if (dir === path.dirname(dir) || dir === os.homedir()) break;
    }
    for (const skill of getActiveSkills()) {
      roots.push(skill.containRoot ?? skill.pluginRoot ?? skill.baseDir);
    }
    return { discoveredSkillRoots: roots };
  });
}
