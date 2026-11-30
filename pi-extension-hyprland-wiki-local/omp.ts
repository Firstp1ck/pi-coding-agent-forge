import { getActiveSkills, type ExtensionAPI, type ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";
import { hyprlandStart, registerHyprlandTools } from "./index.ts";

async function skillEnabled(pi: ExtensionAPI, ctx: ExtensionContext): Promise<boolean> {
  if (!getActiveSkills().some((skill) => skill.name === "hyprland-local" && !skill.hide)) return false;
  // Shared skill profiles are enforced by the selector only in interactive OMP sessions.
  if (ctx.mode !== "tui" || !pi.getCommands().some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
  const branch = ctx.sessionManager.getBranch().filter((entry) => entry.type === "custom" && entry.customType === "webui-skills-config").at(-1);
  const directive = branchResourceDirective(branch?.data, "skills");
  if (directive.pinned) {
    if (directive.names !== null) return directive.names.includes("hyprland-local");
    return !directive.legacyDisabledNames?.includes("hyprland-local");
  }
  try {
    const selection = resolveResourceSelection(await readResourceDefaults(), "skills", ctx.model?.provider, ctx.model?.id);
    return selection.names === null || selection.names.includes("hyprland-local");
  } catch {
    // Unreadable profiles cannot enable a skill; explicit topic routing still runs.
    return false;
  }
}

export default function hyprlandOmpExtension(pi: ExtensionAPI) {
  let clearMissingWarning: (() => void) | undefined;
  pi.on("before_agent_start", async (event, ctx) => {
    if ("messageType" in event && event.messageType === "custom") return;
    const result = await hyprlandStart(event.prompt ?? "", await skillEnabled(pi, ctx), ctx);
    if (result) {
      // OMP drops staged messages and transient notices when a start hook aborts.
      // A widget keeps setup guidance visible after that cancelled submission.
      if (result.message && ctx.hasUI) {
        ctx.ui.setWidget("hyprland-wiki-local-missing-docs", [
          "Hyprland Wiki local lookup stopped. Run /hyprwiki-local-setup.",
          result.message.content,
        ]);
        clearMissingWarning = () => ctx.ui.setWidget("hyprland-wiki-local-missing-docs", undefined);
      } else if (result.message && !ctx.hasUI) {
        process.stderr.write(`${result.message.content}\n`);
      } else if (!result.message) {
        clearMissingWarning?.();
        clearMissingWarning = undefined;
      }
      return { message: result.message, systemPrompt: [...event.systemPrompt, result.guidance] };
    }
  });
  // The six tools use the common TypeBox schema and leading execute arguments on both hosts.
  registerHyprlandTools(pi as unknown as Parameters<typeof registerHyprlandTools>[0], (ok) => {
    if (ok) {
      clearMissingWarning?.();
      clearMissingWarning = undefined;
    }
  });
}
