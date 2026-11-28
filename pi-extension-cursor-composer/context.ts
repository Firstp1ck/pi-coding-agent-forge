import { getCurrentSystemPrompt, normalizeContext } from "@earendil-works/pi-ai";
import { serializeProviderContextWithMetadata as serialize, type ProviderContextSerializationOptions } from "./context-shared.ts";
export * from "./context-shared.ts";

export function serializeProviderContextWithMetadata(context: unknown, options: ProviderContextSerializationOptions = {}) {
  const input = (context ?? {}) as any;
  const transcript = normalizeContext({ systemPrompt: input.systemPrompt, messages: options.messages ?? input.messages ?? [] });
  return serialize(context, { ...options, systemPrompt: options.systemPrompt ?? getCurrentSystemPrompt(transcript.messages) });
}
export function serializeProviderContext(context: unknown, options: ProviderContextSerializationOptions = {}): string {
  return serializeProviderContextWithMetadata(context, options).prompt;
}
