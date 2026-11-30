import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { streamSimple } from "@oh-my-pi/pi-ai";
import { getActiveSkills, type ExtensionAPI, type ExtensionContext } from "@oh-my-pi/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";
import {
  buildClassifierPrompt, CLASSIFIER_SYSTEM_PROMPT, CLASSIFIER_TIMEOUT_MS, createFeatureRouter,
  FEATURE_SKILL_NAME, isPiSubagentChild, parseClassifierDecision,
  type ClassifierPromptInput, type FeatureComplexity,
} from "./routing.ts";

/** Resolve native admission first; shared profiles only apply when their TUI selector is active. */
export async function ompFeatureSkillIsAvailable(pi: ExtensionAPI, ctx: ExtensionContext, complexity: FeatureComplexity): Promise<boolean> {
  const skill = getActiveSkills().find((candidate) => candidate.name === FEATURE_SKILL_NAME && !candidate.hide);
  if (!skill) return false;
  try {
    const requiredPaths = [skill.filePath];
    if (complexity === "complex") requiredPaths.push(join(dirname(skill.filePath), "references", "COMPLEX-FEATURE-CONTRACT.md"));
    if (!requiredPaths.every((path) => readFileSync(path, "utf8").trim())) return false;
    if (ctx.mode !== "tui" || !pi.getCommands().some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
    const defaults = await readResourceDefaults();
    let branchConfig: unknown;
    for (const entry of ctx.sessionManager.getBranch()) {
      if (entry.type === "custom" && entry.customType === "webui-skills-config") branchConfig = entry.data;
    }
    const directive = branchResourceDirective(branchConfig, "skills");
    if (directive.pinned) {
      return (directive.names === null || directive.names.includes(FEATURE_SKILL_NAME))
        && !directive.legacyDisabledNames?.includes(FEATURE_SKILL_NAME);
    }
    const selection = resolveResourceSelection(defaults, "skills", ctx.model?.provider, ctx.model?.id);
    return selection.names === null || selection.names.includes(FEATURE_SKILL_NAME);
  } catch {
    return false;
  }
}

/** One tool-free native request. No session, resource loader, model fallback or conversation history. */
export async function classifyOmpRequest(input: ClassifierPromptInput, model: NonNullable<ExtensionContext["model"]>, ctx: ExtensionContext, signal: AbortSignal) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal.addEventListener("abort", cancel, { once: true });
  if (signal.aborted) cancel();
  // OMP 19.2.1 has no public hook abort signal. Its admitted prompt becomes idle on cancellation.
  const poll = setInterval(() => { if (ctx.isIdle()) cancel(); }, 50);
  const timer = setTimeout(cancel, CLASSIFIER_TIMEOUT_MS);
  const aborted = new Promise<never>((_resolve, reject) => {
    const rejectAbort = () => reject(new Error("Feature request classification canceled or timed out"));
    if (controller.signal.aborted) rejectAbort();
    else controller.signal.addEventListener("abort", rejectAbort, { once: true });
  });
  try {
    const operation = (async () => {
      const apiKey = await ctx.modelRegistry.getApiKey(model, undefined, { signal: controller.signal });
      controller.signal.throwIfAborted();
      if (apiKey === undefined) return undefined;
      const response = await streamSimple(model, {
        systemPrompt: [CLASSIFIER_SYSTEM_PROMPT],
        messages: [{ role: "user", content: buildClassifierPrompt(input), timestamp: Date.now() }],
        tools: [],
      }, { apiKey, signal: controller.signal, disableReasoning: true, maxHttpAttempts: 1, acceptEmptyResponse: true, statefulResponses: false, storeResponses: false }).result();
      if (ctx.isIdle()) cancel();
      controller.signal.throwIfAborted();
      if (!["stop", "length"].includes(response.stopReason) || response.content.some((part) => part.type !== "text" && part.type !== "thinking")) return undefined;
      return parseClassifierDecision(response.content.map((part) => part.type === "text" ? part.text : "").join(""));
    })();
    return await Promise.race([operation, aborted]);
  } finally {
    clearTimeout(timer);
    clearInterval(poll);
    signal.removeEventListener("abort", cancel);
    controller.abort();
  }
}

export default function featureSystemPrompt(pi: ExtensionAPI) {
  const router = createFeatureRouter<NonNullable<ExtensionContext["model"]>, ExtensionContext>({
    classifyRequest: classifyOmpRequest,
    validateFeatureSkill: (_prompt, complexity, ctx) => ompFeatureSkillIsAvailable(pi, ctx, complexity),
    isSubagentChild: isPiSubagentChild,
    isActive: (ctx) => !ctx.isIdle(),
  });
  pi.on("session_start", (_event, ctx) => router.reset(ctx));
  pi.on("session_switch", (_event, ctx) => router.reset(ctx));
  pi.on("session_branch", (_event, ctx) => router.reset(ctx));
  pi.on("session_tree", (_event, ctx) => router.reset(ctx));
  pi.on("session_clear", (_event, ctx) => router.reset(ctx));
  pi.on("session_shutdown", (_event, ctx) => router.reset(ctx));
  pi.on("before_agent_start", (event, ctx) => router.route(event, ctx) as Promise<{systemPrompt: string[]} | undefined>);
}
