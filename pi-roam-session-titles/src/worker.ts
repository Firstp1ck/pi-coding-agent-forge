import {
	type Context,
	contribute,
	defineFacet,
	invalid,
	reportError,
	type Self,
	until,
	Workspace,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import {
	type AnyModel,
	admitBySessionAccess,
	type Conversation,
	isModelType,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type InterfaceHeld,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { SuggestTitle, type TitleModel } from "./own.ts";
import { sessionTitles } from "./plugin.ts";
import { BoundDefinitions, compatibleStreams, requestRoute, requestTitle } from "./provider.ts";
import { defaultTitleModel, firstMessage, firstMessageName, promptContext, titleContext } from "./title.ts";

/**
 * Pi Roam names a session as soon as its first message is stored. A name that equals an older message is not that: a
 * restarted worker, a session from before the plugin, or someone's own rename.
 */
const FIRST_PROMPT_MAX_AGE_MS = 60_000;

export default defineFacet((host, facet) => {
	let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
	let running = false;
	/** The automatic request under way, which a person's own request replaces. */
	let automatic: AbortController | undefined;
	thingHarness(facet, ModelProvider, (held) => {
		providers = held;
		return {};
	});

	/** The newest GPT Luna that `provider` offers the session. */
	const lunaOf = async (provider: InterfaceHeld<typeof ModelProvider>, ctx: Context) => {
		const models = await provider.ref.models.watch(ctx);
		try {
			return defaultTitleModel([{ provider: provider.thing, models: models.value.rows }]);
		} finally {
			await models.stop();
		}
	};

	/** One title: of the whole conversation by the model a person chose, or of the first prompt alone (`prompt`). */
	const titleGenerator = (self: Pick<Self, "get" | "registry">) => {
		const runtime = self.registry(WorkerRuntime).value;
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		const code = self.registry(ModelProviderCode);
		const models = self.get(BoundDefinitions, { workspace: runtime.session });
		return async (asked: TitleModel | { readonly prompt: string }, ctx: Context): Promise<string> => {
			const timeout = AbortSignal.timeout(35_000);
			const signal = ctx.abortSignal ? AbortSignal.any([timeout, ctx.abortSignal]) : timeout;
			const call = withAbortSignal(signal, ctx);
			const open = await until(harness, (value) => value !== undefined, call);
			const known = await until(settings, (value) => value !== undefined, call);
			if (!open || open.closing || !known?.known || known.ended) {
				throw invalid("args", "This session is no longer active.");
			}
			const main = await open.durable.conversation(conversationId(known.main), call);
			await open.ready(call);
			const choice = "prompt" in asked ? await chatModel(main, call) : asked;
			const offered = providers.find(({ thing }) => thing === choice.provider);
			const requestCode = offered && code.value.get(offered.kind)?.value;
			if (!offered?.granted.has("use") || !offered.ref.authorize || !requestCode || !models.definition) {
				throw invalid("args", "This title model is not available to the session. Choose another model.");
			}
			const sessionChanged = () =>
				harness.value !== open ||
				open.closing ||
				settings.value?.ended !== false ||
				settings.value.main !== known.main;
			if (sessionChanged()) throw invalid("args", "The session changed. Try generating the title again.");
			let title: string | undefined;
			try {
				const { definition } = models;
				const define = async (of: TitleModel) => {
					const bound = await definition(of, call);
					// Definitions come from the installed provider kind, not from the page.
					const model = bound.definition as AnyModel;
					if (!isModelType(model, "chat") || model.id !== of.model) throw new Error("not an offered chat model");
					return { bound, model };
				};
				const authorize = async ({ bound, model }: Awaited<ReturnType<typeof define>>) => {
					const ask = offered.ref.authorize;
					if (!ask || offered.ref.state.value.kind !== "live") throw new Error("provider not held");
					return ask(bound.kind === "bound" ? { model: model.id as ModelId, revision: bound.revision } : {}, call);
				};
				const context = async (contextWindow: number) =>
					"prompt" in asked
						? promptContext(asked.prompt, contextWindow)
						: main && (await titleContext(main, call, contextWindow));
				let used = await define(choice);
				let transcript = await context(used.model.contextWindow);
				if (transcript && !sessionChanged()) {
					const provider = await requestCode.load();
					let auth = await authorize(used);
					const luna = "prompt" in asked ? await lunaOf(offered, call) : undefined;
					if (luna) {
						// Nobody chose this model, and one provider's models may have addresses and headers of their own. So it
						// stands in only where its request goes exactly where the chat's goes; else the chat model it is.
						const other = await define(luna)
							.then(async (defined) => ({ ...defined, auth: await authorize(defined) }))
							.catch(() => undefined);
						if (other && requestRoute(other.model, other.auth) === requestRoute(used.model, auth)) {
							used = other;
							auth = other.auth;
							transcript = await context(other.model.contextWindow);
						}
					}
					const { bound, model } = used;
					const streams =
						bound.kind === "bound" && provider.chatApis && !provider.chatApis.includes(model.api)
							? (compatibleStreams(model.api) ?? provider)
							: provider;
					signal.throwIfAborted();
					if (transcript && !sessionChanged())
						title = await requestTitle(streams, model, provider.id, auth, transcript, signal);
				}
			} catch {
				if (timeout.aborted) throw invalid("args", "Title generation timed out. Try again.");
				ctx.abortSignal?.throwIfAborted();
				throw invalid(
					"args",
					"The title model could not complete the request. Check its sign-in or choose another model.",
				);
			}
			if (sessionChanged()) throw invalid("args", "The session changed. Try generating the title again.");
			if (title === undefined)
				throw invalid("args", "Send a text message in the main conversation before generating a title.");
			if (title === "")
				throw invalid("args", "The model didn't return a usable title. Try again or choose another model.");
			return title;
		};
	};

	host.serve(
		SuggestTitle,
		(_params, _principal, _admitted, self) => {
			const generate = titleGenerator(self);
			return {
				generate: async (choice, ctx) => {
					if (running) throw invalid("args", "A title request is already running in this session.");
					running = true;
					automatic?.abort();
					try {
						return await generate(choice, ctx);
					} finally {
						running = false;
					}
				},
			};
		},
		{ admit: admitBySessionAccess(SuggestTitle) },
	);

	// Pi Roam names a new session after its first message once that message is stored, unless someone named it. That
	// name appearing is the signal, and only a session still carrying it is renamed.
	contribute(host, sessionTitles.id("first-prompt"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		const here = self.get(Workspace, { workspace: session });
		const generate = titleGenerator(self);
		// The worker stays up until the title is applied, also when the chat's answer ends first.
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		self.onLive(async (ctx) => {
			let name: string | undefined;
			for (;;) {
				name = (await until(here.info, (info) => info.name !== name, ctx)).name;
				const open = await until(harness, (value) => value !== undefined && !value.closing, ctx);
				const known = await until(settings, (value) => value?.known === true, ctx);
				if (!open || !known?.known || known.ended) return;
				const main = await open.durable.conversation(conversationId(known.main), ctx);
				const first = main && (await firstMessage(main, ctx));
				if (!first) continue;
				if (!first.person || Date.now() - first.at > FIRST_PROMPT_MAX_AGE_MS) return;
				if (firstMessageName(first.said) !== name) continue;
				const rename = withTicks(here, "rename");
				// A person already asking for a title gets theirs.
				if (!rename || running) return;
				const own = new AbortController();
				automatic = own;
				busy.set(1);
				try {
					const signal = ctx.abortSignal ? AbortSignal.any([own.signal, ctx.abortSignal]) : own.signal;
					const title = await generate({ prompt: first.said }, withAbortSignal(signal, ctx));
					// Someone may have renamed it, or asked for a title, while the model answered.
					if (!own.signal.aborted && here.info.value.name === name) await rename.setName({ name: title }, ctx);
				} catch (error) {
					if (ctx.abortSignal?.aborted) throw error;
					// The first-message name stays; the person can still generate a title.
					if (!own.signal.aborted) reportError("session-titles: no automatic title", error, ctx);
				} finally {
					if (automatic === own) automatic = undefined;
					busy.set(0);
				}
				return;
			}
		});
	});
});

/**
 * The model `main` chats with now. The session's settings only say what new conversations get, which may be another
 * model than this one was made with.
 */
async function chatModel(main: Conversation | undefined, ctx: Context): Promise<TitleModel> {
	const model = (await main?.agent(ctx))?.model;
	if (!model) throw invalid("args", "The session has no model.");
	return { provider: model.provider as ProviderId, model: model.modelId as ModelId };
}
