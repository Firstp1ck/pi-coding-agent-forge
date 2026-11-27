import { realpathSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import type { ExtensionAPI, ExtensionContext, Skill, SlashCommandInfo } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";

const CUSTOM_TYPE = "webui-skills-config";
const COMMAND = "firstpick-skills";

function branchConfig(ctx: ExtensionContext) {
  return ctx.sessionManager.getBranch().filter((entry) => entry.type === "custom" && entry.customType === CUSTOM_TYPE).at(-1)?.data;
}

function contextKey(ctx: ExtensionContext, model = ctx.model): string {
  return JSON.stringify([ctx.sessionManager.getSessionId(), ctx.cwd, model?.provider, model?.id, branchConfig(ctx)]);
}

/** Only host-admitted skills belong here. Never rediscover roots excluded by native settings. */
export function loadedOmpSkills(skills: readonly Skill[], commands: readonly SlashCommandInfo[]): Skill[] {
  const loaded = new Map(skills.map((skill) => [skill.name, skill]));
  for (const command of commands) {
    if (command.source !== "skill" || !command.name.startsWith("skill:") || !command.path) continue;
    const name = command.name.slice(6);
    if (!loaded.has(name)) loaded.set(name, {
      name, description: command.description ?? "", filePath: command.path,
      baseDir: dirname(command.path), source: "OMP loaded",
    });
  }
  return [...loaded.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

/** Preserve prompt blocks and other extensions' instructions; replace only the native skill list. */
export function filterOmpSkillPrompt(prompt: string, skills: readonly Skill[]): string {
  const section = skills.length ? `<skills>\n${skills.map((skill) => `<skill name="${xml(skill.name)}">\n${xml(skill.description)}\n</skill>`).join("\n")}\n</skills>` : "";
  return prompt.replace(/<skills>[\s\S]*?<\/skills>/g, section);
}

function canonical(path: string, cwd: string): string {
  const absolute = resolve(cwd, path);
  try { return realpathSync(absolute); } catch { return absolute; }
}

/** Match OMP's longest registered URI name, including collision namespaces. */
export function skillForRead(path: string, catalog: readonly Skill[], cwd: string): Skill | string | undefined {
  if (path.startsWith("skill://")) {
    const target = path.slice(8).split(/[?#]/, 1)[0];
    let decoded: string;
    try { decoded = decodeURIComponent(target); } catch { return target; }
    return [...catalog].sort((a, b) => b.name.length - a.name.length)
      .find((skill) => decoded === skill.name || decoded.startsWith(`${skill.name}/`)) ?? decoded;
  }
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(path)) return undefined;
  const target = canonical(path, cwd);
  return catalog.find((skill) => {
    const base = canonical(skill.baseDir, cwd);
    return target === canonical(skill.filePath, cwd) || target === base || target.startsWith(base + sep);
  });
}

export function setupOmpSkills(
  pi: ExtensionAPI,
  getLoadedSkills: () => readonly Skill[],
  registerScopedResourceCommand: (pi: ExtensionAPI, config: {
    commandName: string; resourceType: string; resourceLabel: string; selectionKey: string; customType: string;
    getVisibleNames: () => Promise<string[]>;
    getResourcePresentation: () => Promise<{ name: string; description: string; discovery: string }[]>;
    getRuntimeNames: () => Promise<string[]>;
    getEnabledNames: () => Promise<string[]>;
    recompute: (ctx: ExtensionContext, model?: ExtensionContext["model"]) => Promise<boolean>;
  }) => void,
  readTargets: (input: string, cwd: string) => Promise<string[]> = async (input) => [input],
): void {
  let active = false;
  let catalog: Skill[] = [];
  let enabled: Set<string> | null = null;
  let legacyDisabled = new Set<string>();
  let policyKey: string | undefined;
  let generation = 0;
  let reads = Promise.resolve();

  const refreshCatalog = () => { catalog = loadedOmpSkills(getLoadedSkills(), pi.getCommands()); };
  const runtimeNames = () => catalog.map((skill) => skill.name);
  const isEnabled = (name: string) => catalog.some((skill) => skill.name === name)
    && (enabled?.has(name) ?? true) && !legacyDisabled.has(name);

  async function readPolicy(ctx: ExtensionContext, model = ctx.model): Promise<boolean> {
    const key = contextKey(ctx, model);
    const request = generation;
    const isCurrent = () => active && generation === request && contextKey(ctx) === key;
    try {
      // Native identity is needed to deny raw skill-file reads even when the first defaults read fails.
      refreshCatalog();
      const defaults = await readResourceDefaults();
      if (!isCurrent()) return false;
      const directive = branchResourceDirective(branchConfig(ctx), "skills");
      const selection = directive.pinned ? { names: directive.names }
        : resolveResourceSelection(defaults, "skills", model?.provider, model?.id);
      enabled = selection.names === null ? null : new Set(selection.names);
      legacyDisabled = new Set(directive.legacyDisabledNames ?? []);
      policyKey = key;
      return true;
    } catch (error) {
      ctx.ui.notify(`Skill defaults could not be read: ${error instanceof Error ? error.message : String(error)}`, "error");
      // Keep a last-good policy only for the same branch, model and session.
      return isCurrent() && policyKey === key;
    }
  }

  function recompute(ctx: ExtensionContext, model = ctx.model): Promise<boolean> {
    const result = reads.then(() => readPolicy(ctx, model));
    reads = result.then(() => undefined, () => undefined);
    return result;
  }

  registerScopedResourceCommand(pi, {
    commandName: COMMAND, resourceType: "skills", resourceLabel: "Skills",
    selectionKey: "enabledSkills", customType: CUSTOM_TYPE,
    getVisibleNames: async () => { refreshCatalog(); return runtimeNames(); },
    getResourcePresentation: async () => catalog.map((skill) => ({
      name: skill.name, description: skill.description, discovery: skill.source || "OMP loaded",
    })),
    getRuntimeNames: async () => runtimeNames(),
    getEnabledNames: async () => enabled ? [...enabled] : runtimeNames().filter(isEnabled),
    recompute,
  });

  pi.on("session_start", async (_event, ctx) => {
    generation += 1;
    active = ctx.mode === "tui";
    if (active) await recompute(ctx);
  });
  for (const event of ["session_tree", "session_switch", "session_branch", "session_clear"] as const) {
    pi.on(event, async (_event, ctx) => { if (active && ctx.mode === "tui") { generation += 1; await recompute(ctx); } });
  }
  pi.on("model_select", async (event, ctx) => { if (active && ctx.mode === "tui") { generation += 1; await recompute(ctx, event.model); } });
  pi.on("session_shutdown", () => { active = false; generation += 1; policyKey = undefined; });

  pi.on("input", async (event, ctx) => {
    if (!active || ctx.mode !== "tui") return;
    const text = event.text.trimStart();
    // OMP also expands inline /skill: tokens, but not within other commands or local execution.
    if ((text.startsWith("/") && !text.startsWith("/skill:")) || text.startsWith("!") || /^\$\$?(?:\s|$)/.test(text)) return;
    const names = [...text.matchAll(/(?:^|\s)\/skill:([^\s/]+(?:\/[^\s/]+)?)(?=\s|$)/g)].map((match) => match[1]);
    if (!names.length) return;
    const ready = await recompute(ctx);
    const denied = names.find((name) => !ready || !isEnabled(name));
    if (denied) {
      ctx.ui.notify(`Skill /skill:${denied} is disabled or unavailable by /${COMMAND}.`, "warning");
      return { handled: true };
    }
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (!active || ctx.mode !== "tui") return;
    const ready = await recompute(ctx);
    const selected = ready ? catalog.filter((skill) => isEnabled(skill.name) && !skill.hide) : [];
    return { systemPrompt: event.systemPrompt.map((part) => filterOmpSkillPrompt(part, selected)) };
  });

  pi.on("context", async (event, ctx) => {
    if (!active || ctx.mode !== "tui") return;
    const ready = await recompute(ctx);
    const selected = ready ? catalog.filter((skill) => isEnabled(skill.name) && !skill.hide) : [];
    // OMP can announce native registry changes outside the system-prompt blocks.
    // Rewrite only these host notices, preserving historical user-invoked skill bodies.
    return { messages: event.messages.map((message) => message.role === "custom"
      && (message.customType === "skill-notice" || message.customType === "skillful-notice")
      ? { ...message, content: `Current /${COMMAND} selection.\n${filterOmpSkillPrompt("<skills></skills>", selected)}` }
      : message) };
  });

  pi.on("tool_call", async (event, ctx) => {
    if (!active || ctx.mode !== "tui" || event.toolName !== "read" || typeof event.input.path !== "string") return;
    const ready = await recompute(ctx);
    const requestedContext = contextKey(ctx);
    const matchingPolicy = ready && policyKey === requestedContext;
    try {
      const targets = await readTargets(event.input.path, ctx.cwd);
      if (requestedContext !== contextKey(ctx) || !active) {
        return { block: true, reason: "Skill selection changed while resolving read targets. Retry the read." };
      }
      for (const path of targets) {
        const skill = skillForRead(path, catalog, ctx.cwd);
        if (skill && (!matchingPolicy || !isEnabled(typeof skill === "string" ? skill : skill.name))) {
          return { block: true, reason: `Skill access is disabled or unavailable by /${COMMAND}: ${typeof skill === "string" ? skill : skill.name}` };
        }
      }
    } catch (error) {
      return { block: true, reason: `Skill access could not be checked for read: ${error instanceof Error ? error.message : String(error)}` };
    }
  });
}
