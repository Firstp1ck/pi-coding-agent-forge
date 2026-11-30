import { getActiveSkills, type ExtensionAPI, type ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";
import { createWiki, quickshellStart, registerQuickshellTools } from "./index.ts";

async function skillEnabled(pi: ExtensionAPI, ctx: ExtensionContext): Promise<boolean> {
  if (!getActiveSkills().some((skill) => skill.name === "quickshell-local" && !skill.hide)) return false;
  if (ctx.mode !== "tui" || !pi.getCommands().some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
  try {
    const defaults = await readResourceDefaults();
    const branch = ctx.sessionManager.getBranch().filter((entry) => entry.type === "custom" && entry.customType === "webui-skills-config").at(-1);
    const directive = branchResourceDirective(branch?.data, "skills");
    if (directive.pinned) {
      if (directive.names !== null) return directive.names.includes("quickshell-local");
      return !directive.legacyDisabledNames?.includes("quickshell-local");
    }
    const selection = resolveResourceSelection(defaults, "skills", ctx.model?.provider, ctx.model?.id);
    return selection.names === null || selection.names.includes("quickshell-local");
  } catch {
    // An unreadable profile cannot enable a skill; independent topic routing remains available.
    return false;
  }
}

export default function quickshellOmpExtension(pi: ExtensionAPI) {
  const wiki = createWiki();
  pi.on("before_agent_start", async (event, ctx) => {
    if ("messageType" in event && event.messageType === "custom") return;
    const result = await quickshellStart(event.prompt ?? "", await skillEnabled(pi, ctx), wiki);
    if (!result) return;
    if (result.warning) {
      if (ctx.hasUI) ctx.ui.notify(result.warning, "warning");
      else process.stderr.write(`${result.warning}\n`);
    }
    // Native OMP supplies separate static prompt blocks. Preserve every byte and append policy.
    return { systemPrompt: [...event.systemPrompt, result.guidance] };
  });
  registerQuickshellTools(pi as unknown as Parameters<typeof registerQuickshellTools>[0], wiki);
}
