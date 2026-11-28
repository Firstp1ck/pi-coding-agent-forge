import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { stream } from "@oh-my-pi/pi-ai";
import { jsx, signal } from "@oh-my-pi/pi-tui";
import { wrap } from "@oh-my-pi/pi-tui/text/width";
import { registerBtw, type BtwStatus, type BtwOverlayResult, type BtwRuntime } from "./core.ts";

export default function btwExtension(pi: ExtensionAPI) {
  const runtime = {
    stream,
    // OMP preserves each host system block as a separate string.
    systemPrompt: (original: string[], suffix: string) => [...original, suffix],
    names: { question: "firstpick-btw", status: "firstpick-btw-status", transfer: "firstpick-btw-transfer" },
    createOverlay: (_theme: unknown, title: string, question: string, model: string | undefined, done: (result: BtwOverlayResult) => void) => {
      const status = signal<BtwStatus>("loading");
      const answer = signal("");
      const scroll = signal(0);
      let answerRows = 1;
      const text = (value: string) => jsx("text", { children: value });
      const view = jsx("col", {
        children: () => {
          return [
            text(title),
            text(`${status()}${model ? ` · ${model}` : ""}`),
            text(`Question: ${question}`),
            text("Answer"),
            jsx("canvas", { paint(width: number) {
              const lines = wrap(answer() || "Starting side request…", Math.max(1, width));
              answerRows = lines.length;
              const start = Math.min(scroll(), Math.max(0, lines.length - 18));
              return [...lines.slice(start, start + 18), `lines ${start + 1}-${Math.min(lines.length, start + 18)} of ${lines.length}`];
            } }),
            text("↑↓/Pg scroll · Home/End · Enter/Esc close (aborts while running)"),
          ];
        },
        onKey(key) {
          if (key.kind === "release") return false;
          if (["escape", "ctrl+c", "enter", "space"].includes(key.id)) {
            done(status() === "loading" || status() === "streaming" ? "abort" : "dismiss");
            return true;
          }
          const max = Math.max(0, answerRows - 18);
          const position = Math.min(scroll(), max);
          const delta = { up: -1, down: 1, pageUp: -8, pageDown: 8, pageup: -8, pagedown: 8 }[key.id];
          if (delta !== undefined) scroll.set(Math.max(0, Math.min(max, position + delta)));
          else if (key.id === "home") scroll.set(0);
          else if (key.id === "end") scroll.set(max);
          else return false;
          return true;
        },
      });
      return {
        view,
        update(nextStatus: BtwStatus, nextAnswer: string, error = "") {
          status.set(nextStatus);
          answer.set(error || nextAnswer);
        },
        setRequestRender() {},
      };
    },
    overlayOptions: { overlay: true },
    transferLatest: true,
  };
  // OMP keeps the Pi extension facade but forks its prompt and UI types.
  // Preserve native values at this boundary; core never coerces them.
  registerBtw(pi as unknown as Parameters<typeof registerBtw>[0], runtime as unknown as BtwRuntime);
}
