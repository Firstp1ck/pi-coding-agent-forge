import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { branchResourceDirective, readResourceDefaults, resolveResourceSelection } from "@firstpick/pi-utils/resource-management";

export const SUBAGENT_GOVERNANCE_SKILL_NAME = "subagent-governance";

export const SUBAGENT_GOVERNANCE_SKILL_BRIDGE = [
	"Before deciding between direct and delegated work, launching or replacing children, accepting integration, or dispositioning reviewer findings, use read to load and follow the enabled `subagent-governance` skill from its path in <available_skills>.",
	"Read its references/PI-EXECUTION-ADAPTER.md for Pi-specific posture and use the installed `pi-subagents` skill for runtime mechanics.",
	"If the governance skill or required reference is unavailable or unreadable, stop delegation and report the configuration error; do not silently weaken governance.",
].join(" ");

export const SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR =
	"Configuration error: the enabled `subagent-governance` skill or its Pi execution adapter is unavailable or unreadable. Stop delegation until the skill configuration is restored.";

export const OMP_SUBAGENT_GOVERNANCE_SKILL_BRIDGE = [
	"Before deciding between direct and delegated work, launching or replacing children, accepting integration, or dispositioning reviewer findings, use read to load and follow the enabled `subagent-governance` skill at `skill://subagent-governance`.",
	"Use OMP's native `task` tool and its runtime documentation for delegation mechanics; the skill governs admissibility.",
	"If the governance skill or a required reference is unavailable or unreadable, stop delegation and report the configuration error; do not silently weaken governance.",
].join(" ");

export const OMP_SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR =
	"Configuration error: the `subagent-governance` skill is unavailable, unreadable, or disabled by the effective skill profile. Enable its skill command, restore readable files and profile settings, and select it in the active skill scope. Stop delegation until the skill configuration is restored.";

export const LOCAL_MODEL_PROMPT_FILE = "APPEND_LOCAL_MODEL.md";

export const LOCAL_MODEL_PROVIDERS_ENV = "PI_LOCAL_MODEL_PROVIDERS";

// Covers common self-hosted runtimes; llm-gateway is included because it usually fronts self-hosted models.
export const DEFAULT_LOCAL_MODEL_PROVIDERS: readonly string[] = ["lmstudio", "ollama", "llama.cpp", "llm-gateway"];

/** Returns the providers treated as local; an empty override disables local-model guidance. */
export function localModelProviders(env: Record<string, string | undefined> = process.env): Set<string> {
	const configured = env[LOCAL_MODEL_PROVIDERS_ENV];
	if (configured === undefined) return new Set(DEFAULT_LOCAL_MODEL_PROVIDERS);
	return new Set(configured.split(",").map((provider) => provider.trim()).filter(Boolean));
}

interface SkillCommand {
	name: string;
	source: string;
	path?: string;
}

// OMP 19.2.1 supplies prompt blocks and no systemPromptOptions. Pi supplies a string.
interface ConditionalPromptEvent {
	systemPrompt: string | string[];
	systemPromptOptions?: { selectedTools?: string[] };
}

interface ConditionalPromptContext {
	mode: string;
	model?: { provider: string; id: string };
	sessionManager: { getBranch(): { type: string; customType?: string; data?: unknown }[] };
}

type ConditionalPromptResult = { systemPrompt: string | string[] } | undefined;

interface ConditionalPromptsAPI {
	on(event: "before_agent_start", handler: (event: ConditionalPromptEvent, context?: ConditionalPromptContext) => ConditionalPromptResult | Promise<ConditionalPromptResult>): unknown;
	getActiveTools(): string[];
	getCommands(): SkillCommand[];
}

function decodeXmlText(value: string): string {
	return value
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&quot;", "\"")
		.replaceAll("&apos;", "'")
		.replaceAll("&amp;", "&");
}

function findSkillLocation(systemPrompt: string, skillName: string): string | undefined {
	for (const match of systemPrompt.matchAll(/<skill>([\s\S]*?)<\/skill>/gu)) {
		const block = match[1];
		if (!block.includes(`<name>${skillName}</name>`)) continue;
		const location = block.match(/<location>([\s\S]*?)<\/location>/u)?.[1].trim();
		return location ? decodeXmlText(location) : undefined;
	}
	return undefined;
}

export function subagentGovernanceIsAvailable(systemPrompt: string): boolean {
	const skillPath = findSkillLocation(systemPrompt, SUBAGENT_GOVERNANCE_SKILL_NAME);
	if (!skillPath) return false;
	const skillDir = dirname(skillPath);
	try {
		return [
			skillPath,
			join(skillDir, "references", "PI-EXECUTION-ADAPTER.md"),
		].every((path) => readFileSync(path, "utf8").trim().length > 0);
	} catch {
		return false;
	}
}

async function ompSubagentGovernanceIsAvailable(commands: SkillCommand[], context?: ConditionalPromptContext): Promise<boolean> {
	// Resolve the loaded skill, rather than guessing paths from the URI-only OMP prompt.
	const skill = commands.find((command) => command.source === "skill"
		&& command.name === `skill:${SUBAGENT_GOVERNANCE_SKILL_NAME}`);
	if (!skill?.path) return false;
	try {
		if (!readFileSync(skill.path, "utf8").trim()) return false;
		// The selector registers in every mode, but enforces shared profiles only in TUI sessions.
		if (context?.mode !== "tui" || !commands.some((command) => command.source === "extension" && command.name === "firstpick-skills")) return true;
		const defaults = await readResourceDefaults();
		let branchConfig: unknown;
		for (const entry of context.sessionManager.getBranch()) {
			if (entry.type === "custom" && entry.customType === "webui-skills-config") branchConfig = entry.data;
		}
		const directive = branchResourceDirective(branchConfig, "skills");
		if (directive.pinned) {
			if (directive.names !== null) return directive.names.includes(SUBAGENT_GOVERNANCE_SKILL_NAME);
			return !directive.legacyDisabledNames?.includes(SUBAGENT_GOVERNANCE_SKILL_NAME);
		}
		const selection = resolveResourceSelection(defaults, "skills", context.model?.provider, context.model?.id);
		return selection.names === null || selection.names.includes(SUBAGENT_GOVERNANCE_SKILL_NAME);
	} catch {
		return false;
	}
}

export type SubagentGovernanceValidator = (systemPrompt: string) => boolean;

export interface ConditionalSystemPromptsDependencies {
	validateSubagentGovernance?: SubagentGovernanceValidator;
}

export function createConditionalSystemPrompts(dependencies: ConditionalSystemPromptsDependencies = {}) {
	return (pi: ConditionalPromptsAPI) => {
		const cache = new Map<string, string>();
		const validateSubagentGovernance = dependencies.validateSubagentGovernance ?? subagentGovernanceIsAvailable;
		const loadPrompt = (fileName: string): string => {
			const cached = cache.get(fileName);
			if (cached !== undefined) return cached;

			const prompt = readFileSync(join(getAgentDir(), fileName), "utf8").trim();
			cache.set(fileName, prompt);
			return prompt;
		};
		// Local-model guidance is optional, so any read failure skips it. Failures are not
		// cached, which lets a file created mid-session apply on the next turn.
		const loadOptionalPrompt = (fileName: string): string => {
			try {
				return loadPrompt(fileName);
			} catch {
				return "";
			}
		};

		pi.on("before_agent_start", (event, context) => {
			const prompts: string[] = [];
			const isOmp = Array.isArray(event.systemPrompt);
			const systemPrompt = typeof event.systemPrompt === "string"
				? event.systemPrompt
				: event.systemPrompt.join("\n\n");

			if (process.platform === "win32") {
				prompts.push(loadPrompt("APPEND_WINDOWS.md"));
			}
			const provider = context?.model?.provider;
			if (provider && localModelProviders().has(provider)) {
				prompts.push(loadOptionalPrompt(LOCAL_MODEL_PROMPT_FILE));
			}
			const append = (governance?: string): ConditionalPromptResult => {
				const conditionalPrompt = [...prompts, governance].filter(Boolean).join("\n\n");
				if (!conditionalPrompt) return;
				return {
					// OMP uses block boundaries to keep volatile context outside its static prompt cache.
					systemPrompt: Array.isArray(event.systemPrompt)
						? [...event.systemPrompt, conditionalPrompt]
						: `${systemPrompt}\n\n${conditionalPrompt}`,
				};
			};

			const selectedTools = event.systemPromptOptions?.selectedTools ?? pi.getActiveTools();
			if (selectedTools.includes(isOmp ? "task" : "subagent")) {
				if (isOmp) {
					return ompSubagentGovernanceIsAvailable(pi.getCommands(), context).then((available) => append(available
						? OMP_SUBAGENT_GOVERNANCE_SKILL_BRIDGE
						: OMP_SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR));
				} else {
					prompts.push(validateSubagentGovernance(systemPrompt)
						? SUBAGENT_GOVERNANCE_SKILL_BRIDGE
						: SUBAGENT_GOVERNANCE_CONFIGURATION_ERROR);
				}
			}

			return append();
		});
	};
}

export default createConditionalSystemPrompts();
