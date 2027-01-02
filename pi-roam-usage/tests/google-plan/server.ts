import { constant, defineFacet, invalid, method, obj, str, ThingId } from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelsRefreshedAt,
	type ProviderTypeId,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelInfo, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { Key, MODEL, planPlugin, TOKEN, Ultra } from "./contract.ts";

const Rows = planPlugin.local("rows", { version: 1, params: {}, members: { rows: ModelRows } });
const Origins = planPlugin.table("origins", {
	version: 1,
	columns: { thing: ThingId, origin: str() },
	key: ["thing"],
});
const Store = planPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ thing: ThingId, origin: str() })),
		get: method(obj({ thing: ThingId }), str()),
	},
});

export default defineFacet((host, self) => {
	host.serve(Rows, (_params, object) => ({ rows: modelRows(object, constant([modelInfo(MODEL)])) }));
	host.serve(Store, (_params, object) => {
		const origins = object.table(Origins);
		return {
			put: (row, ctx) =>
				object.tx(async (tx) => {
					tx.put(origins, row);
					return null;
				}, ctx),
			get: (key, ctx) => object.tx(async (tx) => (await tx.get(origins, key))?.origin ?? "", ctx),
		};
	});
	for (const [kind, providerType, providerName] of [
		[Ultra, "google-ai-ultra", "Google AI Ultra plan"],
		[Key, "google", "Google"],
	] as const)
		thingServer(host, kind as typeof Ultra, {
			implement: ({ thing, self: object }) => {
				const store = object.get(Store, {});
				return {
					info: constant({
						providerType: providerType as ProviderTypeId,
						providerName,
						method: "oauth" as const,
						status: "signedIn" as const,
						catalog: { kind: "listed" as const },
					}),
					models: object.list("models", object.get(Rows, {}).rows).value,
					authorize: async (_args, ctx) => ({
						auth: {
							headers: { Authorization: `Bearer ${TOKEN}` },
							baseUrl: `${await store.get({ thing }, ctx)}/v1beta`,
						},
					}),
					signInAgain: async () => {
						throw invalid("args", "nothing to sign in to");
					},
					modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
					refreshModels: async () => {
						throw invalid("args", "nothing to refresh");
					},
					promptCache: constant(DEFAULT_PROMPT_CACHE),
					setPromptCache: async () => DEFAULT_PROMPT_CACHE,
				};
			},
			making: async ({ thing, input }, ctx) => {
				await (await ctx.get(Store, {})).put({ thing, origin: input.origin }, ctx);
			},
		});
	self.contribute(
		ModelDefinitions,
		[Ultra, Key].map((kind) => ({
			kind: kind.name,
			definition: async (_thing: unknown, model: string) => (model === MODEL.id ? MODEL : undefined),
		})),
	);
});
