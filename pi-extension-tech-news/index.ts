import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";
import newsFeedExtension from "./core.ts";

export default function piTechNews(pi: ExtensionAPI) {
  newsFeedExtension(pi, (text, _options, _message, theme) => {
    const box = new Box(1, 1, (value: string) => theme.bg("customMessageBg", value));
    box.addChild(new Text(text, 0, 0));
    return box;
  });
}
