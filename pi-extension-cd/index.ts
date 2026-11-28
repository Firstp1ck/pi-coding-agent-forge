import * as fs from "node:fs";
import * as path from "node:path";
import { SessionManager, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerCd } from "./core.ts";

export default function cdHistoryExtension(pi: ExtensionAPI) {
  registerCd(pi, async (source, cwd, activeLeafId) => {
    if (source) {
      const session = await SessionManager.forkFrom(source, cwd);
      // Pi also reloads the physical tail when forking. Its public blank
      // branch summary persists an earlier selection, including the root.
      if (session.getLeafId() !== activeLeafId) session.branchWithSummary(activeLeafId, "", undefined, true);
      const file = session.getSessionFile();
      if (!file) throw new Error("Unable to persist the conversation fork");
      return file;
    }

    const session = SessionManager.create(cwd);
    const file = session.getSessionFile();
    if (!file) throw new Error("Unable to create a persistent Pi session");
    // Pi defers its first disk write until an assistant turn. Keep this Pi-only
    // initialization separate from OMP's public empty-session API.
    const internal = session as unknown as { _rewriteFile?: () => void; fileEntries?: unknown[] };
    if (typeof internal._rewriteFile === "function") internal._rewriteFile();
    else {
      if (!internal.fileEntries?.length) throw new Error("Unable to initialize the Pi session header");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${internal.fileEntries.map(entry => JSON.stringify(entry)).join("\n")}\n`, { flag: "wx" });
    }
    return file;
  }, (ctx, file, onCommitted) => ctx.switchSession(file, {
    withSession: async nextCtx => onCommitted(nextCtx.ui),
  }));
}
