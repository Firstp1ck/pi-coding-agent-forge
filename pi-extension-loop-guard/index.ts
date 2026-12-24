import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { LoopDetector, withoutRepeats } from "./detector.ts";
import { isGuarded } from "./scope.ts";

export const MESSAGE_TYPE = "loop-guard";
export const MAX_CONTINUATIONS = 3;

/** Stops a reply that repeats itself and continues the task from what was already worked out. */
export default function loopGuard(pi: ExtensionAPI) {
  let detector: LoopDetector | undefined;
  let continuations = 0;
  let notes: string | undefined;

  pi.registerMessageRenderer(MESSAGE_TYPE, (message, { expanded, outputPad }, theme) => {
    const { summary } = message.details as { summary: string };
    return new Text(theme.fg("warning", expanded ? `${summary}\n\n${message.content}` : summary), outputPad ?? 0, 0);
  });

  pi.on("message_update", (event, ctx) => {
    const update = event.assistantMessageEvent;
    if (update.type === "thinking_start" || update.type === "text_start") {
      // The message names the physical model that answers; ctx.model can be a virtual one.
      const { provider, model } = update.partial;
      const guarded = isGuarded(provider, ctx.modelRegistry.find(provider, model)?.baseUrl);
      detector = guarded ? new LoopDetector() : undefined;
    }
    if (update.type !== "thinking_delta" && update.type !== "text_delta") return;
    if (notes !== undefined || !detector?.push(update.delta)) return;
    const block = update.partial.content[update.contentIndex];
    notes = withoutRepeats(block.type === "thinking" ? block.thinking : block.type === "text" ? block.text : "");
    ctx.abort();
  });

  // Pi can only start another turn once the aborted run has settled.
  pi.on("agent_settled", (event) => {
    const found = notes;
    notes = undefined;
    // A run without a loop ends the streak. `aborted` is missing before Pi reported it here.
    if (found === undefined || event.aborted === false) {
      continuations = 0;
      return;
    }
    if (continuations >= MAX_CONTINUATIONS) {
      continuations = 0;
      const summary = `Loop guard: the model kept repeating itself after ${MAX_CONTINUATIONS} new attempts, so the task was stopped.`;
      pi.sendMessage({ customType: MESSAGE_TYPE, display: true, content: summary, details: { summary } });
      return;
    }
    continuations++;
    pi.sendMessage({
      customType: MESSAGE_TYPE,
      display: true,
      content: "Your last reply was stopped because it repeated the same text. Do not start over. "
        + "Below are your own notes without the repeats. Take the next concrete step now: make the tool call, "
        + `write the file, or give the final answer.\n\n<notes>\n${found}\n</notes>`,
      details: { summary: `Loop guard: stopped a repeating reply and continued from its notes (${continuations} of ${MAX_CONTINUATIONS}).` },
    }, { triggerTurn: true });
  });
}
