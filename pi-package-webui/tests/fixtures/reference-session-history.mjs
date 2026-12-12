import path from "node:path";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { canonicalSessionPath, isSessionPathAllowed } from "../../lib/session-actions.mjs";

// The original sidebar projection provides an independent check against Pi.
export async function referenceListSessionHistory({ root, customDir }) {
  const sessions = await SessionManager.listAll(customDir);
  const entries = new Map();
  for (const info of sessions) {
    const file = canonicalSessionPath(info.path);
    if (entries.has(file) || !file.endsWith(".jsonl") || !isSessionPathAllowed(file, [root])) continue;
    if (typeof info.id !== "string" || !info.id || !path.isAbsolute(info.cwd)) continue;
    entries.set(file, {
      path: file,
      id: info.id,
      cwd: info.cwd,
      title: (info.name || info.firstMessage || "Untitled session").replace(/\s+/g, " ").trim().slice(0, 160),
      modified: [info.modified, info.created].find(date => Number.isFinite(date?.getTime()))?.toISOString(),
    });
  }
  return [...entries.values()];
}
