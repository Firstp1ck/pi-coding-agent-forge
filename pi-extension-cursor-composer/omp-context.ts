import { serializeProviderContextWithMetadata as serialize, type ProviderContextSerializationOptions } from "./context-shared.ts";

export function serializeNativeContext(context: { systemPrompt?: string[]; messages?: unknown[] }, options: ProviderContextSerializationOptions = {}) {
  // Native blocks remain in their original order, including internal whitespace.
  const blocks = context.systemPrompt ?? [];
  return serialize(context, { ...options, systemPrompt: options.systemPrompt ?? blocks.join("\n\n") });
}

