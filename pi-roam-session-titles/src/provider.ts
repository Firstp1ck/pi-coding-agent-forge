import {
	type Api,
	lit,
	type Model,
	method,
	obj,
	plugin,
	Server,
	str,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId, type RequestAuth } from "@earendil-works/pi-roam/v1/providers";
import {
	anthropicMessagesApi,
	googleGenerativeAIApi,
	mergeHeaders,
	mistralConversationsApi,
	normalizeContext,
	openAICompletionsApi,
	openAIResponsesApi,
	type ProviderStreams,
} from "@earendil-works/pi-roam/v1/worker";
import { cleanTitle, TITLE_PROMPT } from "./title.ts";

/**
 * Pi Roam 1.10 compatibility: SessionModels.definition exposes the model but not the revision required by
 * ModelProvider.authorize. Mirror the worker-only v1 wire contract the built-in providers facet uses; it enforces
 * session scope and offered-model checks. No private file import, alternative credential source, or unbound retry.
 */
export const BoundDefinitions = plugin("pi.providers").remote("worker-definitions", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});

const COMPATIBLE = new Map<Api, () => ProviderStreams>([
	["openai-completions", openAICompletionsApi],
	["openai-responses", openAIResponsesApi],
	["anthropic-messages", anthropicMessagesApi],
	["google-generative-ai", googleGenerativeAIApi],
	["mistral-conversations", mistralConversationsApi],
]);

export function compatibleStreams(api: Api): ProviderStreams | undefined {
	return COMPATIBLE.get(api)?.();
}

/** Where a request of `model` with `auth` goes: two with the same text reach the same server in the same way. */
export function requestRoute(model: Model<Api>, auth: RequestAuth): string {
	const sorted = (record: Readonly<Record<string, string | null | undefined>> | undefined) =>
		Object.entries(record ?? {})
			.map(([name, value]) => [name.toLowerCase(), value])
			.sort(([a], [b]) => (a! < b! ? -1 : 1));
	return JSON.stringify([
		auth.auth.baseUrl ?? model.baseUrl,
		auth.auth.apiKey,
		sorted(mergeHeaders(model.headers, auth.auth.headers)),
		sorted(auth.env),
	]);
}

export async function requestTitle(
	streams: ProviderStreams,
	definition: Model<Api>,
	providerId: string,
	auth: RequestAuth,
	excerpt: string,
	signal: AbortSignal,
): Promise<string> {
	// Merge catalog and credential headers exactly once, at dispatch. Never return provider error text to the page.
	const { headers, ...model } = definition;
	const response = await streams
		.streamSimple(
			{
				...model,
				provider: providerId,
				baseUrl: auth.auth.baseUrl ?? model.baseUrl,
			},
			normalizeContext({
				messages: [
					{ role: "system", content: TITLE_PROMPT, timestamp: Date.now() },
					{ role: "user", content: excerpt, timestamp: Date.now() },
				],
			}),
			{
				apiKey: auth.auth.apiKey,
				headers: mergeHeaders(headers, auth.auth.headers),
				env: auth.env,
				signal,
				// A ceiling with room for the short thinking some chat models always do before they answer.
				maxTokens: Math.min(2048, model.maxTokens),
				cacheRetention: "none",
				disableContinuation: true,
				...(model.reasoning ? { reasoning: "minimal" as const } : {}),
			},
		)
		.result();
	if (response.stopReason !== "stop") return "";
	const text = response.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	if (
		[auth.auth.apiKey, ...Object.values(auth.auth.headers ?? {})].some(
			(value) => value?.trim() && text.includes(value.trim()),
		)
	) {
		return "";
	}
	return cleanTitle(text);
}
