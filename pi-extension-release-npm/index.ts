import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isKeyRelease, Key, matchesKey } from "@earendil-works/pi-tui";
import releaseNpm from "./core.ts";
import { showCheckPicker, showPublishPicker } from "./publish-picker.ts";
import { openReleaseOutputWindow } from "./release-output-overlay.ts";

export { releaseScriptCommand } from "./core.ts";

export default function releaseNpmExtension(pi: ExtensionAPI) {
  releaseNpm(pi, {
    showCheckPicker, showPublishPicker, openReleaseOutputWindow, isKeyRelease,
    isToggle: data => matchesKey(data, Key.ctrl("o")),
    isAbort: data => matchesKey(data, Key.ctrl("c")),
  });
}
