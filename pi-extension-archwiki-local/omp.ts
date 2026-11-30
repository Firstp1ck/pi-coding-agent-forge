import { getActiveSkills, type ExtensionAPI, type ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";
import { archWikiRouting, registerArchWikiTools } from "./index.ts";

/** Native admission comes first; shared profiles apply only with the active TUI selector. */
export async function archSkillIsEnabled(pi: ExtensionAPI, ctx: ExtensionContext): Promise<boolean> {
  const name = "arch-linux-local";
  if (!getActiveSkills().some((skill) => skill.name === name && !skill.hide)) return false;
  if (ctx.mode !== "tui" || !pi.getCommands().some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
  try {
    const defaults = await readResourceDefaults();
    let config: unknown;
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === "webui-skills-config") config = entry.data;
    }
    const directive = branchResourceDirective(config, "skills");
    if (directive.pinned) return (directive.names === null || directive.names.includes(name)) && !directive.legacyDisabledNames?.includes(name);
    const selection = resolveResourceSelection(defaults, "skills", ctx.model?.provider, ctx.model?.id);
    return selection.names === null || selection.names.includes(name);
  } catch {
    return false;
  }
}

export default function archWikiLocalOmp(pi: ExtensionAPI) {
  pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return;
    const text = event.text.trimStart();
    // Input hooks run before native command dispatch, including the setup command itself.
    if (text.startsWith("/") || text.startsWith("!") || /^\$\$?(?:\s|$)/.test(text)) return;
    // Aborting during before_agent_start discards its warning in OMP. Refuse human input earlier.
    const result = await archWikiRouting(event.text, await archSkillIsEnabled(pi, ctx), { ui: ctx.ui, abort() {} });
    if (!result?.message) return;
    pi.sendMessage(result.message, { triggerTurn: false });
    if (!ctx.hasUI) process.stderr.write(`${result.message.content}\n`);
    return { handled: true };
  });
  pi.on("before_agent_start", async (event, ctx) => {
    if (("messageType" in event && event.messageType === "custom") || event.reason === "revive") return;
    const result = await archWikiRouting(event.prompt ?? "", await archSkillIsEnabled(pi, ctx), ctx);
    if (result?.message) {
      if (ctx.hasUI) ctx.ui.setWidget("archwiki-local-missing-docs", [result.message.content]);
      else process.stderr.write(`${result.message.content}\n`);
    } else if (result && ctx.hasUI) {
      ctx.ui.setWidget("archwiki-local-missing-docs", undefined);
    }
    // OMP caches static blocks separately. Append policy without changing those bytes or boundaries.
    if (result) return { ...(result.message ? { message: result.message } : {}), systemPrompt: [...event.systemPrompt, result.guidance] };
  });
  registerArchWikiTools(pi);
}
