import { readWebuiSettings } from "../git-workflow-preferences.mjs";
import {
  branchResourceDirective,
  resolveResourceSelection,
} from "../resource-selection.mjs";
import {
  applySupportedSamplingParameters,
  BUILTIN_SAMPLING_APIS,
  filterSupportedSamplingParameters,
  resolveSamplingParameterCapabilities,
} from "../sampling-parameter-capabilities.mjs";
import {
  SamplingParameterValidationError,
  validateSamplingParameterObject,
} from "../../public/sampling-parameter-controls.mjs";

export const TOOLS_CONFIG_TYPE = "webui-tools-config";
export const SKILLS_CONFIG_TYPE = "webui-skills-config";
export const SAMPLING_CONFIG_TYPE = "webui-session-sampling-params-v1";
export const SAMPLING_MAX_KEYS = 128;
export const SAMPLING_MAX_BYTES = 16 * 1024;

export function safeSourceInfo(sourceInfo) {
  if (!sourceInfo || typeof sourceInfo !== "object") return undefined;
  return {
    path: typeof sourceInfo.path === "string" ? sourceInfo.path : undefined,
    source: typeof sourceInfo.source === "string" ? sourceInfo.source : undefined,
    scope: typeof sourceInfo.scope === "string" ? sourceInfo.scope : undefined,
    origin: typeof sourceInfo.origin === "string" ? sourceInfo.origin : undefined,
    baseDir: typeof sourceInfo.baseDir === "string" ? sourceInfo.baseDir : undefined,
  };
}

export function lastBranchConfig(ctx, customType) {
  let found;
  for (const entry of ctx.sessionManager.getBranch()) {
    if (entry?.type === "custom" && entry.customType === customType && entry.data && typeof entry.data === "object") {
      found = entry.data;
    }
  }
  return found;
}

export function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function normalizeSamplingParams(value) {
  if (!isPlainObject(value)) throw new Error("Sampling parameters must be a JSON object");
  const keys = Object.keys(value);
  if (keys.length > SAMPLING_MAX_KEYS) throw new Error(`Sampling parameters may contain at most ${SAMPLING_MAX_KEYS} top-level keys`);
  let serialized;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new Error("Sampling parameters must contain only JSON-compatible values");
  }
  if (Buffer.byteLength(serialized, "utf8") > SAMPLING_MAX_BYTES) {
    throw new Error(`Sampling parameters must be at most ${SAMPLING_MAX_BYTES} bytes`);
  }
  const normalized = JSON.parse(serialized);
  if (!isPlainObject(normalized)) throw new Error("Sampling parameters must be a JSON object");
  return normalized;
}

export function normalizeNameList(value) {
  if (!Array.isArray(value)) return [];
  const names = [];
  const seen = new Set();
  for (const item of value) {
    const name = String(item || "").trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

export function skillBlockPattern(name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\n?  <skill>\\n    <name>${escaped}<\\/name>[\\s\\S]*?  <\\/skill>`, "g");
}

export function replaceAvailableSkillsSection(systemPrompt, skills, formatSkillsForPrompt) {
  const nextSection = typeof formatSkillsForPrompt === "function" ? formatSkillsForPrompt(skills) : "";
  const replacement = nextSection ? `\n${nextSection}\n` : "\n";
  if (systemPrompt.includes("<available_skills>")) {
    return systemPrompt.replace(/\n?The following skills provide[\s\S]*?<\/available_skills>\n?/m, replacement);
  }
  return systemPrompt;
}

export function activeModelKey(model) {
  return model?.provider && model?.id ? `${model.provider}\0${model.id}` : "";
}

/**
 * Host-neutral resource (tools/skills) and sampling parameter policy controller.
 * Imports zero Pi runtime packages so both Pi and OMP hosts share one policy engine.
 */
export function createResourceSamplingPolicy(pi, runtime = {}) {
  let runtimeToolBaseline;
  let enabledTools = new Set();
  let disabledSkills = new Set();
  let inheritedEnabledSkills = null;
  let toolsPinned = false;
  let skillsPinned = false;
  let toolSelectionSource = "runtime";
  let skillSelectionSource = "runtime";
  let resourceGeneration = 0;
  let resourceRecomputeTail = Promise.resolve();
  let resourceRpcActive = false;
  let sessionSamplingParams = {};

  function runtimeTools() {
    return runtimeToolBaseline ??= normalizeNameList(pi.getActiveTools());
  }

  function allToolNames() {
    return pi.getAllTools().map((tool) => tool.name);
  }

  function restoreSamplingParamsFromBranch(ctx) {
    const saved = lastBranchConfig(ctx, SAMPLING_CONFIG_TYPE);
    try {
      sessionSamplingParams = saved?.version === 1 ? normalizeSamplingParams(saved.samplingParams) : {};
    } catch {
      sessionSamplingParams = {};
    }
  }

  function persistSamplingParams() {
    pi.appendEntry(SAMPLING_CONFIG_TYPE, { version: 1, samplingParams: sessionSamplingParams });
  }

  function samplingState(ctx) {
    const model = ctx.model;
    const api = typeof model?.api === "string" ? model.api : null;
    const parameters = resolveSamplingParameterCapabilities(model, { thinkingLevel: ctx.thinkingLevel });
    const supported = Object.values(parameters).some((capability) => capability.supported);
    const defaults = isPlainObject(model?.samplingParams) ? { ...model.samplingParams } : {};
    const session = { ...sessionSamplingParams };
    return {
      session,
      defaults,
      effective: {
        ...filterSupportedSamplingParameters(defaults, parameters),
        ...filterSupportedSamplingParameters(session, parameters),
      },
      support: {
        supported,
        api,
        model: model ? {
          provider: typeof model.provider === "string" ? model.provider : null,
          id: typeof model.id === "string" ? model.id : null,
          name: typeof model.name === "string" ? model.name : null,
        } : null,
        parameters,
        compatibleApis: [...BUILTIN_SAMPLING_APIS],
        message: supported
          ? "Session sampling parameters apply to subsequent provider requests."
          : api
            ? `Session sampling parameters are stored but not applied to ${api}.`
            : "Session sampling parameters are stored but no active model is available.",
      },
    };
  }

  function setSamplingParams(ctx, payload) {
    const normalized = normalizeSamplingParams(payload?.samplingParams);
    const validation = validateSamplingParameterObject(normalized);
    if (!validation.valid) {
      throw new SamplingParameterValidationError(
        `Invalid sampling parameters: ${Object.values(validation.errors).join(" ")}`,
        validation.errors,
      );
    }
    sessionSamplingParams = normalized;
    persistSamplingParams();
    return samplingState(ctx);
  }

  function resetSamplingParams(ctx) {
    sessionSamplingParams = {};
    persistSamplingParams();
    return samplingState(ctx);
  }

  async function readGlobalResourceDefaults() {
    return (await readWebuiSettings()).resourceDefaults;
  }

  function persistToolsState(mode = "explicit") {
    pi.appendEntry(TOOLS_CONFIG_TYPE, mode === "inherit"
      ? { version: 2, mode: "inherit" }
      : { version: 2, mode: "explicit", enabledTools: [...enabledTools] });
  }

  async function applyTools() {
    const existing = new Set(allToolNames());
    const ambient = runtime.host === "omp"
      ? pi.getAllTools().filter((tool) => tool.sourceInfo?.source === "builtin" && ["report_issue", "resolve", "reject", "propose"].includes(tool.name)).map((tool) => tool.name)
      : [];
    await pi.setActiveTools([...new Set([...enabledTools, ...ambient])].filter((name) => existing.has(name)));
  }

  async function restoreToolsFromBranch(ctx, resourceDefaults, model = ctx.model) {
    const directive = branchResourceDirective(lastBranchConfig(ctx, TOOLS_CONFIG_TYPE), "tools");
    toolsPinned = directive.pinned;
    const baseline = runtimeTools();
    const resolved = directive.pinned
      ? { names: directive.names || [], source: "session" }
      : resolveResourceSelection(resourceDefaults, "tools", model?.provider, model?.id, baseline);
    enabledTools = new Set(resolved.names || baseline);
    toolSelectionSource = resolved.source;
    await applyTools();
  }

  function toolState() {
    const active = new Set(pi.getActiveTools());
    return {
      pinned: toolsPinned,
      source: toolSelectionSource,
      enabledTools: [...enabledTools],
      tools: pi.getAllTools().map((tool) => ({
        name: tool.name,
        description: tool.description || "",
        enabled: active.has(tool.name),
        sourceInfo: safeSourceInfo(tool.sourceInfo),
      })),
    };
  }

  async function setToolState(ctx, payload) {
    if (payload?.mode === "inherit") {
      persistToolsState("inherit");
      await recomputeResourceState(ctx);
      return toolState();
    }
    const existing = new Set(allToolNames());
    if (Array.isArray(payload.enabledTools)) {
      enabledTools = new Set(normalizeNameList(payload.enabledTools));
    } else if (Array.isArray(payload.disabledTools)) {
      const disabled = new Set(normalizeNameList(payload.disabledTools));
      enabledTools = new Set([...existing].filter((name) => !disabled.has(name)));
    } else {
      throw new Error("Tool update requires enabledTools, disabledTools, or inherit mode");
    }
    toolsPinned = true;
    toolSelectionSource = "session";
    await applyTools();
    persistToolsState();
    return toolState();
  }

  function persistSkillsState(mode = "explicit") {
    pi.appendEntry(SKILLS_CONFIG_TYPE, mode === "inherit"
      ? { version: 2, mode: "inherit" }
      : { version: 2, mode: "explicit", enabledSkills: [...(inheritedEnabledSkills || [])] });
  }

  function isSkillEnabled(name) {
    return inheritedEnabledSkills instanceof Set ? inheritedEnabledSkills.has(name) : !disabledSkills.has(name);
  }

  function restoreSkillsFromBranch(ctx, resourceDefaults, model = ctx.model) {
    const directive = branchResourceDirective(lastBranchConfig(ctx, SKILLS_CONFIG_TYPE), "skills");
    skillsPinned = directive.pinned;
    disabledSkills = new Set();
    if (directive.pinned && directive.legacyDisabledNames !== null) {
      inheritedEnabledSkills = null;
      disabledSkills = new Set(directive.legacyDisabledNames);
      skillSelectionSource = "session";
      return;
    }
    const resolved = directive.pinned
      ? { names: directive.names || [], source: "session" }
      : resolveResourceSelection(resourceDefaults, "skills", model?.provider, model?.id, null);
    inheritedEnabledSkills = resolved.names === null ? null : new Set(resolved.names);
    skillSelectionSource = resolved.source;
  }

  async function recomputeResourceState(ctx, requestedModel = ctx.model) {
    if (ctx?.mode !== "rpc") return false;
    const generation = resourceGeneration;
    const requestedKey = activeModelKey(requestedModel);
    const recompute = async () => {
      let resourceDefaults;
      try {
        resourceDefaults = await readGlobalResourceDefaults();
      } catch (error) {
        console.warn(`Web UI resource defaults could not be read; retaining the last safe resource state: ${error instanceof Error ? error.message : String(error)}`);
        ctx.ui?.notify?.("Resource defaults could not be read; tools and skills remain unchanged.", "error");
        return false;
      }
      if (generation !== resourceGeneration || activeModelKey(ctx.model) !== requestedKey) return false;
      await restoreToolsFromBranch(ctx, resourceDefaults, requestedModel);
      if (generation !== resourceGeneration || activeModelKey(ctx.model) !== requestedKey) return false;
      restoreSkillsFromBranch(ctx, resourceDefaults, requestedModel);
      return true;
    };
    // Browser polls and provider/tool hooks share this state. Only session
    // transitions invalidate it; overlapping reads must wait rather than abort.
    const pending = resourceRecomputeTail.then(recompute, recompute);
    resourceRecomputeTail = pending.then(() => undefined, () => undefined);
    return pending;
  }

  function skillsFromContext(ctx) {
    const options = ctx.getSystemPromptOptions?.();
    const skills = runtime.getSkills ? runtime.getSkills(pi) : Array.isArray(options?.skills) ? options.skills : [];
    return skills.map((skill) => ({
      name: skill.name,
      description: skill.description || "",
      enabled: isSkillEnabled(skill.name),
      disableModelInvocation: skill.disableModelInvocation === true,
      hide: skill.hide === true,
      filePath: skill.filePath,
      sourceInfo: safeSourceInfo(skill.sourceInfo),
    }));
  }

  function skillState(ctx) {
    if (inheritedEnabledSkills === null) {
      const known = new Set(skillsFromContext(ctx).map((skill) => skill.name));
      disabledSkills = new Set([...disabledSkills].filter((name) => known.has(name)));
    }
    return {
      pinned: skillsPinned,
      source: skillSelectionSource,
      enabledSkills: inheritedEnabledSkills instanceof Set
        ? [...inheritedEnabledSkills]
        : skillsFromContext(ctx).filter((skill) => !disabledSkills.has(skill.name)).map((skill) => skill.name),
      skills: skillsFromContext(ctx),
    };
  }

  async function setSkillState(ctx, payload) {
    if (payload?.mode === "inherit") {
      persistSkillsState("inherit");
      await recomputeResourceState(ctx);
      return skillState(ctx);
    }
    const allNames = new Set(skillsFromContext(ctx).map((skill) => skill.name));
    if (Array.isArray(payload.enabledSkills)) {
      inheritedEnabledSkills = new Set(normalizeNameList(payload.enabledSkills));
    } else if (Array.isArray(payload.disabledSkills)) {
      const disabled = new Set(normalizeNameList(payload.disabledSkills));
      inheritedEnabledSkills = new Set([...allNames].filter((name) => !disabled.has(name)));
    } else {
      throw new Error("Skill update requires enabledSkills, disabledSkills, or inherit mode");
    }
    disabledSkills = new Set();
    skillsPinned = true;
    skillSelectionSource = "session";
    persistSkillsState();
    return skillState(ctx);
  }

  async function handleSessionStart(ctx) {
    resourceRpcActive = ctx.mode === "rpc";
    if (resourceRpcActive) {
      if (runtimeToolBaseline === undefined) enabledTools = new Set(runtimeTools());
      await recomputeResourceState(ctx);
    }
    restoreSamplingParamsFromBranch(ctx);
  }

  async function handleSessionTree(ctx) {
    resourceRpcActive = ctx.mode === "rpc";
    if (resourceRpcActive) await recomputeResourceState(ctx);
    restoreSamplingParamsFromBranch(ctx);
  }

  async function handleOmpSessionTransition(ctx) {
    resourceGeneration += 1;
    await recomputeResourceState(ctx);
    restoreSamplingParamsFromBranch(ctx);
  }

  async function handleOmpContext(event, ctx) {
    if (!resourceRpcActive) return;
    const ready = await recomputeResourceState(ctx);
    const selected = ready ? skillsFromContext(ctx).filter((skill) => isSkillEnabled(skill.name)) : [];
    return {
      messages: event.messages.map((message) => (
        message.role === "custom" && ["skill-notice", "skillful-notice"].includes(message.customType)
          ? { ...message, content: runtime.filterSkillPrompt("<skills></skills>", selected) }
          : message
      )),
    };
  }

  async function handleModelSelect(event, ctx) {
    if (ctx.mode !== "rpc") return;
    resourceRpcActive = true;
    await recomputeResourceState(ctx, event.model);
  }

  async function enforceOmpToolCall(event, ctx, { subagentLaunchSlotGuidance = "", subagentLaunchSlotSnapshotLoadFailed = false } = {}) {
    if (runtime.host !== "omp" || !resourceRpcActive) return undefined;
    if (["task", "eval"].includes(event.toolName) && (subagentLaunchSlotGuidance || subagentLaunchSlotSnapshotLoadFailed)) {
      return { block: true, reason: "Configured Web UI reviewer launch policy cannot be enforced on OMP task/eval. Use a supported reviewer workflow before delegating." };
    }
    if (!(await recomputeResourceState(ctx))) return { block: true, reason: "Web UI resource policy is unavailable" };
    if (!pi.getActiveTools().includes(event.toolName)) return { block: true, reason: `Tool ${event.toolName} is disabled by Web UI` };
    if (event.toolName === "read" && typeof event.input?.path === "string") {
      try {
        const denied = await runtime.deniedSkillRead(event.input.path, ctx.cwd, runtime.getSkills(pi), isSkillEnabled);
        if (denied) return { block: true, reason: `Skill ${denied} is disabled by Web UI` };
      } catch (error) {
        return { block: true, reason: `Skill access could not be checked: ${error.message}` };
      }
    }
    return undefined;
  }

  async function handleBeforeProviderRequest(event, ctx) {
    if (runtime.host === "omp" && resourceRpcActive) {
      if (!(await recomputeResourceState(ctx))) {
        ctx.abort();
        return runtime.filterToolPayload(event.payload, () => false);
      }
      const active = new Set(pi.getActiveTools());
      event = { ...event, payload: runtime.filterToolPayload(event.payload, (name) => active.has(name)) };
    }
    if (Object.keys(sessionSamplingParams).length === 0) return runtime.host === "omp" ? event.payload : undefined;
    return applySupportedSamplingParameters(event.payload, ctx.model, sessionSamplingParams, {
      thinkingLevel: ctx.thinkingLevel,
    }) ?? (runtime.host === "omp" ? event.payload : undefined);
  }

  async function handleInput(event, ctx) {
    if (!resourceRpcActive || ctx.mode !== "rpc") return { action: "continue" };
    if (runtime.host === "omp") {
      if (!(await recomputeResourceState(ctx))) return { handled: true };
      const denied = [...String(event.text || "").matchAll(/(?:^|\s)\/skill:([^\s]+)/g)].find((match) => !isSkillEnabled(match[1]));
      if (denied) {
        ctx.ui.notify(`Skill /skill:${denied[1]} is disabled in the Web UI /skills selector.`, "warning");
        return { handled: true };
      }
      return {};
    }
    const match = String(event.text || "").trim().match(/^\/skill:([^\s]+)/i);
    if (!match) return { action: "continue" };
    const skillName = match[1];
    if (isSkillEnabled(skillName)) return { action: "continue" };
    ctx.ui.notify(`Skill /skill:${skillName} is disabled in the Web UI /skills selector.`, "warning");
    return { action: "handled" };
  }

  async function handleBeforeAgentStart(event, ctx, { subagentLaunchSlotGuidance = "" } = {}) {
    if (runtime.host === "omp") {
      const ready = await recomputeResourceState(ctx);
      if (!ready) ctx.abort();
      const skills = ready ? skillsFromContext(ctx).filter((skill) => isSkillEnabled(skill.name)) : [];
      const systemPrompt = event.systemPrompt.map((part) => runtime.filterSkillPrompt(part, skills));
      if (subagentLaunchSlotGuidance) systemPrompt.push(subagentLaunchSlotGuidance);
      return { systemPrompt };
    }
    let nextPrompt = event.systemPrompt;
    let changed = false;
    if (resourceRpcActive && (disabledSkills.size !== 0 || inheritedEnabledSkills !== null)) {
      const allSkills = Array.isArray(event.systemPromptOptions?.skills) ? event.systemPromptOptions.skills : [];
      const disabledNames = allSkills.filter((skill) => !isSkillEnabled(skill.name)).map((skill) => skill.name);
      const filteredSkills = allSkills.filter((skill) => isSkillEnabled(skill.name) && skill.disableModelInvocation !== true);
      if (disabledNames.length || filteredSkills.length !== allSkills.length) {
        nextPrompt = replaceAvailableSkillsSection(nextPrompt, filteredSkills, runtime.formatSkillsForPrompt);
        for (const name of disabledNames) nextPrompt = nextPrompt.replace(skillBlockPattern(name), "");
        changed = true;
      }
    }
    if (subagentLaunchSlotGuidance) {
      nextPrompt = `${String(nextPrompt || "").trimEnd()}\n\n${subagentLaunchSlotGuidance}\n`;
      changed = true;
    }
    return changed ? { systemPrompt: nextPrompt } : undefined;
  }

  function handleShutdown() {
    resourceRpcActive = false;
    resourceGeneration += 1;
  }

  return {
    recomputeResourceState,
    toolState,
    setToolState,
    skillState,
    setSkillState,
    isSkillEnabled,
    skillsFromContext,
    samplingState,
    setSamplingParams,
    resetSamplingParams,
    handleSessionStart,
    handleSessionTree,
    handleOmpSessionTransition,
    handleOmpContext,
    handleModelSelect,
    enforceOmpToolCall,
    handleBeforeProviderRequest,
    handleInput,
    handleBeforeAgentStart,
    handleShutdown,
  };
}
