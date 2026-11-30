import * as ai from "@earendil-works/pi-ai";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { serializeProviderContextWithMetadata } from "./context.ts";
import { createCursorComposerExtension } from "./core.ts";

export default createCursorComposerExtension({ ...ai, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead, Text, serializeProviderContextWithMetadata });
