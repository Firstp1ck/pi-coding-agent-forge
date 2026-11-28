import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { stream } from "@earendil-works/pi-ai/compat";
import { registerBtw } from "./core.ts";
import { BtwOverlayComponent } from "./pi-overlay.ts";

export default function btwExtension(pi: ExtensionAPI) {
  registerBtw(pi, {
    stream,
    systemPrompt: (original, suffix) => original + suffix,
    names: { question: "btw", status: "btw-status", transfer: "btw-transfer" },
    createOverlay: (...args) => {
      const component = new BtwOverlayComponent(...args);
      return {
        view: component,
        update: (status, answer, error) => component.update(status, answer, error),
        setRequestRender: (requestRender) => component.setRequestRender(requestRender),
      };
    },
    overlayOptions: {
      overlay: true,
      overlayOptions: { anchor: "center", width: "72%", minWidth: 48, maxHeight: "82%", margin: 1 },
    },
  });
}
