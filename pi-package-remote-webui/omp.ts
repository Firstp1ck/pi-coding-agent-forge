import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { jsx } from "@oh-my-pi/pi-tui";
import { createRemoteWebuiExtension, formatWidgetLine } from "./index.ts";
import { REMOTE_WIDGET_KEY } from "./lib/remote-core.mjs";

export default function ompRemoteWebui(omp: ExtensionAPI) {
  return createRemoteWebuiExtension(omp as unknown as Parameters<typeof createRemoteWebuiExtension>[0], "omp", (ctx, lines) => {
    // Native text-array widgets cap content at ten lines, which cuts QR codes.
    ctx.ui.setWidget(REMOTE_WIDGET_KEY, (() => jsx("canvas", {
      paint: (width: number) => lines.map((line) => formatWidgetLine(line, width)),
    })) as unknown as Parameters<typeof ctx.ui.setWidget>[1], { placement: "aboveEditor" });
  });
}
