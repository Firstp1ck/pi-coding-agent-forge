import { defineFacet, invalid, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { type AnyModel, admitBySessionAccess, isModelType, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	type InterfaceHeld,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { SuggestTitle } from "./own.ts";
import { BoundDefinitions, compatibleStreams, requestTitle } from "./provider.ts";
import { titleContext } from "./title.ts";

export default defineFacet((host, facet) => {
	let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
	let running = false;
	thingHarness(facet, ModelProvider, (held) => {
		providers = held;
		return {};
	});
	host.serve(
		SuggestTitle,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(WorkerRuntime).value;
			const settings = self.registry(SessionSettings);
			const harness = self.registry(SessionHarness);
			const code = self.registry(ModelProviderCode);
			const models = self.get(BoundDefinitions, { workspace: runtime.session });
			return {
				generate: async (choice, ctx) => {
					if (running) throw invalid("args", "A title request is already running in this session.");
					running = true;
					const timeout = AbortSignal.timeout(35_000);
					const signal = ctx.abortSignal ? AbortSignal.any([timeout, ctx.abortSignal]) : timeout;
					const call = withAbortSignal(signal, ctx);
					try {
						const open = await until(harness, (value) => value !== undefined, call);
						const known = await until(settings, (value) => value !== undefined, call);
						if (!open || open.closing || !known?.known || known.ended) {
							throw invalid("args", "This session is no longer active.");
						}
						const main = await open.durable.conversation(conversationId(known.main), call);
						await open.ready(call);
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
							const bound = await models.definition(choice, call);
							// Definitions come from the installed provider kind, not from the page.
							const model = bound.definition as AnyModel;
							if (!isModelType(model, "chat") || model.id !== choice.model)
								throw new Error("not an offered chat model");
							const transcript = main && (await titleContext(main, call, model.contextWindow));
							if (transcript && !sessionChanged()) {
								const provider = await requestCode.load();
								const authorize = offered.ref.authorize;
								if (!authorize || offered.ref.state.value.kind !== "live") throw new Error("provider not held");
								const auth = await authorize(
									bound.kind === "bound" ? { model: choice.model, revision: bound.revision } : {},
									call,
								);
								const streams =
									bound.kind === "bound" && provider.chatApis && !provider.chatApis.includes(model.api)
										? (compatibleStreams(model.api) ?? provider)
										: provider;
								signal.throwIfAborted();
								if (!sessionChanged())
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
							throw invalid(
								"args",
								"The model didn't return a usable title. Try again or choose another model.",
							);
						return title;
					} finally {
						running = false;
					}
				},
			};
		},
		{ admit: admitBySessionAccess(SuggestTitle) },
	);
});
