import { readFileSync } from "node:fs";
import { getActiveSkills, type ExtensionAPI, type ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";
import nixosWikiExtension from "./index.ts";

/** Native admission comes first. Shared selections apply only with the active TUI selector. */
export async function nixosSkillIsLoaded(pi: ExtensionAPI, ctx: ExtensionContext): Promise<boolean> {
  const skill = getActiveSkills().find((skill) => skill.name === "nixos-local" && !skill.hide);
  if (!skill) return false;
  try {
    if (!readFileSync(skill.filePath, "utf8").trim()) return false;
    if (ctx.mode !== "tui" || !pi.getCommands().some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
    const defaults = await readResourceDefaults();
    let config: unknown;
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === "webui-skills-config") config = entry.data;
    }
    const directive = branchResourceDirective(config, "skills");
    if (directive.pinned) {
      return (directive.names === null || directive.names.includes("nixos-local"))
        && !directive.legacyDisabledNames?.includes("nixos-local");
    }
    const selection = resolveResourceSelection(defaults, "skills", ctx.model?.provider, ctx.model?.id);
    return selection.names === null || selection.names.includes("nixos-local");
  } catch {
    // An unreadable skill or selection file must not activate skill-based routing.
    return false;
  }
}

export default function nixosWikiOmp(pi: ExtensionAPI) {
  // Shared tools and UI use the common subset. Only prompt and skill contracts differ.
  nixosWikiExtension(pi as unknown as Parameters<typeof nixosWikiExtension>[0], {
    skillIsLoaded: (ctx) => nixosSkillIsLoaded(pi, ctx as unknown as ExtensionContext),
    // Native abort discards staged messages and its toast. Keep setup guidance visible.
    setMissingDocsWarning: (warning, ctx) => {
      if (ctx.hasUI) ctx.ui.setWidget("nixoswiki-missing-docs", warning ? [warning] : undefined);
      else if (warning) process.stderr.write(`${warning}\n`);
    },
  });
}
