import type { AutocompleteProviderFactory as PiProviderFactory, ExtensionAPI as PiAPI } from "@earendil-works/pi-coding-agent";
import type { AutocompleteProviderFactory, ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import bangCommandAutocomplete from "./index.ts";

export const adaptOmpProvider = (factory: PiProviderFactory): PiProviderFactory => {
  const nativeFactory: AutocompleteProviderFactory = (current) => {
    // The shared wrapper uses Pi's fourth argument. OMP passes an AbortSignal
    // there, so only bang lookups enter it; native lookups keep their arguments.
    const bang = factory({
      getSuggestions: async () => null,
      applyCompletion: current.applyCompletion.bind(current),
    });
    const isBang = (lines: string[], line: number, col: number) =>
      /(?:^|[ \t])!{1,2}(?:[^!].*)?$/.test((lines[line] ?? "").slice(0, col));
    return {
      async getSuggestions(lines, line, col, signal, onPartial) {
        if (signal?.aborted) return null;
        if (isBang(lines, line, col)) {
          const result = await bang.getSuggestions(lines, line, col, { signal: signal ?? new AbortController().signal });
          if (result?.items.length) return result;
        }
        return current.getSuggestions(lines, line, col, signal, onPartial);
      },
      async getForceFileSuggestions(lines, line, col, signal) {
        if (signal?.aborted) return null;
        // OMP's composer sends bare bang Tab requests through this method.
        if (isBang(lines, line, col)) {
          const result = await bang.getSuggestions(lines, line, col, { signal: signal ?? new AbortController().signal });
          if (result?.items.length) return result;
        }
        return current.getForceFileSuggestions?.(lines, line, col, signal) ?? null;
      },
      applyCompletion: current.applyCompletion.bind(current),
      shouldTriggerFileCompletion(lines, line, col) {
        return isBang(lines, line, col) || (current.shouldTriggerFileCompletion?.(lines, line, col) ?? true);
      },
      getInlineHint: current.getInlineHint?.bind(current),
      trySyncSlashCompletion: current.trySyncSlashCompletion?.bind(current),
      trySyncModelMentionCompletion: current.trySyncModelMentionCompletion?.bind(current),
      trySyncInlineReplace: current.trySyncInlineReplace?.bind(current),
    };
  };
  return nativeFactory as unknown as PiProviderFactory;
};

export default function ompBangCommandAutocomplete(pi: ExtensionAPI) {
  // Registration, user_bash, events and notifications are the shared subset.
  // The incompatible completion callback is converted at the boundary above.
  bangCommandAutocomplete(pi as unknown as PiAPI, adaptOmpProvider);
}
