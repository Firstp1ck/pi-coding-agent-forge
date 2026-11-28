import { getActiveSkills, type ExtensionAPI, type ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";
import { raspberryPiStart, registerRaspberryPiTools } from "./index.ts";

export async function raspberryPiSkillEnabled(pi: ExtensionAPI, ctx: ExtensionContext): Promise<boolean> {
  const name = "raspberrypi-local";
  if (!getActiveSkills().some((skill) => skill.name === name && !skill.hide)) return false;
  if (ctx.mode !== "tui" || !pi.getCommands().some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
  try {
    // Read even for pinned branches: an unreadable active profile must fail closed.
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
    // Independent hardware topic detection still runs when a skill cannot be admitted.
    return false;
  }
}

export default function raspberryPiOmpExtension(pi: ExtensionAPI) {
  let clearWarning: (() => void) | undefined;
  pi.on("input", async (event, ctx) => {
    if (event.source === "extension") return;
    const text = event.text.trimStart();
    // Input hooks precede OMP command dispatch, including setup and shell escapes.
    if (text.startsWith("/") || text.startsWith("!") || /^\$\$?(?:\s|$)/.test(text)) return;
    const result = await raspberryPiStart(event.text, await raspberryPiSkillEnabled(pi, ctx), { ui: ctx.ui, abort() {} });
    if (!result?.message) return;
    pi.sendMessage(result.message, { triggerTurn: false });
    if (!ctx.hasUI) process.stderr.write(`${result.message.content}\n`);
    return { handled: true };
  });
  pi.on("before_agent_start", async (event, ctx) => {
    if (("messageType" in event && event.messageType === "custom") || event.reason === "revive") return;
    const result = await raspberryPiStart(event.prompt ?? "", await raspberryPiSkillEnabled(pi, ctx), ctx);
    if (!result) return;
    // OMP discards transient notices when a start hook aborts.
    if (result.message) {
      if (ctx.hasUI) {
        ctx.ui.setWidget("raspberrypi-wiki-local-missing-docs", [result.message.content]);
        clearWarning = () => ctx.ui.setWidget("raspberrypi-wiki-local-missing-docs", undefined);
      } else process.stderr.write(`${result.message.content}\n`);
    } else if (ctx.hasUI) ctx.ui.setWidget("raspberrypi-wiki-local-missing-docs", undefined);
    return { ...(result.message ? { message: result.message } : {}), systemPrompt: [...event.systemPrompt, result.guidance] };
  });
  // The shared commands use no completions, and tools share TypeBox and leading execute arguments.
  // Pi permits async completion callbacks; these shared registrations supply none.
  registerRaspberryPiTools(pi as unknown as Parameters<typeof registerRaspberryPiTools>[0], (ok) => {
    if (ok) {
      clearWarning?.();
      clearWarning = undefined;
    }
  });
}
