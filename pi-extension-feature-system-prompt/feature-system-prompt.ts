import {
  createAgentSession, createExtensionRuntime, ModelRuntime, SessionManager, SettingsManager,
  type ExtensionAPI, type ExtensionContext, type ResourceLoader,
} from "@earendil-works/pi-coding-agent";
import { buildClassifierPrompt, CLASSIFIER_SYSTEM_PROMPT, CLASSIFIER_TIMEOUT_MS, createFeatureRouter,
  featureSkillIsAvailable, isPiSubagentChild, parseClassifierDecision,
  type ClassifierDecision, type ClassifierPromptInput, type FeatureComplexity } from "./routing.ts";
export * from "./routing.ts";
export type ActiveClassifierModel = NonNullable<ExtensionContext["model"]>;

const classifierResourceLoader: ResourceLoader = {
	getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
	getSkills: () => ({ skills: [], diagnostics: [] }),
	getPrompts: () => ({ prompts: [], diagnostics: [] }),
	getThemes: () => ({ themes: [], diagnostics: [] }),
	getAgentsFiles: () => ({ agentsFiles: [] }),
	getSystemPrompt: () => CLASSIFIER_SYSTEM_PROMPT,
	getSystemPromptSource: () => undefined,
	getAppendSystemPrompt: () => [],
	getAppendSystemPromptSources: () => [],
	extendResources: () => {},
	reload: async () => {},
};

function timeout<T>(operation: Promise<T>, onTimeout: () => void): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeoutPromise = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(() => {
			onTimeout();
			reject(new Error("Feature request classification timed out"));
		}, CLASSIFIER_TIMEOUT_MS);
	});

	return Promise.race([operation, timeoutPromise]).finally(() => {
		if (timer !== undefined) clearTimeout(timer);
	});
}

async function classifyRequest(input: ClassifierPromptInput, model: ActiveClassifierModel): Promise<ClassifierDecision | undefined> {
	const modelRuntime = await ModelRuntime.create();
	const { session } = await createAgentSession({
		model,
		thinkingLevel: "off",
		modelRuntime,
		resourceLoader: classifierResourceLoader,
		noTools: "all",
		sessionManager: SessionManager.inMemory(),
		settingsManager: SettingsManager.inMemory({
			compaction: { enabled: false },
			retry: { enabled: false, maxRetries: 0 },
		}),
	});

	let response = "";
	const unsubscribe = session.subscribe((event) => {
		if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
			response += event.assistantMessageEvent.delta;
		}
	});

	try {
		await timeout(session.prompt(buildClassifierPrompt(input), { expandPromptTemplates: false }), () => {
			void session.abort().catch(() => {});
		});
		return parseClassifierDecision(response);
	} finally {
		unsubscribe();
		session.dispose();
	}
}

export type RequestClassifier = (input: ClassifierPromptInput, model: ActiveClassifierModel) => Promise<ClassifierDecision | undefined>;
export type FeatureSkillValidator = (systemPrompt: string, complexity: FeatureComplexity) => boolean;
export type SubagentChildDetector = () => boolean;

export interface FeatureSystemPromptDependencies {
	classifyRequest?: RequestClassifier;
	validateFeatureSkill?: FeatureSkillValidator;
	isSubagentChild?: SubagentChildDetector;
}

export function createFeatureSystemPrompt(dependencies: FeatureSystemPromptDependencies = {}) {
  return (pi: ExtensionAPI) => {
    const router = createFeatureRouter<ActiveClassifierModel, ExtensionContext>({
      classifyRequest: dependencies.classifyRequest ?? classifyRequest,
      validateFeatureSkill: dependencies.validateFeatureSkill ?? featureSkillIsAvailable,
      isSubagentChild: dependencies.isSubagentChild ?? isPiSubagentChild,
    });
    pi.on("session_start", (_event, ctx) => router.reset(ctx));
    pi.on("session_tree", (_event, ctx) => router.reset(ctx));
    pi.on("before_agent_start", (event, ctx) => router.route(event, ctx) as Promise<{systemPrompt: string} | undefined>);
  };
}

export default createFeatureSystemPrompt();
